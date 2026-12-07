/**
 * directory.js
 *
 * Thin wrappers over the Admin SDK Directory REST API - the direct
 * equivalent of what src/Provisioning.js, src/Groups.js and src/Approvals.js
 * used to call via the AdminDirectory advanced service in Apps Script.
 *
 * Each function takes an access token as a parameter (dependency
 * injection, not a module-level singleton) so tests can mock fetch without
 * mocking auth. Error messages are deliberately worded to match what the
 * Apps Script side already string-matches on (e.g. "Member already
 * exists"), so src/Groups.js's existing catch logic needs no changes.
 */
const BASE_URL = 'https://admin.googleapis.com/admin/directory/v1';

class DirectoryApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'DirectoryApiError';
    this.status = status;
  }
}

async function callDirectoryApi(token, path, options) {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options && options.headers),
    },
  });

  if (response.status === 204) {
    return null;
  }

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message =
      (body.error && body.error.message) || `Directory API request failed (HTTP ${response.status})`;
    throw new DirectoryApiError(message, response.status);
  }

  return body;
}

/** @returns {Object|null} the user resource, or null if it doesn't exist */
async function getUser(token, email) {
  try {
    return await callDirectoryApi(token, `/users/${encodeURIComponent(email)}`, { method: 'GET' });
  } catch (err) {
    if (err instanceof DirectoryApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

/** @returns {Object} the created user resource */
async function insertUser(token, userPayload) {
  return callDirectoryApi(token, '/users', { method: 'POST', body: JSON.stringify(userPayload) });
}

async function setUserPhoto(token, email, photoDataBase64) {
  await callDirectoryApi(token, `/users/${encodeURIComponent(email)}/photos/thumbnail`, {
    method: 'PUT',
    body: JSON.stringify({ photoData: photoDataBase64 }),
  });
}

async function addMember(token, groupEmail, userEmail) {
  try {
    await callDirectoryApi(token, `/groups/${encodeURIComponent(groupEmail)}/members`, {
      method: 'POST',
      body: JSON.stringify({ email: userEmail, role: 'MEMBER' }),
    });
  } catch (err) {
    if (err instanceof DirectoryApiError && err.status === 409) {
      throw new DirectoryApiError('Member already exists.', 409);
    }
    throw err;
  }
}

/** @returns {boolean} */
async function hasMember(token, groupEmail, email) {
  const result = await callDirectoryApi(
    token,
    `/groups/${encodeURIComponent(groupEmail)}/hasMember/${encodeURIComponent(email)}`,
    { method: 'GET' }
  );
  return !!(result && result.isMember);
}

module.exports = { getUser, insertUser, setUserPhoto, addMember, hasMember, DirectoryApiError };
