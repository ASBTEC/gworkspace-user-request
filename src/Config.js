/**
 * Config.js
 *
 * Single source of truth for configuration. Non-secret defaults live in this
 * file (and can be safely committed to Git). Anything sensitive (signing
 * secret, spreadsheet ID, approvers group, etc.) is read from Script
 * Properties at runtime and must NEVER be hardcoded here.
 *
 * Populate Script Properties via `make push-secrets` (see secrets/README.md)
 * or manually under Apps Script editor > Project Settings > Script Properties.
 */

var Config = (function () {
  var REQUIRED_PROPERTIES = [
    'WORKSPACE_DOMAIN',
    'SPREADSHEET_ID',
    'APPROVAL_SIGNING_SECRET',
    'FINAL_APPROVERS_GROUP',
    'WEBAPP_URL',
    'DIRECTORY_FUNCTION_URL',
  ];

  /**
   * Groups a requester is allowed to pick from in the form.
   * The form only ever submits identifiers (left-hand keys). The actual
   * group email is resolved server-side so a tampered request can never
   * target an arbitrary/unlisted group.
   *
   * This is the real, final list of ASBTEC groups (matches the "Àrees de
   * treball / funcions..." checkbox question on the live form exactly -
   * see Triggers.js's GROUP_LABEL_TO_ID for the label <-> id mapping).
   */
  var ALLOWED_GROUPS = {
    jdasbtec: 'jdasbtec@asbtec.cat',
    presidencia: 'presidencia@asbtec.cat',
    secretaria: 'secretaria@asbtec.cat',
    tresoreria: 'tresoreria@asbtec.cat',
    delegacions: 'delegacions@asbtec.cat',
    informatica: 'informatica@asbtec.cat',
    comunicacio: 'comunicacio@asbtec.cat',
    divulgacio: 'divulgacio@asbtec.cat',
    financament: 'financament@asbtec.cat',
    business: 'business@asbtec.cat',
    activitats: 'activitats@asbtec.cat',
    udl: 'udl@asbtec.cat',
    uab: 'uab@asbtec.cat',
    urv: 'urv@asbtec.cat',
    ub: 'ub@asbtec.cat',
    udg: 'udg@asbtec.cat',
    uv: 'uv@asbtec.cat',
    iqs: 'iqs@asbtec.cat',
    jbc: 'jbc@asbtec.cat',
  };

  /** Job-title free text is stored as-is; extend here if it should become a controlled list. */
  var MAX_NOTES_LENGTH = 2000;

  /** How long an approval link stays valid. */
  var TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

  /** Sheet tab names - kept centralized so a rename only happens in one place. */
  var SHEETS = {
    REQUESTS: 'Requests',
    AUDIT_LOG: 'AuditLog',
  };

  function getScriptProperty_(key) {
    return PropertiesService.getScriptProperties().getProperty(key);
  }

  /** Fails fast and loudly if the deployment is missing required setup. */
  function assertConfigured() {
    var missing = REQUIRED_PROPERTIES.filter(function (key) {
      return !getScriptProperty_(key);
    });
    if (missing.length > 0) {
      throw new Error(
        'Missing required Script Properties: ' + missing.join(', ') + '. See secrets/README.md.'
      );
    }
  }

  function getDomain() {
    return getScriptProperty_('WORKSPACE_DOMAIN');
  }

  function getSpreadsheetId() {
    return getScriptProperty_('SPREADSHEET_ID');
  }

  function getSigningSecret() {
    return getScriptProperty_('APPROVAL_SIGNING_SECRET');
  }

  function getFinalApproversGroup() {
    return getScriptProperty_('FINAL_APPROVERS_GROUP');
  }

  function getWebAppUrl() {
    return getScriptProperty_('WEBAPP_URL');
  }

  /** URL of the provisioning-directory-api Cloud Function (functions/provisioning-directory-api). */
  function getDirectoryFunctionUrl() {
    return getScriptProperty_('DIRECTORY_FUNCTION_URL');
  }

  function getAllowedGroups() {
    return ALLOWED_GROUPS;
  }

  function getTokenTtlSeconds() {
    return TOKEN_TTL_SECONDS;
  }

  function getSheetNames() {
    return SHEETS;
  }

  function getMaxNotesLength() {
    return MAX_NOTES_LENGTH;
  }

  return {
    assertConfigured: assertConfigured,
    getDomain: getDomain,
    getSpreadsheetId: getSpreadsheetId,
    getSigningSecret: getSigningSecret,
    getFinalApproversGroup: getFinalApproversGroup,
    getWebAppUrl: getWebAppUrl,
    getDirectoryFunctionUrl: getDirectoryFunctionUrl,
    getAllowedGroups: getAllowedGroups,
    getTokenTtlSeconds: getTokenTtlSeconds,
    getSheetNames: getSheetNames,
    getMaxNotesLength: getMaxNotesLength,
    REQUIRED_PROPERTIES: REQUIRED_PROPERTIES,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Config;
}
