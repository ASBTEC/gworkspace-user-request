/**
 * auth.js
 *
 * Obtains an access token for the Admin SDK Directory API, authenticating
 * as this function's own runtime service account - no impersonation, no
 * key file in production.
 *
 * In Cloud Functions/Cloud Run, GoogleAuth() with no keyFile uses
 * Application Default Credentials, which resolves to the metadata server
 * and the `--service-account` the function was deployed with. Locally,
 * ADC falls back to `GOOGLE_APPLICATION_CREDENTIALS` (point it at
 * secrets/service-account-key.json from the repo root, or run
 * `gcloud auth application-default login`) - see functions/
 * provisioning-directory-api/README section in the root secrets/README.md.
 */
const { GoogleAuth } = require('google-auth-library');

const SCOPES = [
  'https://www.googleapis.com/auth/admin.directory.user',
  'https://www.googleapis.com/auth/admin.directory.group',
  'https://www.googleapis.com/auth/admin.directory.group.member',
];

let cachedAuth = null;

function getAuth() {
  if (!cachedAuth) {
    cachedAuth = new GoogleAuth({ scopes: SCOPES });
  }
  return cachedAuth;
}

async function getAccessToken() {
  const client = await getAuth().getClient();
  const { token } = await client.getAccessToken();
  if (!token) {
    throw new Error('Failed to obtain an access token for the Directory API.');
  }
  return token;
}

module.exports = { getAccessToken, SCOPES };
