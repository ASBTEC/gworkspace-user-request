/**
 * WebApp.js
 *
 * The only HTTP-facing surface of the whole system: the Approve/Reject
 * links land here. Deliberately thin - all it does is read the token,
 * read the CALLER'S AUTHENTICATED identity from the Apps Script session
 * (never from a URL parameter), and hand off to Approvals.handleApprovalClick.
 *
 * Deployment requirement (see README "Infrastructure setup"):
 *   Execute as: User accessing the web app
 *   Who has access: Anyone within [your domain]
 * This is what makes Session.getActiveUser().getEmail() a trustworthy
 * identity instead of something a client could spoof.
 */

function doGet(e) {
  Config.assertConfigured();

  var token = e && e.parameter ? e.parameter.t : null;
  if (!token) {
    return HtmlService.createHtmlOutput('<p>Missing token.</p>');
  }

  var authenticatedEmail = Session.getActiveUser().getEmail();
  if (!authenticatedEmail) {
    return HtmlService.createHtmlOutput(
      '<p>Could not verify your identity. Please open this link while signed in to your Workspace account.</p>'
    );
  }

  var result = Approvals.handleApprovalClick(token, authenticatedEmail);
  var color = result.ok ? '#2e7d32' : '#c62828';
  return HtmlService.createHtmlOutput(
    '<p style="color:' + color + ';font-family:sans-serif;">' + result.message + '</p>'
  );
}

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { doGet: doGet };
}
