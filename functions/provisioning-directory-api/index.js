/**
 * index.js
 *
 * Cloud Function entry point. Deployed with `--no-allow-unauthenticated`,
 * so Google's own IAM layer authenticates/authorizes the caller BEFORE
 * this code ever runs - there is deliberately no token verification here.
 * If a request reaches handleRequest, IAM already decided the caller (the
 * Apps Script project's owning identity, granted roles/run.invoker) was
 * allowed to invoke it.
 *
 * Stateless proxy: no Sheets/audit-log access here. All orchestration,
 * retries, and non-fatal error handling stay in Apps Script exactly as
 * they were before this migration - this function only translates one
 * HTTP op into one Directory API call and reports back what happened.
 */
const functions = require('@google-cloud/functions-framework');
const { getAccessToken } = require('./lib/auth');
const directory = require('./lib/directory');

const HANDLERS = {
  'users.get': async (payload, token) => {
    const user = await directory.getUser(token, payload.email);
    return { exists: !!user };
  },
  'users.insert': async (payload, token) => {
    const user = await directory.insertUser(token, payload.user);
    return { primaryEmail: user.primaryEmail };
  },
  'users.photos.update': async (payload, token) => {
    await directory.setUserPhoto(token, payload.email, payload.photoData);
    return {};
  },
  'members.insert': async (payload, token) => {
    await directory.addMember(token, payload.groupEmail, payload.email);
    return {};
  },
  'members.hasMember': async (payload, token) => {
    const isMember = await directory.hasMember(token, payload.groupEmail, payload.email);
    return { isMember };
  },
};

async function handleRequest(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: { message: 'Method not allowed' } });
    return;
  }

  const { op, payload } = req.body || {};
  const handler = HANDLERS[op];
  if (!handler) {
    res.status(400).json({ ok: false, error: { message: `Unknown op: ${op}` } });
    return;
  }

  try {
    const token = await getAccessToken();
    const data = await handler(payload || {}, token);
    res.status(200).json({ ok: true, data });
  } catch (err) {
    const status = err && err.status >= 400 && err.status < 600 ? err.status : 500;
    res
      .status(status)
      .json({ ok: false, error: { message: err && err.message ? err.message : String(err) } });
  }
}

functions.http('provisioningDirectoryApi', handleRequest);

module.exports = { handleRequest, HANDLERS };
