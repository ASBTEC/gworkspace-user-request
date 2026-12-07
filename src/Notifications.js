/**
 * Notifications.js
 *
 * All outbound email templates. Kept isolated from workflow/business logic
 * so branding/copy changes never touch Approvals.js or Provisioning.js.
 */

var Notifications = (function () {
  /**
   * When the expected approver's email is known, route the link through
   * Google's Account Chooser first, hinting that specific address - people
   * signed into several Google accounts in one browser otherwise land on
   * whichever account happens to be "active" (Google's own /u/N/ session
   * slot), which for a domain-restricted Web App produces a confusing
   * generic "Sorry, unable to open the file" error instead of a clear
   * sign-in prompt. Not used for the final-approval stage, since that
   * link goes to a whole Google Group, not one specific known account.
   */
  function buildActionUrl_(token, expectedApproverEmail) {
    var execUrl = Config.getWebAppUrl() + '?t=' + encodeURIComponent(token);
    if (!expectedApproverEmail) {
      return execUrl;
    }
    return (
      'https://accounts.google.com/AccountChooser?Email=' +
      encodeURIComponent(expectedApproverEmail) +
      '&continue=' +
      encodeURIComponent(execUrl)
    );
  }

  function groupListHtml_(groupEmails) {
    if (!groupEmails || groupEmails.length === 0) {
      return '<li><em>(none requested)</em></li>';
    }
    return groupEmails
      .map(function (email) {
        return '<li>' + email + '</li>';
      })
      .join('');
  }

  function approvalButtonsHtml_(approveToken, rejectToken, expectedApproverEmail) {
    return (
      '<p>' +
      '<a href="' +
      buildActionUrl_(approveToken, expectedApproverEmail) +
      '" ' +
      'style="background:#2e7d32;color:#fff;padding:10px 18px;text-decoration:none;border-radius:4px;margin-right:8px;">Approve</a>' +
      '<a href="' +
      buildActionUrl_(rejectToken, expectedApproverEmail) +
      '" ' +
      'style="background:#c62828;color:#fff;padding:10px 18px;text-decoration:none;border-radius:4px;">Reject</a>' +
      '</p>' +
      '<p style="color:#666;font-size:12px;">This link is unique to this request, cryptographically signed, ' +
      'expires automatically, and only works when opened while signed in to your own Workspace account.</p>'
    );
  }

  function sendFirstApprovalRequest(request, groupEmails, approveToken, rejectToken) {
    var html =
      '<p>A new Workspace account has been requested and needs your approval.</p>' +
      '<ul>' +
      '<li><b>Name:</b> ' +
      request.givenNames +
      ' ' +
      request.surname +
      '</li>' +
      '<li><b>Job title:</b> ' +
      (request.jobTitle || '-') +
      '</li>' +
      '<li><b>Employee type:</b> ' +
      (request.employeeType || '-') +
      '</li>' +
      '<li><b>Department:</b> ' +
      (request.department || '-') +
      '</li>' +
      '<li><b>Personal email:</b> ' +
      request.personalEmail +
      '</li>' +
      '<li><b>Phone:</b> ' +
      (request.phone || '-') +
      '</li>' +
      '</ul>' +
      '<p><b>Requested groups:</b></p><ul>' +
      groupListHtml_(groupEmails) +
      '</ul>' +
      (request.notes ? '<p><b>Notes:</b> ' + request.notes + '</p>' : '') +
      approvalButtonsHtml_(approveToken, rejectToken, request.firstApproverEmail);

    GmailApp.sendEmail(request.firstApproverEmail, 'Account request approval needed', '', { htmlBody: html });
  }

  function sendFinalApprovalRequest(request, groupEmails, approveToken, rejectToken) {
    var html =
      '<p>Account request approved by <b>' +
      request.firstApproverEmail +
      '</b> and awaiting final IT approval.</p>' +
      '<ul>' +
      '<li><b>Name:</b> ' +
      request.givenNames +
      ' ' +
      request.surname +
      '</li>' +
      '<li><b>Proposed email:</b> ' +
      (request.generatedEmail || '(generated at provisioning time)') +
      '</li>' +
      '<li><b>Job title:</b> ' +
      (request.jobTitle || '-') +
      '</li>' +
      '<li><b>Employee type:</b> ' +
      (request.employeeType || '-') +
      '</li>' +
      '<li><b>Department:</b> ' +
      (request.department || '-') +
      '</li>' +
      '</ul>' +
      '<p><b>Requested groups:</b></p><ul>' +
      groupListHtml_(groupEmails) +
      '</ul>' +
      approvalButtonsHtml_(approveToken, rejectToken);

    GmailApp.sendEmail(Config.getFinalApproversGroup(), 'Final approval needed: new account', '', {
      htmlBody: html,
    });
  }

  function sendRejectionNotice(request, rejectedByStage) {
    if (!request.requesterEmail) {
      return;
    }
    var html =
      '<p>The account request for <b>' +
      request.givenNames +
      ' ' +
      request.surname +
      '</b> was rejected ' +
      'at the ' +
      rejectedByStage +
      ' approval stage.</p>';
    GmailApp.sendEmail(request.requesterEmail, 'Account request rejected', '', { htmlBody: html });
  }

  function sendProvisioningErrorAlert(request, errorMessage) {
    var html =
      '<p>Provisioning failed for request <b>' +
      request.id +
      '</b> (' +
      request.givenNames +
      ' ' +
      request.surname +
      ').</p>' +
      '<p><b>Error:</b> ' +
      errorMessage +
      '</p>' +
      '<p>The request is parked in PROVISIONING_ERROR and will not be retried automatically. ' +
      'Review it in the Requests sheet.</p>';
    GmailApp.sendEmail(Config.getFinalApproversGroup(), 'ACTION NEEDED: account provisioning failed', '', {
      htmlBody: html,
    });
  }

  function sendWelcomeEmail(request, groupEmails) {
    var html =
      '<h2>Welcome, ' +
      request.givenNames +
      '!</h2>' +
      '<p>Your Workspace account has been created:</p>' +
      '<p><b>' +
      request.generatedEmail +
      '</b></p>' +
      '<p>For security, no password was sent by email. Use your personal email/phone on file with ' +
      'Google\'s account recovery flow ("Forgot password") to set your own password the first time you sign in.</p>' +
      '<h3>Your groups</h3><ul>' +
      groupListHtml_(groupEmails) +
      '</ul>' +
      '<h3>Getting started</h3>' +
      '<ul>' +
      '<li><a href="https://mail.google.com">Gmail</a></li>' +
      '<li><a href="https://drive.google.com">Drive</a></li>' +
      '</ul>';

    GmailApp.sendEmail(request.personalEmail, 'Welcome! Your account is ready', '', { htmlBody: html });
  }

  return {
    sendFirstApprovalRequest: sendFirstApprovalRequest,
    sendFinalApprovalRequest: sendFinalApprovalRequest,
    sendRejectionNotice: sendRejectionNotice,
    sendProvisioningErrorAlert: sendProvisioningErrorAlert,
    sendWelcomeEmail: sendWelcomeEmail,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Notifications;
}
