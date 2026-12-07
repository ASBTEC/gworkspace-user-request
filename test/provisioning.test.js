const { installGasMocks } = require('./mocks/gasGlobals');
const { loadSystem } = require('./helpers/loadSystem');

let Provisioning;
let Sheet;
let RequestState;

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

function seedRequest(overrides) {
  const request = Object.assign(
    {
      id: 'req-1',
      givenNames: 'Jose Angel',
      surname: 'Morena Garcia',
      personalEmail: 'jose.personal@gmail.com',
      phone: '+34600111222',
      jobTitle: 'Researcher',
      photoDriveLink: '',
      requestedGroupIds: 'urv,informatica',
      status: RequestState.STATUS.PENDING_PROVISIONING,
    },
    overrides
  );
  Sheet.appendRequest(request);
  return request;
}

beforeAll(() => {
  installGasMocks();
  loadSystem();
  Provisioning = global.Provisioning;
  Sheet = global.Sheet;
  RequestState = global.RequestState;
});

beforeEach(() => {
  installGasMocks();
  configureRuntime();
  // Provisioning.js/Groups.js only ever talk to the Directory API through
  // DirectoryClient (see CLAUDE.md) - stubbing it here, one seam above the
  // HTTP transport, keeps these tests about orchestration/error-handling,
  // not wire format (DirectoryClient's own HTTP behavior is covered by
  // test/directoryClient.test.js).
  global.DirectoryClient = {
    userExists: jest.fn(() => false),
    insertUser: jest.fn(),
    setUserPhoto: jest.fn(),
    addMember: jest.fn(),
  };
});

describe('Provisioning.extractDriveFileId_', () => {
  test('extracts the id from a /d/<id>/view style link', () => {
    expect(Provisioning.extractDriveFileId_('https://drive.google.com/file/d/1A2B3C4D5E/view')).toBe(
      '1A2B3C4D5E'
    );
  });

  test('extracts the id from an ?id=<id> style link', () => {
    expect(Provisioning.extractDriveFileId_('https://drive.google.com/open?id=1A2B3C4D5E')).toBe(
      '1A2B3C4D5E'
    );
  });

  test('returns null for an unrecognized link', () => {
    expect(Provisioning.extractDriveFileId_('https://example.com/not-drive')).toBeNull();
  });
});

describe('Provisioning.provisionRequest', () => {
  test('creates the derived email, adds groups, sets photo, and reaches WELCOME_SENT', () => {
    const request = seedRequest({ photoDriveLink: 'https://drive.google.com/file/d/1A2B3C4D5E/view' });

    const result = Provisioning.provisionRequest(request);

    expect(result.ok).toBe(true);
    expect(result.email).toBe('jamorena@asbtec.cat');
    expect(global.DirectoryClient.insertUser).toHaveBeenCalledWith(
      expect.objectContaining({ primaryEmail: 'jamorena@asbtec.cat', changePasswordAtNextLogin: true })
    );
    expect(global.DirectoryClient.addMember).toHaveBeenCalledTimes(2);
    expect(global.DirectoryClient.setUserPhoto).toHaveBeenCalled();
    expect(global.GmailApp.sendEmail).toHaveBeenCalledWith(
      'jose.personal@gmail.com',
      expect.any(String),
      '',
      expect.any(Object)
    );

    const found = Sheet.findRequestById('req-1');
    expect(found.record.status).toBe(RequestState.STATUS.WELCOME_SENT);
    expect(found.record.generatedEmail).toBe('jamorena@asbtec.cat');
  });

  test('sets title, department and employee type on the new account', () => {
    const request = seedRequest({
      jobTitle: 'Col·laborador de la Delegació de la URV',
      employeeType: 'Col·laborador Delegació',
      department: 'Delegació de la URV',
    });
    Provisioning.provisionRequest(request);

    const insertedUser = global.DirectoryClient.insertUser.mock.calls[0][0];
    expect(insertedUser.organizations).toEqual([
      {
        title: 'Col·laborador de la Delegació de la URV',
        department: 'Delegació de la URV',
        description: 'Col·laborador Delegació',
        primary: true,
      },
    ]);
  });

  test('sets the Responsable (first approver) as the account manager', () => {
    const request = seedRequest({ firstApproverEmail: 'ateixido@asbtec.cat' });
    Provisioning.provisionRequest(request);

    const insertedUser = global.DirectoryClient.insertUser.mock.calls[0][0];
    expect(insertedUser.relations).toEqual([{ type: 'manager', value: 'ateixido@asbtec.cat' }]);
  });

  test('omits organizations entirely when no employee fields were given', () => {
    const request = seedRequest({ jobTitle: '' });
    Provisioning.provisionRequest(request);

    const insertedUser = global.DirectoryClient.insertUser.mock.calls[0][0];
    expect(insertedUser.organizations).toBeUndefined();
  });

  test('never sends a password anywhere - the account is created with an unknown, discarded one', () => {
    const request = seedRequest({});
    Provisioning.provisionRequest(request);

    const insertedUser = global.DirectoryClient.insertUser.mock.calls[0][0];
    expect(insertedUser.password).toBeTruthy();
    expect(insertedUser.changePasswordAtNextLogin).toBe(true);

    const welcomeCall = global.GmailApp.sendEmail.mock.calls.find(
      (call) => call[0] === 'jose.personal@gmail.com'
    );
    expect(welcomeCall[3].htmlBody).not.toContain(insertedUser.password);
  });

  test('appends a numeric suffix on a local-part collision', () => {
    global.DirectoryClient.userExists.mockImplementationOnce(() => true);
    const request = seedRequest({});

    const result = Provisioning.provisionRequest(request);
    expect(result.email).toBe('jamorena2@asbtec.cat');
  });

  test('a broken/unparseable photo link does not fail provisioning', () => {
    const request = seedRequest({ photoDriveLink: 'not-a-drive-link' });
    const result = Provisioning.provisionRequest(request);

    expect(result.ok).toBe(true);
    expect(global.DirectoryClient.setUserPhoto).not.toHaveBeenCalled();
  });

  test('a hard failure (e.g. user creation) parks the request in PROVISIONING_ERROR and alerts approvers', () => {
    global.DirectoryClient.insertUser.mockImplementation(() => {
      throw new Error('Quota exceeded');
    });
    const request = seedRequest({});

    const result = Provisioning.provisionRequest(request);

    expect(result.ok).toBe(false);
    const found = Sheet.findRequestById('req-1');
    expect(found.record.status).toBe(RequestState.STATUS.PROVISIONING_ERROR);
    expect(found.record.lastError).toContain('Quota exceeded');
    expect(global.GmailApp.sendEmail).toHaveBeenCalledWith(
      'informatica@asbtec.cat',
      expect.any(String),
      '',
      expect.any(Object)
    );
  });
});
