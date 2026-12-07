const { installGasMocks } = require('./mocks/gasGlobals');

let DirectoryClient;

beforeAll(() => {
  installGasMocks();
  global.Config = require('../src/Config.js');
  DirectoryClient = require('../src/DirectoryClient.js');
});

beforeEach(() => {
  installGasMocks();
  global.PropertiesService.getScriptProperties().setProperty(
    'DIRECTORY_FUNCTION_URL',
    'https://example-region-example-project.cloudfunctions.net/provisioning-directory-api'
  );
});

function mockFunctionResponse(status, body) {
  global.UrlFetchApp.fetch.mockReturnValue({
    getResponseCode: () => status,
    getContentText: () => JSON.stringify(body),
  });
}

describe('DirectoryClient', () => {
  test('sends a signed-in identity token and the op/payload as JSON', () => {
    mockFunctionResponse(200, { ok: true, data: { exists: true } });

    DirectoryClient.userExists('jamorena@asbtec.cat');

    expect(global.UrlFetchApp.fetch).toHaveBeenCalledWith(
      'https://example-region-example-project.cloudfunctions.net/provisioning-directory-api',
      expect.objectContaining({
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer fake-identity-token' },
        muteHttpExceptions: true,
      })
    );
    const payload = JSON.parse(global.UrlFetchApp.fetch.mock.calls[0][1].payload);
    expect(payload).toEqual({ op: 'users.get', payload: { email: 'jamorena@asbtec.cat' } });
  });

  test('userExists returns true/false from the function response', () => {
    mockFunctionResponse(200, { ok: true, data: { exists: true } });
    expect(DirectoryClient.userExists('jamorena@asbtec.cat')).toBe(true);

    mockFunctionResponse(200, { ok: true, data: { exists: false } });
    expect(DirectoryClient.userExists('nobody@asbtec.cat')).toBe(false);
  });

  test('insertUser throws with the function-provided message on failure', () => {
    mockFunctionResponse(400, { ok: false, error: { message: 'Invalid Input' } });
    expect(() => DirectoryClient.insertUser({ primaryEmail: 'x@asbtec.cat' })).toThrow('Invalid Input');
  });

  test('addMember propagates a "Member already exists" style message unchanged', () => {
    mockFunctionResponse(409, { ok: false, error: { message: 'Member already exists.' } });
    expect(() => DirectoryClient.addMember('urv@asbtec.cat', 'jamorena@asbtec.cat')).toThrow(
      'Member already exists.'
    );
  });

  test('isGroupMember returns true/false without throwing on success', () => {
    mockFunctionResponse(200, { ok: true, data: { isMember: true } });
    expect(DirectoryClient.isGroupMember('informatica@asbtec.cat', 'maria@asbtec.cat')).toBe(true);
  });

  test('isGroupMember defaults to false instead of throwing on any error', () => {
    mockFunctionResponse(500, { ok: false, error: { message: 'boom' } });
    expect(DirectoryClient.isGroupMember('informatica@asbtec.cat', 'maria@asbtec.cat')).toBe(false);
  });

  test('setUserPhoto throws on failure', () => {
    mockFunctionResponse(403, { ok: false, error: { message: 'Not Authorized' } });
    expect(() => DirectoryClient.setUserPhoto('jamorena@asbtec.cat', 'base64data')).toThrow('Not Authorized');
  });

  test('throws a clear error when the function response is not valid JSON', () => {
    global.UrlFetchApp.fetch.mockReturnValue({
      getResponseCode: () => 500,
      getContentText: () => 'not json',
    });
    expect(() => DirectoryClient.userExists('jamorena@asbtec.cat')).toThrow(/non-JSON response/);
  });
});
