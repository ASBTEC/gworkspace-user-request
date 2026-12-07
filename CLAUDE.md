# CLAUDE.md

Guidance for AI coding agents (and humans) working in this repository.

## What this project is

A self-service Google Workspace account request system, built as a single
Google Apps Script project (managed locally via `clasp`, not the online
editor). Flow: **Google Form → two-stage email approval → automated account
provisioning → welcome email**. Full design rationale lives in the README.

## Architecture rules — read before editing `src/`

1. **Apps Script global scope.** Every file in `src/` is concatenated into
   one shared global scope when pushed to Google (that's how Apps Script
   projects work — there are no ES modules). Each module is written as
   `var ModuleName = (function () { ...; return {...}; })();` to act like a
   namespace and avoid clobbering. Entry points that Apps Script must call
   by exact name (`doGet`, `onFormSubmit`, `processProvisioningQueue`,
   `installTriggers`, `setScriptProperties`) are plain global functions,
   not part of a namespace — keep them thin, pushing logic into a
   namespaced module instead of growing them.
2. **Node/Jest testability.** Every module ends with:
   ```js
   if (typeof module !== 'undefined' && module.exports) {
     module.exports = ModuleName;
   }
   ```
   This is a no-op inside real Apps Script (`module` is undefined there)
   but lets Jest `require()` the file directly. Keep this pattern on any
   new file. Tests load fake GAS globals from `test/mocks/gasGlobals.js`
   and wire up the module graph via `test/helpers/loadSystem.js` — extend
   both when adding a module that depends on other `src/` modules or on a
   GAS service not already mocked.
3. **Never call Google services (or the Directory Cloud Function) outside
   their owning module.** `Sheet.js` is the only file that touches
   `SpreadsheetApp`. `Notifications.js` is the only file that touches
   `GmailApp`. **`DirectoryClient.js` is the only file that touches
   `UrlFetchApp`/the `provisioning-directory-api` Cloud Function** —
   `Provisioning.js`, `Groups.js`, and `Approvals.js` call
   `DirectoryClient.*` for anything Directory-related and never touch
   `UrlFetchApp` themselves. (Nothing in `src/` calls the `AdminDirectory`
   advanced service directly any more — that call moved into the Cloud
   Function itself, `functions/provisioning-directory-api/lib/directory.js`;
   see the "identity architecture" note below.) This is what keeps every
   other module (`Approvals.js`, `RequestState.js`, `EmailAddress.js`,
   `Security.js`) pure and trivially unit-testable without a single mock.
   Keep it that way.
4. **Security invariants — do not weaken without a deliberate, reviewed
   decision:**
   - An approval link's request ID/stage/action is never trusted from the
     URL alone; it must come from inside a `Security.verifyToken`-checked
     payload (`src/Security.js`).
   - A valid token is necessary but never sufficient to authorize an
     action — `Approvals.handleApprovalClick` must also check the
     **authenticated** caller (`Session.getActiveUser().getEmail()`,
     never a query parameter) against the expected approver for that
     stage.
   - Group identifiers coming from the form/request are always resolved
     against the server-side allowlist in `Config.getAllowedGroups()`
     (`Groups.resolveGroupEmails`) — never pass a client-supplied group
     email straight to `AdminDirectory`.
   - No password is ever generated to be shown, emailed, or logged. See
     `Provisioning.js` for why and how account activation works instead.
5. **State machine, not booleans.** Request lifecycle transitions live
   only in `RequestState.js`. If you need a new state or transition, add
   it there and update the diagram in that file's header comment — don't
   special-case status strings elsewhere.
6. **Extending the form.** Adding/renaming a form question should only
   ever require touching `src/Triggers.js` (`FORM_FIELD_TITLES` /
   `GROUP_LABEL_TO_ID`) and `Sheet.js`'s `REQUEST_COLUMNS` array. If a
   change ripples further than that, the abstraction has leaked — fix the
   abstraction, not just the symptom.

## Commands

Run via `make` (see `make help`) or directly with `npm run <script>` — both
end up doing the same thing; `make` targets also wrap the Docker-based
equivalents (`make docker-*`) for a Node-free workflow. Prefer whichever
the user is already using in their terminal history.

- `make test` / `make lint` / `make format` — as named, for the Apps
  Script code (`src/`/`test/`).
- `make ci` — what GitHub Actions runs on every push/PR (lint + format
  check + test). Run this before considering any change to `src/` done.
- `make deploy` — `clasp push && clasp deploy`, real infrastructure. Never
  run this without the user explicitly asking to deploy.
- `make functions-test` / `make functions-lint` / `make functions-ci` —
  the same, for `functions/provisioning-directory-api` (a separate
  subproject, separate `package.json`/dependencies/Jest config — root
  `make test` deliberately does not run these, see `jest.config.js`'s
  `testPathIgnorePatterns`). `make functions-deploy` (needs
  `RUNTIME_SERVICE_ACCOUNT=<sa-email>`) does a manual deploy; never run it
  without the user explicitly asking to deploy.

## Non-obvious infra facts

