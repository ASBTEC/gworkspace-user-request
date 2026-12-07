const { installGasMocks } = require('./mocks/gasGlobals');
const { loadSystem } = require('./helpers/loadSystem');

let Approvals;
let Sheet;
let RequestState;

const baseFormData = {
  requesterEmail: 'hr@asbtec.cat',
  givenNames: 'Jose Angel',
  surname: 'Morena Garcia',
  personalEmail: 'jose.personal@gmail.com',
  phone: '+34600111222',
  jobTitle: 'Researcher',
  notes: 'Starts Monday',
  photoDriveLink: '',
  requestedGroupIds: ['urv', 'informatica'],
  firstApproverEmail: 'manager@asbtec.cat',
};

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

/**
 * Pulls the signed token out of an approval email's Approve/Reject link.
 * The first-approval stage now wraps its links through Google's Account
 * Chooser (accounts.google.com/AccountChooser?Email=...&continue=<execUrl>)
 * to avoid multi-account browser mixups - see Notifications.js - so the
 * token may be directly in the href (final stage) or URL-encoded inside
 * a `continue` parameter (first stage). Handle both.
 */
function extractToken(html, linkText) {
  const hrefMatch = html.match(new RegExp('href="([^"]*)"[^>]*>' + linkText));
  const href = hrefMatch[1];

  const directMatch = href.match(/[?&]t=([^&"]+)/);
  if (directMatch) {
    return decodeURIComponent(directMatch[1]);
  }

  const continueMatch = href.match(/[?&]continue=([^&"]+)/);
  const execUrl = decodeURIComponent(continueMatch[1]);
  const tMatch = execUrl.match(/[?&]t=([^&]+)/);
  return decodeURIComponent(tMatch[1]);
}

beforeAll(() => {
  installGasMocks();
  loadSystem();
  Approvals = global.Approvals;
  Sheet = global.Sheet;
  RequestState = global.RequestState;
});

beforeEach(() => {
  installGasMocks();
  configureRuntime();
  // Approvals.js only talks to the Directory API (final-approver group
  // membership) through DirectoryClient - see CLAUDE.md/DirectoryClient.js.
  global.DirectoryClient = { isGroupMember: jest.fn(() => false) };
});

describe('Approvals.submitRequest', () => {
  test('rejects an invalid personal email', () => {
    expect(() =>
      Approvals.submitRequest(Object.assign({}, baseFormData, { personalEmail: 'not-an-email' }))
    ).toThrow();
  });

  test('rejects an approver outside the Workspace domain', () => {
    expect(() =>
      Approvals.submitRequest(Object.assign({}, baseFormData, { firstApproverEmail: 'outsider@gmail.com' }))
    ).toThrow();
  });

  test('rejects an unknown/unauthorized group identifier', () => {
    expect(() =>
      Approvals.submitRequest(Object.assign({}, baseFormData, { requestedGroupIds: ['urv', 'super-admins'] }))
    ).toThrow(/super-admins/);
  });

  test('creates a PENDING_FIRST_APPROVAL request and emails the first approver', () => {
    const record = Approvals.submitRequest(baseFormData);

    expect(record.status).toBe(RequestState.STATUS.PENDING_FIRST_APPROVAL);
    expect(global.GmailApp.sendEmail).toHaveBeenCalledWith(
      'manager@asbtec.cat',
      expect.any(String),
      '',
      expect.objectContaining({ htmlBody: expect.any(String) })
    );

    const found = Sheet.findRequestById(record.id);
    expect(found.record.status).toBe(RequestState.STATUS.PENDING_FIRST_APPROVAL);
  });

  test('the first-approval email routes its links through Account Chooser hinting the expected approver', () => {
    Approvals.submitRequest(baseFormData);
    const html = global.GmailApp.sendEmail.mock.calls[0][3].htmlBody;

    expect(html).toContain('https://accounts.google.com/AccountChooser?Email=manager%40asbtec.cat');
    // The token must still be extractable end-to-end through the wrapper.
    expect(extractToken(html, 'Approve')).toEqual(expect.any(String));
  });
});

describe('Approvals.handleApprovalClick', () => {
  function submitAndGetTokenFromEmail() {
    Approvals.submitRequest(baseFormData);
    const html = global.GmailApp.sendEmail.mock.calls[0][3].htmlBody;
    return extractToken(html, 'Approve');
  }

  test('rejects when the authenticated caller is not the expected approver', () => {
    const token = submitAndGetTokenFromEmail();
    global.Session.__setActiveUser('someone-else@asbtec.cat');

    const result = Approvals.handleApprovalClick(token, 'someone-else@asbtec.cat');
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/not the expected approver/);
  });

  test('first approver approving advances the request and emails the final approvers group', () => {
    const token = submitAndGetTokenFromEmail();
    global.Session.__setActiveUser('manager@asbtec.cat');

    const result = Approvals.handleApprovalClick(token, 'manager@asbtec.cat');
    expect(result.ok).toBe(true);

    expect(global.GmailApp.sendEmail).toHaveBeenCalledWith(
      'informatica@asbtec.cat',
      expect.any(String),
      '',
      expect.any(Object)
    );
  });

  test('first approver rejecting stops the workflow', () => {
    Approvals.submitRequest(baseFormData);
    const html = global.GmailApp.sendEmail.mock.calls[0][3].htmlBody;
    const token = extractToken(html, 'Reject');

    const result = Approvals.handleApprovalClick(token, 'manager@asbtec.cat');
    expect(result.ok).toBe(true);
    expect(result.message).toContain(RequestState.STATUS.REJECTED_BY_FIRST_APPROVER);
  });

  test('a token cannot be replayed after the request has moved on', () => {
    const token = submitAndGetTokenFromEmail();
    Approvals.handleApprovalClick(token, 'manager@asbtec.cat');

    const secondAttempt = Approvals.handleApprovalClick(token, 'manager@asbtec.cat');
    expect(secondAttempt.ok).toBe(false);
  });

  test('final approval by a member of the approvers group moves the request to PENDING_PROVISIONING', () => {
    const firstToken = submitAndGetTokenFromEmail();
    Approvals.handleApprovalClick(firstToken, 'manager@asbtec.cat');

    const finalHtml = global.GmailApp.sendEmail.mock.calls[1][3].htmlBody;
    const finalToken = extractToken(finalHtml, 'Approve');

    global.DirectoryClient.isGroupMember.mockReturnValue(true);
    const result = Approvals.handleApprovalClick(finalToken, 'it-staff@asbtec.cat');

    expect(result.ok).toBe(true);
    expect(result.message).toContain(RequestState.STATUS.PENDING_PROVISIONING);
  });

  test('a forged/invalid token is rejected outright', () => {
    const result = Approvals.handleApprovalClick('garbage.token', 'manager@asbtec.cat');
    expect(result.ok).toBe(false);
  });
});
