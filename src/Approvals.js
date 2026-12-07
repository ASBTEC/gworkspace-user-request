/**
 * Approvals.js
 *
 * Orchestrates the two-stage approval workflow. This is where the security
 * model comes together: a click is only honored when
 *
 *   1) the token signature is valid and not expired (Security.verifyToken)
 *   2) the request is in a status where that (stage, action) is legal
 *      (RequestState.canTransition)
 *   3) the AUTHENTICATED caller (from the Web App's own session, never a
 *      URL parameter) is the actual expected approver for that stage
 *
 * All three must hold. A valid-looking link alone is never enough.
 */

var Approvals = (function () {
  function generateRequestId_() {
    return Utilities.getUuid();
  }

  function isFinalApprover_(email) {
    return DirectoryClient.isGroupMember(Config.getFinalApproversGroup(), email);
  }

  function buildTokens_(requestId, stage) {
    var secret = Config.getSigningSecret();
    var ttl = Config.getTokenTtlSeconds();
    return {
      approveToken: Security.createToken(
        { requestId: requestId, stage: stage, action: RequestState.ACTION.APPROVE },
        secret,
        ttl
      ),
      rejectToken: Security.createToken(
        { requestId: requestId, stage: stage, action: RequestState.ACTION.REJECT },
        secret,
        ttl
      ),
    };
  }

  /**
   * Validates and records a brand-new request coming from the intake form,
   * then kicks off the first approval email.
   *
   * @param {Object} formData see Triggers.js for the exact shape produced
   *   from a Google Form response.
   */
  function submitRequest(formData) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(formData.personalEmail || '')) {
      throw new Error('Invalid personal email address.');
    }

    var domain = Config.getDomain();
    var approverPattern = new RegExp('^[^@\\s]+@' + domain.replace('.', '\\.') + '$');
    if (!approverPattern.test(formData.firstApproverEmail || '')) {
      throw new Error('Approver email must be a valid @' + domain + ' address.');
    }

    var resolved = Groups.resolveGroupEmails(formData.requestedGroupIds || [], Config.getAllowedGroups());
    if (resolved.unknownIdentifiers.length > 0) {
      throw new Error('Unknown/unauthorized group identifier(s): ' + resolved.unknownIdentifiers.join(', '));
    }

    var notes = String(formData.notes || '').slice(0, Config.getMaxNotesLength());

    var id = generateRequestId_();
    var now = new Date().toISOString();

    var record = {
      id: id,
      createdAt: now,
      updatedAt: now,
      requesterEmail: formData.requesterEmail || '',
      givenNames: formData.givenNames,
      surname: formData.surname,
      personalEmail: formData.personalEmail,
      phone: formData.phone || '',
      jobTitle: formData.jobTitle || '',
      employeeType: formData.employeeType || '',
      department: formData.department || '',
      notes: notes,
      photoDriveLink: formData.photoDriveLink || '',
      requestedGroupIds: (formData.requestedGroupIds || []).join(','),
      firstApproverEmail: formData.firstApproverEmail,
      generatedEmail: '',
      status: RequestState.STATUS.PENDING_FIRST_APPROVAL,
      lastError: '',
    };

    Sheet.appendRequest(record);
    Sheet.appendAuditLog({ requestId: id, actor: 'SYSTEM', action: 'SUBMIT', result: 'OK', details: '' });

    var tokens = buildTokens_(id, RequestState.STAGE.FIRST);
    Notifications.sendFirstApprovalRequest(
      record,
      resolved.groupEmails,
      tokens.approveToken,
      tokens.rejectToken
    );

    return record;
  }

  /**
   * Entry point for a click on an Approve/Reject link, called from the Web
   * App handler with the token and the caller's AUTHENTICATED email
   * (Session.getActiveUser().getEmail() - never trust a query parameter for
   * identity).
   *
   * @returns {{ok: boolean, message: string}}
   */
  function handleApprovalClick(token, authenticatedEmail) {
    var verification = Security.verifyToken(token, Config.getSigningSecret());
    if (!verification.valid) {
      return { ok: false, message: 'This link is invalid or has expired (' + verification.error + ').' };
    }

    var payload = verification.payload;
    var found = Sheet.findRequestById(payload.requestId);
    if (!found) {
      return { ok: false, message: 'Request not found.' };
    }
    var request = found.record;

    var isAuthorized =
      payload.stage === RequestState.STAGE.FIRST
        ? authenticatedEmail === request.firstApproverEmail
        : isFinalApprover_(authenticatedEmail);

    if (!isAuthorized) {
      Sheet.appendAuditLog({
        requestId: request.id,
        actor: authenticatedEmail,
        action: 'ATTEMPT_' + payload.action.toUpperCase() + '_' + payload.stage.toUpperCase(),
        result: 'UNAUTHORIZED',
        details: '',
      });
      return { ok: false, message: 'You are not the expected approver for this request.' };
    }

    var transition = RequestState.canTransition(request.status, payload.stage, payload.action);
    if (!transition.allowed) {
      return {
        ok: false,
        message: 'This request already moved on (' + request.status + '). Link no longer applies.',
      };
    }

    Sheet.updateRequest(request.id, { status: transition.nextStatus });
    Sheet.appendAuditLog({
      requestId: request.id,
      actor: authenticatedEmail,
      action: payload.action.toUpperCase() + '_' + payload.stage.toUpperCase(),
      result: 'OK',
      details: '',
    });

    var resolvedGroups = Groups.resolveGroupEmails(
      (request.requestedGroupIds || '').split(',').filter(Boolean),
      Config.getAllowedGroups()
    ).groupEmails;

    if (transition.nextStatus === RequestState.STATUS.REJECTED_BY_FIRST_APPROVER) {
      Notifications.sendRejectionNotice(request, 'first');
    } else if (transition.nextStatus === RequestState.STATUS.REJECTED_BY_FINAL_APPROVER) {
      Notifications.sendRejectionNotice(request, 'final');
    } else if (transition.nextStatus === RequestState.STATUS.PENDING_FINAL_APPROVAL) {
      var finalTokens = buildTokens_(request.id, RequestState.STAGE.FINAL);
      Notifications.sendFinalApprovalRequest(
        request,
        resolvedGroups,
        finalTokens.approveToken,
        finalTokens.rejectToken
      );
    }
    // PENDING_PROVISIONING is intentionally left for the async queue
    // (Triggers.processProvisioningQueue) rather than run synchronously
    // inside this HTTP request.

    return { ok: true, message: 'Recorded: ' + transition.nextStatus };
  }

  return {
    submitRequest: submitRequest,
    handleApprovalClick: handleApprovalClick,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Approvals;
}
