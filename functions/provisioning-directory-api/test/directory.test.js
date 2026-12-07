const {
  getUser,
  insertUser,
  setUserPhoto,
  addMember,
  hasMember,
  DirectoryApiError,
} = require('../lib/directory');

function mockFetchOnce(status, body) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

const TOKEN = 'fake-token';

afterEach(() => {
  jest.resetAllMocks();
});

describe('getUser', () => {
  test('returns the user resource on success', async () => {
    mockFetchOnce(200, { primaryEmail: 'jamorena@asbtec.cat' });
    const user = await getUser(TOKEN, 'jamorena@asbtec.cat');
    expect(user).toEqual({ primaryEmail: 'jamorena@asbtec.cat' });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/users/jamorena%40asbtec.cat'),
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: `Bearer ${TOKEN}` }),
      })
    );
  });

  test('returns null on 404 (user does not exist)', async () => {
    mockFetchOnce(404, { error: { message: 'Not Found' } });
    const user = await getUser(TOKEN, 'nobody@asbtec.cat');
    expect(user).toBeNull();
  });

  test('rethrows on other errors', async () => {
    mockFetchOnce(500, { error: { message: 'boom' } });
    await expect(getUser(TOKEN, 'x@asbtec.cat')).rejects.toThrow('boom');
  });
});

describe('insertUser', () => {
  test('returns the created user on success', async () => {
    mockFetchOnce(200, { primaryEmail: 'jamorena@asbtec.cat' });
    const user = await insertUser(TOKEN, { primaryEmail: 'jamorena@asbtec.cat' });
    expect(user.primaryEmail).toBe('jamorena@asbtec.cat');
  });

  test('throws a DirectoryApiError on failure', async () => {
    mockFetchOnce(400, { error: { message: 'Invalid Input' } });
    await expect(insertUser(TOKEN, {})).rejects.toThrow(DirectoryApiError);
  });
});

describe('setUserPhoto', () => {
  test('resolves on success', async () => {
    mockFetchOnce(200, {});
    await expect(setUserPhoto(TOKEN, 'jamorena@asbtec.cat', 'base64data')).resolves.toBeUndefined();
  });

  test('throws on failure', async () => {
    mockFetchOnce(403, { error: { message: 'Not Authorized' } });
    await expect(setUserPhoto(TOKEN, 'jamorena@asbtec.cat', 'base64data')).rejects.toThrow('Not Authorized');
  });
});

describe('addMember', () => {
  test('resolves on success', async () => {
    mockFetchOnce(200, {});
    await expect(addMember(TOKEN, 'urv@asbtec.cat', 'jamorena@asbtec.cat')).resolves.toBeUndefined();
  });

  test('normalizes a 409 into a "Member already exists." message', async () => {
    mockFetchOnce(409, { error: { message: 'Entity already exists.' } });
    await expect(addMember(TOKEN, 'urv@asbtec.cat', 'jamorena@asbtec.cat')).rejects.toThrow(
      'Member already exists.'
    );
  });

  test('rethrows other errors unchanged', async () => {
    mockFetchOnce(500, { error: { message: 'boom' } });
    await expect(addMember(TOKEN, 'urv@asbtec.cat', 'jamorena@asbtec.cat')).rejects.toThrow('boom');
  });
});

describe('hasMember', () => {
  test('returns true when isMember is true', async () => {
    mockFetchOnce(200, { isMember: true });
    await expect(hasMember(TOKEN, 'informatica@asbtec.cat', 'maria@asbtec.cat')).resolves.toBe(true);
  });

  test('returns false when isMember is false', async () => {
    mockFetchOnce(200, { isMember: false });
    await expect(hasMember(TOKEN, 'informatica@asbtec.cat', 'maria@asbtec.cat')).resolves.toBe(false);
  });

  test('throws on error responses (caller decides how to handle)', async () => {
    mockFetchOnce(404, { error: { message: 'Not Found' } });
    await expect(hasMember(TOKEN, 'informatica@asbtec.cat', 'maria@asbtec.cat')).rejects.toThrow('Not Found');
  });
});
