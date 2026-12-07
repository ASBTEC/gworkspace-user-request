const { installGasMocks } = require('./mocks/gasGlobals');
const { loadSystem } = require('./helpers/loadSystem');

function configureRuntime() {
  const props = global.PropertiesService.getScriptProperties();
  props.setProperty('WORKSPACE_DOMAIN', 'asbtec.cat');
  props.setProperty('SPREADSHEET_ID', 'sheet-1');
  props.setProperty('APPROVAL_SIGNING_SECRET', 'test-secret');
  props.setProperty('FINAL_APPROVERS_GROUP', 'informatica@asbtec.cat');
  props.setProperty('WEBAPP_URL', 'https://script.google.com/macros/s/xyz/exec');
  props.setProperty(
    'DIRECTORY_FUNCTION_URL',
    'https://example.cloudfunctions.net/provisioning-directory-api'
  );
}

let Triggers;

beforeAll(() => {
  installGasMocks();
  loadSystem();
  Triggers = require('../src/Triggers.js');
});

beforeEach(() => {
  installGasMocks();
  configureRuntime();
  global.DirectoryClient = {
    userExists: jest.fn(() => false),
    insertUser: jest.fn(),
    setUserPhoto: jest.fn(),
    addMember: jest.fn(),
  };
});

/**
 * Builds a fake FormResponse-shaped event matching what a FORM-bound
 * onFormSubmit installable trigger actually receives (e.response with
 * getItemResponses()) - NOT e.namedValues, which only exists on the
 * older Spreadsheet-bound flavor of this trigger and was the root cause
 * of a real bug this test now guards against.
 */
function formEvent(answersByTitle) {
  return {
    response: {
      getItemResponses: () =>
        Object.keys(answersByTitle).map((title) => ({
          getItem: () => ({ getTitle: () => title }),
          getResponse: () => answersByTitle[title],
        })),
    },
  };
}

describe('onFormSubmit', () => {
  test('maps a Google Form event into a request and submits it', () => {
    const event = formEvent({
      Nom: 'Jose Angel',
      Cognoms: 'Morena Garcia',
      'Adreça de correu alternativa': 'jose.personal@gmail.com',
      'Número de telèfon': '+34600111222',
      Càrrec: 'Researcher',
      "Tipus d'empleat": 'Col·laborador Delegació',
      Departament: 'Delegació de la URV',
      'Foto de perfil': '',
      'Especificacions addicionals:': '',
      Responsable: 'manager@asbtec.cat',
      'Àrees de treball / funcions que duràs a terme a ASBTEC:': [
        'Delegació de la Universitat Rovira i Virgili (urv@asbtec.cat)',
        "Vocalia d'Informàtica (informatica@asbtec.cat)",
      ],
    });

    Triggers.onFormSubmit(event);

    expect(global.GmailApp.sendEmail).toHaveBeenCalledWith(
      'manager@asbtec.cat',
      expect.any(String),
      '',
      expect.any(Object)
    );

    const pending = global.Sheet.listRequestsByStatus(global.RequestState.STATUS.PENDING_FIRST_APPROVAL);
    expect(pending).toHaveLength(1);
    expect(pending[0].requestedGroupIds).toBe('urv,informatica');
    // No separate "who is submitting this" question on the real form - the
    // requester's own personal email doubles as the notification address.
    expect(pending[0].requesterEmail).toBe('jose.personal@gmail.com');
    expect(pending[0].employeeType).toBe('Col·laborador Delegació');
    expect(pending[0].department).toBe('Delegació de la URV');
  });

  test('trims stray whitespace from real-world answers before validating them', () => {
    const event = formEvent({
      Nom: 'Jose Angel',
      Cognoms: 'Morena Garcia',
      'Adreça de correu alternativa': ' jose.personal@gmail.com ',
      'Número de telèfon': '+34600111222',
      Càrrec: 'Researcher',
      'Foto de perfil': '',
      'Especificacions addicionals:': '',
      Responsable: 'manager@asbtec.cat\n',
      'Àrees de treball / funcions que duràs a terme a ASBTEC:': [
        'Delegació de la Universitat Rovira i Virgili (urv@asbtec.cat)',
      ],
    });

    expect(() => Triggers.onFormSubmit(event)).not.toThrow();

    const pending = global.Sheet.listRequestsByStatus(global.RequestState.STATUS.PENDING_FIRST_APPROVAL);
    expect(pending[0].personalEmail).toBe('jose.personal@gmail.com');
    expect(pending[0].firstApproverEmail).toBe('manager@asbtec.cat');
  });
});

describe('processProvisioningQueue', () => {
  test('provisions every request currently PENDING_PROVISIONING, up to the batch limit', () => {
    for (let i = 0; i < 3; i++) {
      global.Sheet.appendRequest({
        id: 'req-' + i,
        givenNames: 'Given' + i,
        surname: 'Surname' + i,
        personalEmail: 'p' + i + '@gmail.com',
        requestedGroupIds: '',
        status: global.RequestState.STATUS.PENDING_PROVISIONING,
      });
    }

    Triggers.processProvisioningQueue();

    expect(global.DirectoryClient.insertUser).toHaveBeenCalledTimes(3);
  });
});

describe('installTriggers', () => {
  test('clears existing triggers and installs the form + time-based ones', () => {
    global.ScriptApp.getProjectTriggers.mockReturnValue([{}, {}]);

    Triggers.installTriggers('form-id-123');

    expect(global.ScriptApp.deleteTrigger).toHaveBeenCalledTimes(2);
    expect(global.ScriptApp.newTrigger).toHaveBeenCalledWith('onFormSubmit');
    expect(global.ScriptApp.newTrigger).toHaveBeenCalledWith('processProvisioningQueue');
    expect(global.FormApp.openById).toHaveBeenCalledWith('form-id-123');
  });
});

describe('setScriptProperties', () => {
  test('loads a JSON object into Script Properties', () => {
    Triggers.setScriptProperties(JSON.stringify({ FOO: 'bar' }));
    expect(global.PropertiesService.getScriptProperties().getProperty('FOO')).toBe('bar');
  });
});
