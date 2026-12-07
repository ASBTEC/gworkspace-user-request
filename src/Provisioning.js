/**
 * Provisioning.js
 *
 * The only module that actually creates a Workspace account. Runs
 * asynchronously off a time-driven trigger (see Triggers.js), never
 * synchronously inside the approval HTTP request, so it isn't bound by
 * Apps Script's execution time limit and a single failure can be retried
 * without re-running the approval flow.
 *
 * Per design decision: we never choose/transmit a password. The account is
 * created with a random, unknown, immediately-discarded password and
 * changePasswordAtNextLogin=true; recovery email/phone from the form are
 * attached so the new user can self-activate through Google's own "Forgot
 * password" account-recovery flow. Nobody in this system ever sees or
 * needs to hand over a credential.
 */

var Provisioning = (function () {
  var DRIVE_LINK_ID_PATTERNS = [/\/d\/([a-zA-Z0-9_-]{10,})/, /[?&]id=([a-zA-Z0-9_-]{10,})/];

  var E164_PATTERN = /^\+?[1-9]\d{6,14}$/;

  function generateUnknownPassword_() {
    // Discarded immediately after Users.insert(); nobody stores or emails it.
    return Utilities.getUuid().replace(/-/g, '') + 'Aa1!';
  }

  function extractDriveFileId_(driveLink) {
    for (var i = 0; i < DRIVE_LINK_ID_PATTERNS.length; i++) {
      var match = String(driveLink || '').match(DRIVE_LINK_ID_PATTERNS[i]);
      if (match) {
        return match[1];
      }
    }
    return null;
  }

  function userExists_(email) {
    return DirectoryClient.userExists(email);
  }

  function createWorkspaceUser_(request, email) {
    var user = {
      primaryEmail: email,
      name: {
        givenName: request.givenNames,
        familyName: request.surname,
      },
      password: generateUnknownPassword_(),
      changePasswordAtNextLogin: true,
      recoveryEmail: request.personalEmail,
    };

    // Admin console "Cargo" / "Departamento" / "Tipo de empleado" map to
    // organizations[].title / .department / .description respectively.
    var organization = {};
    if (request.jobTitle) {
      organization.title = request.jobTitle;
    }
    if (request.department) {
      organization.department = request.department;
    }
    if (request.employeeType) {
      organization.description = request.employeeType;
    }
    if (Object.keys(organization).length > 0) {
      organization.primary = true;
      user.organizations = [organization];
    }

    // The form's "Responsable" (who approved the first stage) is also the
    // account's manager - Admin console "Correo electrónico del administrador".
    if (request.firstApproverEmail) {
      user.relations = [{ type: 'manager', value: request.firstApproverEmail }];
    }

    if (E164_PATTERN.test(String(request.phone || '').replace(/[\s-]/g, ''))) {
      user.recoveryPhone = String(request.phone).replace(/[\s-]/g, '');
    }

    DirectoryClient.insertUser(user);
  }

  /** Best-effort only: a missing/broken photo link must never fail provisioning. */
  function trySetProfilePhoto_(email, photoDriveLink) {
    if (!photoDriveLink) {
      return { attempted: false, ok: true, error: null };
    }
    var fileId = extractDriveFileId_(photoDriveLink);
    if (!fileId) {
      return { attempted: true, ok: false, error: 'Could not parse a Drive file ID from the link.' };
    }
    try {
      var blob = DriveApp.getFileById(fileId).getBlob();
      var base64 = Utilities.base64Encode(blob.getBytes());
      DirectoryClient.setUserPhoto(email, base64);
      return { attempted: true, ok: true, error: null };
    } catch (err) {
      return { attempted: true, ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  /**
   * Provisions a single IT-approved request end to end. Never throws for
   * partial (photo/group) failures - those are logged but do not block
   * account creation or the welcome email. A hard failure (e.g. the user
   * creation call itself) IS caught here, parks the request in
   * PROVISIONING_ERROR, and alerts the approvers group; it does not throw
   * back to the caller so a batch queue can keep processing other requests.
   */
  function provisionRequest(request) {
    try {
      var domain = Config.getDomain();
      var localPart = EmailAddress.buildLocalPart(request.givenNames, request.surname);
      var email = EmailAddress.resolveAvailableEmail(localPart, domain, userExists_);

      createWorkspaceUser_(request, email);
      Sheet.appendAuditLog({
        requestId: request.id,
        actor: 'SYSTEM',
        action: 'CREATE_USER',
        result: 'OK',
        details: email,
      });

      var resolvedGroups = Groups.resolveGroupEmails(
        (request.requestedGroupIds || '').split(',').filter(Boolean),
        Config.getAllowedGroups()
      ).groupEmails;
      var groupResults = Groups.addUserToGroups(email, resolvedGroups);
      groupResults.forEach(function (result) {
        Sheet.appendAuditLog({
          requestId: request.id,
          actor: 'SYSTEM',
          action: 'ADD_GROUP:' + result.group,
          result: result.status,
          details: result.error || '',
        });
      });

      var photoResult = trySetProfilePhoto_(email, request.photoDriveLink);
      if (photoResult.attempted) {
        Sheet.appendAuditLog({
          requestId: request.id,
          actor: 'SYSTEM',
          action: 'SET_PHOTO',
          result: photoResult.ok ? 'OK' : 'ERROR',
          details: photoResult.error || '',
        });
      }

      Sheet.updateRequest(request.id, { generatedEmail: email, status: RequestState.STATUS.PROVISIONED });

      Notifications.sendWelcomeEmail(Object.assign({}, request, { generatedEmail: email }), resolvedGroups);
      Sheet.updateRequest(request.id, { status: RequestState.STATUS.WELCOME_SENT });
      Sheet.appendAuditLog({
        requestId: request.id,
        actor: 'SYSTEM',
        action: 'WELCOME_EMAIL',
        result: 'OK',
        details: email,
      });

      return { ok: true, email: email };
    } catch (err) {
      var message = err && err.message ? err.message : String(err);
      Sheet.updateRequest(request.id, { status: RequestState.STATUS.PROVISIONING_ERROR, lastError: message });
      Sheet.appendAuditLog({
        requestId: request.id,
        actor: 'SYSTEM',
        action: 'PROVISION',
        result: 'ERROR',
        details: message,
      });
      Notifications.sendProvisioningErrorAlert(request, message);
      return { ok: false, error: message };
    }
  }

  return {
    provisionRequest: provisionRequest,
    extractDriveFileId_: extractDriveFileId_,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Provisioning;
}
