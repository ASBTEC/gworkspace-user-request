/**
 * DirectoryClient.js
 *
 * The only Apps Script module allowed to call the
 * provisioning-directory-api Cloud Function (functions/provisioning-directory-api).
 * Mirrors the "one owning module per external service" rule this project
 * already follows for Sheets/Gmail - this is that module for the Directory
 * API, now that it lives behind an HTTP boundary instead of the
 * AdminDirectory advanced service.
 *
 * Authenticates with a Google-native ID token
 * (ScriptApp.getIdentityToken()) rather than any stored secret - the
 * function requires IAM auth and only "may invoke this function" (via
 * roles/run.invoker) is granted to whichever identity owns this Apps
 * Script project. No Workspace admin privilege lives here anymore.
 *
 * Each method matches the shape of the AdminDirectory call it replaces
 * (same throw/return behavior) so callers (Provisioning.js, Groups.js,
 * Approvals.js) needed no logic changes beyond swapping the call site.
 */

var DirectoryClient = (function () {
  function callFunction_(op, payload) {
    var url = Config.getDirectoryFunctionUrl();
    var response = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + ScriptApp.getIdentityToken() },
      payload: JSON.stringify({ op: op, payload: payload || {} }),
      muteHttpExceptions: true,
    });

    var body;
    try {
      body = JSON.parse(response.getContentText());
    } catch (err) {
      throw new Error(
        'Directory function returned a non-JSON response (HTTP ' + response.getResponseCode() + ').'
      );
    }

    if (!body.ok) {
      throw new Error((body.error && body.error.message) || 'Directory function call failed.');
    }

    return body.data;
  }

  /** @returns {boolean} */
  function userExists(email) {
    return !!callFunction_('users.get', { email: email }).exists;
  }

  /** Throws on failure, same as AdminDirectory.Users.insert used to. */
  function insertUser(userPayload) {
    callFunction_('users.insert', { user: userPayload });
  }

  /** Throws on failure, same as AdminDirectory.Users.Photos.update used to. */
  function setUserPhoto(email, photoDataBase64) {
    callFunction_('users.photos.update', { email: email, photoData: photoDataBase64 });
  }

  /**
   * Throws with a message containing "Member already exists" on
   * duplicate, same as AdminDirectory.Members.insert used to - Groups.js's
   * existing catch logic needs no change.
   */
  function addMember(groupEmail, userEmail) {
    callFunction_('members.insert', { groupEmail: groupEmail, email: userEmail });
  }

  /**
   * @returns {boolean} never throws - defaults to false on any error,
   *   same defensive behavior Approvals.js's isFinalApprover_ used to
   *   implement itself around AdminDirectory.Members.hasMember.
   */
  function isGroupMember(groupEmail, email) {
    try {
      return !!callFunction_('members.hasMember', { groupEmail: groupEmail, email: email }).isMember;
    } catch (err) {
      return false;
    }
  }

  return {
    userExists: userExists,
    insertUser: insertUser,
    setUserPhoto: setUserPhoto,
    addMember: addMember,
    isGroupMember: isGroupMember,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = DirectoryClient;
}
