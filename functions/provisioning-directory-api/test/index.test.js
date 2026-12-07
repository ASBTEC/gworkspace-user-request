jest.mock('../lib/auth');
jest.mock('../lib/directory');

const { getAccessToken } = require('../lib/auth');
const directory = require('../lib/directory');
const { handleRequest } = require('../index');

function mockResponse() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

beforeEach(() => {
  jest.resetAllMocks();
  getAccessToken.mockResolvedValue('fake-token');
});

test('rejects non-POST requests', async () => {
  const res = mockResponse();
  await handleRequest({ method: 'GET' }, res);
  expect(res.status).toHaveBeenCalledWith(405);
});

test('rejects an unknown op', async () => {
  const res = mockResponse();
  await handleRequest({ method: 'POST', body: { op: 'nonsense' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
});

test('users.get returns {exists: true} when the user is found', async () => {
  directory.getUser.mockResolvedValue({ primaryEmail: 'jamorena@asbtec.cat' });
  const res = mockResponse();

  await handleRequest(
    { method: 'POST', body: { op: 'users.get', payload: { email: 'jamorena@asbtec.cat' } } },
    res
  );

  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith({ ok: true, data: { exists: true } });
});

test('users.insert forwards the created primaryEmail', async () => {
  directory.insertUser.mockResolvedValue({ primaryEmail: 'jamorena@asbtec.cat' });
  const res = mockResponse();

  await handleRequest({ method: 'POST', body: { op: 'users.insert', payload: { user: {} } } }, res);

  expect(res.json).toHaveBeenCalledWith({ ok: true, data: { primaryEmail: 'jamorena@asbtec.cat' } });
});

test('members.hasMember forwards the boolean result', async () => {
  directory.hasMember.mockResolvedValue(true);
  const res = mockResponse();

  await handleRequest(
    {
      method: 'POST',
      body: { op: 'members.hasMember', payload: { groupEmail: 'g@asbtec.cat', email: 'u@asbtec.cat' } },
    },
    res
  );

  expect(res.json).toHaveBeenCalledWith({ ok: true, data: { isMember: true } });
});

test('propagates a DirectoryApiError status code', async () => {
  const { DirectoryApiError } = jest.requireActual('../lib/directory');
  directory.addMember.mockRejectedValue(new DirectoryApiError('Member already exists.', 409));
  const res = mockResponse();

  await handleRequest(
    {
      method: 'POST',
      body: { op: 'members.insert', payload: { groupEmail: 'g@asbtec.cat', email: 'u@asbtec.cat' } },
    },
    res
  );

  expect(res.status).toHaveBeenCalledWith(409);
  expect(res.json).toHaveBeenCalledWith({ ok: false, error: { message: 'Member already exists.' } });
});

test('falls back to 500 for an error with no status', async () => {
  directory.insertUser.mockRejectedValue(new Error('unexpected'));
  const res = mockResponse();

  await handleRequest({ method: 'POST', body: { op: 'users.insert', payload: { user: {} } } }, res);

  expect(res.status).toHaveBeenCalledWith(500);
});