- **Identity architecture, final.** The Apps Script project itself, its
  installed triggers, and the CI/CD `clasp` credentials belong to
  **`automatitzacions@asbtec.cat`** (see README → Infrastructure setup step 0)
  rather than a personal account, for the same reason as always — Apps
  Script installable triggers execute with the authorization of whoever
  _created_ them, not the current user. This mailbox is deliberately
  generic (not `gworkspace-user-request@...`) — it's meant to eventually
  own other similarly low-privilege internal automations too, each with
  its own dedicated GCP service account for whatever privilege it
  individually needs; don't assume it's specific to this project. **It
  holds zero Workspace admin role.** Directory privilege (create users,
  manage groups) lives entirely in a separate GCP service account
  (`gworkspace-user-request@gworkspace-user-request.iam.gserviceaccount.com`)
  with a Workspace admin role assigned **directly to it** (no
  impersonation), invoked via `functions/provisioning-directory-api` — a
  Cloud Function that `src/DirectoryClient.js` calls over an
  IAM-authenticated HTTP request (`ScriptApp.getIdentityToken()`,
  `roles/run.invoker`). So the Apps Script-owning account's only
  Directory-related capability is "may invoke this one Cloud Function" —
  it holds zero Workspace admin privilege (`appsscript.json`'s
  `oauthScopes` no longer include any `admin.directory.*` scope at all).
  The Cloud Function is its own subproject (own `package.json`/tests/lint
  under `functions/provisioning-directory-api`), deployed separately via
  `.github/workflows/deploy-directory-function.yml` using Workload
  Identity Federation — no service-account key involved in CI. Deployment
  details, required GitHub secrets, and the one-time GCP setup are in
  `secrets/README.md` items 4-5. If you're ever asked to help set any of
  this up "as me"/under a personal login, point back to this instead —
  that's the exact dependency-on-one-person problem this design
  deliberately avoids.
- **`ScriptApp.getIdentityToken()`'s audience is the Apps Script
  project's own OAuth client ID, not the Cloud Function's URL.** Cloud
  Run/Functions won't accept that token until the service is explicitly
  configured to trust that audience (`gcloud run services update
provisioning-directory-api --add-custom-audiences=<client ID>`) — this
  is a one-time manual step done after the Apps Script project exists
  (README → Infrastructure setup step 8), not something `appsscript.json`
  or the deploy pipeline handles automatically. Also requires the
  `"openid"` OAuth scope in `appsscript.json` (already present) — without
  it `getIdentityToken()` can't produce a token at all. If
  `DirectoryClient.js` calls start failing with a 401/403 that isn't the
  `roles/run.invoker` binding, check this first.
- **`clasp push` vs `clasp deploy` — these update different things.**
  Installable triggers (`onFormSubmit`, `processProvisioningQueue`) always
  execute the latest `clasp push`ed code immediately (no deployment
  involved). Only the Web App's `/exec` URL (`WebApp.doGet`, hit by
  approval-link clicks) is pinned to a specific frozen deployment version
  — plain `clasp deploy` with no `-i` flag **creates a brand-new
  deployment (a brand-new URL) every time**, silently orphaning the old
  one still referenced by `WEBAPP_URL`. `make deploy` reads a
  `deploymentId` field from `.clasp.json` (not part of clasp's own
  schema, added by this project) and passes `-i` when present so repeat
  deploys update the same URL. If that field is ever missing/empty,
  `make deploy` will mint a new deployment and print a reminder to save
  the new ID back into `.clasp.json` — don't skip that step, and remember
  to update `WEBAPP_URL` too if you ever do end up with a new URL. For
  most changes (anything not touching `src/WebApp.js`), `make push` alone
  is sufficient — prefer it over `make deploy` to avoid unnecessary
  deployment/URL churn.
- **A FORM-bound `onFormSubmit` installable trigger's event object has
  `e.response` (a `FormResponse`), never `e.namedValues`/`e.values`.**
  `namedValues` only exists on the older Spreadsheet-bound flavor of this
  trigger (installed from the response Sheet's own script, not the
  Form's). `Triggers.js`'s `readFormAnswers_` reads answers via
  `e.response.getItemResponses()` + `.getItem().getTitle()`/`.getResponse()`
  for exactly this reason — don't reintroduce a `namedValues` read here,
  it will silently receive an empty object forever. Checkbox items return
  a real `String[]` from `getResponse()`, not a comma-joined string.
- **First-approval links are wrapped through Google's Account Chooser**
  (`accounts.google.com/AccountChooser?Email=<approver>&continue=<execUrl>`,
  built in `Notifications.buildActionUrl_`) because people signed into
  several Google accounts in one browser otherwise land on whichever
  account is currently "active" for that domain-restricted Web App,
  producing a confusing generic Drive "can't open this file" error
  instead of a clear sign-in prompt. Final-approval links are deliberately
  **not** wrapped this way, since that email goes to a Google Group, so
  there's no single known account to hint.
- `appsscript.json` lives inside `src/` (clasp's `rootDir`), not at the
  repo root.
- `secrets/` is git-ignored except for `.example.json` files and this
  file list. Real Script Properties are never stored in Git — only their
  key names and placeholder values, in `secrets/script-properties.example.json`.
- Docker packages the Node/clasp _tooling_, not the running application —
  Apps Script code always executes on Google's infrastructure. Don't
  interpret "containerize the app" requests as meaning something else is
  needed here; the existing `docker-compose.yml` services already cover
  lint/test/push/deploy.
