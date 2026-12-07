#!/usr/bin/env node
/**
 * Proves the GCP service account holding the Workspace admin role can
 * actually call the Admin SDK Directory API, BEFORE any of that gets
 * wired into application code (Cloud Function, Apps Script, etc.).
 *
 * The role is assigned directly to the service account (Admin Console ->
 * Admin roles -> a role's "Admins" tab -> "Assign service accounts and
 * users", by email - see secrets/README.md), not via Domain-Wide
 * Delegation, so this authenticates as the service account itself: no
 * `subject`/impersonation involved.
 *
 * Deliberately read-only (admin.directory.user.readonly) - this only
 * confirms the Read privilege and API wiring; it does not exercise
 * Create/Update or Groups, and it never creates/modifies anything.
 *
 * Usage:
 *   node scripts/verify-service-account.js [domain]
 *   (domain defaults to querying "my_customer" - pass e.g. asbtec.cat
 *   explicitly if that doesn't resolve for this account)
 */
const fs = require('fs');
const path = require('path');
const { GoogleAuth } = require('google-auth-library');

const KEY_PATH = path.join(__dirname, '..', 'secrets', 'service-account-key.json');
const SCOPES = ['https://www.googleapis.com/auth/admin.directory.user.readonly'];

async function main() {
  if (!fs.existsSync(KEY_PATH)) {
    console.error(`Missing ${KEY_PATH}.`);
    console.error('Download a JSON key for the service account (GCP Console -> IAM & Admin -> Service ');
    console.error('Accounts -> your account -> Keys -> Add key) and place it there. See secrets/README.md.');
    process.exit(1);
  }

  const keyFile = JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'));
  console.log(`Service account: ${keyFile.client_email}`);
  console.log(`GCP project:     ${keyFile.project_id}`);

  const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  const domainArg = args[0];
  const query = domainArg ? `domain=${encodeURIComponent(domainArg)}` : 'customer=my_customer';
  console.log(`Querying:        users.list?${query}&maxResults=1\n`);

  const auth = new GoogleAuth({ keyFile: KEY_PATH, scopes: SCOPES });
  const client = await auth.getClient();

  console.log('Requesting an access token (self-signed JWT, no impersonation)...');
  const { token } = await client.getAccessToken();
  if (!token) {
    throw new Error('Did not receive an access token from Google.');
  }
  console.log('Got a token. Calling the Admin SDK Directory API...\n');

  const response = await fetch(
    `https://admin.googleapis.com/admin/directory/v1/users?${query}&maxResults=1`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  const body = await response.json();

  if (!response.ok) {
    console.error(`FAILED - HTTP ${response.status}`);
    console.error(JSON.stringify(body, null, 2));
    console.error('\nCommon causes:');
    console.error(
      '  403 "Admin SDK API has not been used..." -> enable the Admin SDK API on this GCP project'
    );
    console.error('      (Console -> APIs & Services -> Library -> "Admin SDK API" -> Enable).');
    console.error('  403 "Not Authorized"                     -> the admin role isn\'t actually assigned to');
    console.error('      this service account - open the role in Admin Console and use the dedicated');
    console.error('      "Assign service account" button (not the generic "Members" list), by email.');
    console.error('  400 about "customer"/"domain"            -> re-run with your domain explicitly:');
    console.error('      node scripts/verify-service-account.js asbtec.cat');
    process.exit(1);
  }

  const users = body.users || [];
  console.log(`SUCCESS - the service account can read the Directory (${users.length} user(s) returned).`);
  if (users[0]) {
    console.log(`Sample record: ${users[0].primaryEmail} (id ${users[0].id})`);
  }
  console.log(
    '\n(Full records are deliberately not printed here - they contain PII like personal email/phone/' +
      'manager. Add --full if you specifically need to inspect a raw record.)'
  );
  console.log(
    '\nThis only exercised the Read privilege via a read-only scope. Create/Update (Users) and ' +
      'Read/Update (Groups) are not tested here, but the fact that authentication + the direct role ' +
      'assignment both work is the part most likely to be misconfigured - the rest follows the same path.'
  );

  if (process.argv.includes('--full')) {
    console.log('\n--full requested, raw response:');
    console.log(JSON.stringify(body, null, 2));
  }
}

main().catch((err) => {
  console.error('Verification script crashed:');
  console.error(err);
  process.exit(1);
});
