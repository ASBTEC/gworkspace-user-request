/**
 * Groups.js
 *
 * The form only ever submits short identifiers (e.g. "urv", "tothom").
 * The actual @domain group address is always resolved server-side against
 * a fixed allowlist (Config.getAllowedGroups) - a tampered request can
 * never make the system add an account to an arbitrary/unlisted group.
 */

var Groups = (function () {
  /**
   * @param {string[]} identifiers raw values coming from the form/request
   * @param {Object<string,string>} allowedGroups map of identifier -> group email
   * @returns {{groupEmails: string[], unknownIdentifiers: string[]}}
   */
  function resolveGroupEmails(identifiers, allowedGroups) {
    var groupEmails = [];
    var unknownIdentifiers = [];

    (identifiers || []).forEach(function (identifier) {
      var groupEmail = allowedGroups[identifier];
      if (groupEmail) {
        if (groupEmails.indexOf(groupEmail) === -1) {
          groupEmails.push(groupEmail);
        }
      } else {
        unknownIdentifiers.push(identifier);
      }
    });

    return { groupEmails: groupEmails, unknownIdentifiers: unknownIdentifiers };
  }

  /**
   * Adds a user to every group in groupEmails. Never throws for a single
   * failed membership (e.g. duplicate) - failures are reported back so the
   * caller can record them in the audit log without aborting the rest of
   * provisioning.
   *
   * @param {string} userEmail
   * @param {string[]} groupEmails
   * @returns {Array<{group: string, status: 'OK'|'ALREADY_MEMBER'|'ERROR', error: (string|null)}>}
   */
  function addUserToGroups(userEmail, groupEmails) {
    return groupEmails.map(function (groupEmail) {
      try {
        DirectoryClient.addMember(groupEmail, userEmail);
        return { group: groupEmail, status: 'OK', error: null };
      } catch (err) {
        var message = err && err.message ? err.message : String(err);
        if (message.indexOf('Member already exists') !== -1) {
          return { group: groupEmail, status: 'ALREADY_MEMBER', error: null };
        }
        return { group: groupEmail, status: 'ERROR', error: message };
      }
    });
  }

  return {
    resolveGroupEmails: resolveGroupEmails,
    addUserToGroups: addUserToGroups,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Groups;
}
