const { installGasMocks } = require('./mocks/gasGlobals');
const { loadSystem } = require('./helpers/loadSystem');

let WebApp;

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

beforeAll(() => {
  installGasMocks();
  loadSystem();
  WebApp = require('../src/WebApp.js');
});

beforeEach(() => {
  installGasMocks();
  configureRuntime();
});

describe('doGet', () => {
  test('shows an error when no token is supplied', () => {
    const output = WebApp.doGet({ parameter: {} });
    expect(output.getContent()).toMatch(/Missing token/);
  });

  test('shows an error when the identity cannot be verified', () => {
    global.Session.getActiveUser = () => ({ getEmail: () => '' });
    const output = WebApp.doGet({ parameter: { t: 'whatever' } });
    expect(output.getContent()).toMatch(/verify your identity/);
  });

  test('delegates a valid-looking request to Approvals and reflects the outcome', () => {
    global.Session.__setActiveUser('manager@asbtec.cat');
    const output = WebApp.doGet({ parameter: { t: 'garbage.token' } });
    expect(output.getContent()).toMatch(/invalid or has expired/);
  });
});
