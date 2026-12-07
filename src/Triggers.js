/**
 * Triggers.js
 *
 * Entry points wired to Apps Script triggers, plus one-off setup helpers.
 * Kept intentionally thin: all real logic lives in Approvals.js/Provisioning.js
 * so it can be unit tested without the Apps Script runtime.
 *
 * If the Google Form's questions change, this is the ONLY file that should
 * need touching - update FORM_FIELD_TITLES / GROUP_LABEL_TO_ID to match the
 * new question/option text, the rest of the pipeline (Sheet columns,
 * Approvals, Provisioning) is unaffected.
 */

/**
 * Exact Google Form question titles -> internal field names. Matches the
 * live "Demanar compte ASBTEC" form exactly (titles are in Catalan).
 */
var FORM_FIELD_TITLES = {
  Nom: 'givenNames',
  Cognoms: 'surname',
  'Adreça de correu alternativa': 'personalEmail',
  'Número de telèfon': 'phone',
  Càrrec: 'jobTitle',
  "Tipus d'empleat": 'employeeType',
  Departament: 'department',
  'Foto de perfil': 'photoDriveLink',
  'Especificacions addicionals:': 'notes',
  Responsable: 'firstApproverEmail',
};

/**
 * Exact Google Form checkbox option text -> Config.getAllowedGroups()
 * identifier. An unrecognized/"Other:" answer is filtered out by
 * Groups.resolveGroupEmails - never trusted, never silently mapped.
 */
var GROUP_LABEL_TO_ID = {
  'Junta Directiva (jdasbtec@asbtec.cat)': 'jdasbtec',
  'Presidència (presidencia@asbtec.cat)': 'presidencia',
  'Secretaria (secretaria@asbtec.cat)': 'secretaria',
  'Tresoreria (tresoreria@asbtec.cat)': 'tresoreria',
  'Vocalia de Delegacions (delegacions@asbtec.cat)': 'delegacions',
  "Vocalia d'Informàtica (informatica@asbtec.cat)": 'informatica',
  'Vocalia de Comunicació (comunicacio@asbtec.cat)': 'comunicacio',
  'Vocalia de Divulgació (divulgacio@asbtec.cat)': 'divulgacio',
  'Vocalia de Finançament (financament@asbtec.cat)': 'financament',
  'Vocalia de Relacions Empresarials (business@asbtec.cat)': 'business',
  "Vocalia d'Activitats (activitats@asbtec.cat)": 'activitats',
  'Delegació de la Universitat de Lleida (udl@asbtec.cat)': 'udl',
  'Delegació de la Universitat Autònoma de Barcelona (uab@asbtec.cat)': 'uab',
  'Delegació de la Universitat Rovira i Virgili (urv@asbtec.cat)': 'urv',
  'Delegació de la Universitat de Barcelona (ub@asbtec.cat)': 'ub',
  'Delegació de la Universitat de Girona (udg@asbtec.cat)': 'udg',
  'Delegació de la Universitat de Vic (uv@asbtec.cat)': 'uv',
  "Delegació de l'Institut Químic de Sarrià (iqs@asbtec.cat)": 'iqs',
  'Jornades de Biotecnologia de Catalunya (jbc@asbtec.cat)': 'jbc',
};

var GROUPS_QUESTION_TITLE = 'Àrees de treball / funcions que duràs a terme a ASBTEC:';

var MAX_PROVISIONING_BATCH_SIZE = 10;

/**
 * Reads every answer from the FormResponse into a title -> answer map.
 * This is a FORM-bound installable trigger (ScriptApp...forForm(...)), so
 * the event object only ever provides `e.response` (a FormResponse) - it
 * does NOT provide `e.namedValues`/`e.values`, which only exist on the
 * older Spreadsheet-bound flavor of this trigger. Checkbox items come back
 * from getResponse() as a real String[] array (not a comma-joined
 * string), which is what GROUPS_QUESTION_TITLE's answer relies on below.
 */
function readFormAnswers_(e) {
  var answersByTitle = {};
  if (!e || !e.response || typeof e.response.getItemResponses !== 'function') {
    return answersByTitle;
  }
  e.response.getItemResponses().forEach(function (itemResponse) {
    answersByTitle[itemResponse.getItem().getTitle()] = itemResponse.getResponse();
  });
  return answersByTitle;
}

function buildFormDataFromEvent_(e) {
  var formData = {};
  var answersByTitle = readFormAnswers_(e);

  Object.keys(FORM_FIELD_TITLES).forEach(function (questionTitle) {
    var fieldName = FORM_FIELD_TITLES[questionTitle];
    var answer = answersByTitle[questionTitle];
    // Real respondents routinely leave stray leading/trailing whitespace
    // (accidental spaces, trailing newlines from copy-paste) - trim at the
    // boundary so it never trips format validation downstream (e.g.
    // Approvals.submitRequest's email regex).
    formData[fieldName] = typeof answer === 'string' ? answer.trim() : '';
  });

  // The form has no separate "who is submitting this" question - the
  // requester's own personal email doubles as the rejection-notice
  // recipient (see Notifications.sendRejectionNotice), by design.
  formData.requesterEmail = formData.personalEmail || '';

  var selectedLabels = answersByTitle[GROUPS_QUESTION_TITLE];
  formData.requestedGroupIds = (Array.isArray(selectedLabels) ? selectedLabels : [])
    .map(function (label) {
      return GROUP_LABEL_TO_ID[label];
    })
    .filter(Boolean);

  return formData;
}

/** Installable "on form submit" trigger target. */
function onFormSubmit(e) {
  Config.assertConfigured();
  var formData = buildFormDataFromEvent_(e);
  Approvals.submitRequest(formData);
}

/**
 * Time-driven trigger target: advances every request currently sitting in
 * PENDING_PROVISIONING. Deliberately decoupled from the approval HTTP
 * request so account creation is retried on its own schedule and never
 * blocks/expires an approver's click.
 */
function processProvisioningQueue() {
  Config.assertConfigured();
  var pending = Sheet.listRequestsByStatus(RequestState.STATUS.PENDING_PROVISIONING).slice(
    0,
    MAX_PROVISIONING_BATCH_SIZE
  );
  pending.forEach(function (request) {
    Provisioning.provisionRequest(request);
  });
}

/**
 * One-time setup helper - run manually once from the Apps Script editor
 * (or `clasp run installTriggers`) after deploying. Safe to re-run: clears
 * and recreates this project's triggers so they're never accidentally
 * duplicated.
 *
 * @param {string} formId the Google Form's ID (see secrets/README.md)
 */
function installTriggers(formId) {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    ScriptApp.deleteTrigger(trigger);
  });

  ScriptApp.newTrigger('onFormSubmit').forForm(FormApp.openById(formId)).onFormSubmit().create();

  ScriptApp.newTrigger('processProvisioningQueue').timeBased().everyMinutes(5).create();
}

/**
 * Loads Script Properties from a JSON string. Intended to be invoked via
 * `clasp run setScriptProperties` (see `make push-secrets`) so secrets
 * never need to be pasted into the Apps Script editor by hand.
 *
 * @param {string} propertiesJson JSON object of key/value pairs
 */
function setScriptProperties(propertiesJson) {
  var values = JSON.parse(propertiesJson);
  PropertiesService.getScriptProperties().setProperties(values, false);
}

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    onFormSubmit: onFormSubmit,
    processProvisioningQueue: processProvisioningQueue,
    installTriggers: installTriggers,
    setScriptProperties: setScriptProperties,
    buildFormDataFromEvent_: buildFormDataFromEvent_,
  };
}
