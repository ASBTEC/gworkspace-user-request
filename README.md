<a id="readme-top"></a>

<div align="center">

# gworkspace-user-request

Self-service Google Workspace account provisioning, with a two-stage
approval workflow and full audit trail.

[Report a bug](https://github.com/AleixMT/gworkspace-user-request/issues) ·
[Request a feature](https://github.com/AleixMT/gworkspace-user-request/issues)

</div>

<details>
  <summary>Table of Contents</summary>
  <ol>
    <li><a href="#about-the-project">About The Project</a></li>
    <li><a href="#how-it-works">How It Works</a></li>
    <li><a href="#security-model">Security Model</a></li>
    <li><a href="#built-with">Built With</a></li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
        <li><a href="#prerequisites">Prerequisites</a></li>
        <li><a href="#infrastructure-setup-required-manual-steps">Infrastructure setup</a></li>
        <li><a href="#installation">Installation</a></li>
      </ul>
    </li>
    <li><a href="#usage">Usage (Makefile)</a></li>
    <li><a href="#testing-linting-and-formatting">Testing, Linting, and Formatting</a></li>
    <li><a href="#cicd">CI/CD</a></li>
    <li><a href="#extending-the-project">Extending the Project</a></li>
    <li><a href="#security-recommendations--open-questions">Security Recommendations &amp; Open Questions</a></li>
    <li><a href="#license">License</a></li>
  </ol>
</details>

## About The Project

Instead of an admin manually creating every new Google Workspace account,
this project lets any employee submit a **Google Form** requesting a new
account. The request is routed through **two approval emails** before an
account is ever created, and every step is written to an append-only audit
log in a Google Sheet.

Requested information:

- Given name(s) and surname
- Personal (non-institutional) email and phone number
- Groups to join (from a fixed, admin-controlled list)
- Profile photo (as a Drive link)
- Job title and free-text notes
- The email address of the person who should give first approval

The account's institutional email is derived automatically:
**initials of the given name(s) + first surname**, e.g. _Jose Angel Morena
Garcia_ → `jamorena@<yourdomain>`. Collisions are resolved with a numeric
suffix (`jamorena2@...`, `jamorena3@...`).

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## How It Works

```
 Google Form
      │
      ▼
 onFormSubmit trigger ──► Approvals.submitRequest()
      │                        │
      │                        ├─ validate personal email format
      │                        ├─ validate approver is @yourdomain
      │                        └─ resolve group names against the allowlist
      ▼
 PENDING_FIRST_APPROVAL ───────► email to the requester-chosen approver
      │  (Approve/Reject, signed link)
      ▼
 PENDING_FINAL_APPROVAL ───────► email to the final-approvers Google Group
      │  (Approve/Reject, signed link)
      ▼
 PENDING_PROVISIONING
      │  (picked up by a 5-minute time-driven trigger, not the HTTP request)
      ▼
 Provisioning.provisionRequest()
      │  ├─ create the Workspace account (random, unknown, discarded password)
      │  ├─ add to every requested group
      │  ├─ set profile photo from the Drive link (best-effort)
      │  └─ send the welcome email
      ▼
 WELCOME_SENT
```

A rejection at either stage short-circuits the flow into
`REJECTED_BY_FIRST_APPROVER` / `REJECTED_BY_FINAL_APPROVER` and notifies the
original requester (see `RequestState.js` for the full state diagram).

Every transition — approvals, rejections, unauthorized attempts, group
membership results, provisioning errors — is appended to the `AuditLog`
sheet tab: "who approved this, and why was this account added to that
group" is always answerable.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Security Model

This automates account creation for a real organization, so the design
leans on a few deliberate decisions instead of the "share a secret link"
pattern:

- **Signed, opaque approval tokens.** Approve/Reject links never carry a
  raw row number or an editable action parameter. They carry an
  HMAC-SHA256-signed, expiring token (`Security.js`) — tampering with the
  request ID, action, or stage invalidates the signature.
- **A valid token is not enough.** `Approvals.handleApprovalClick` also
  checks the caller's **authenticated Workspace identity**
  (`Session.getActiveUser().getEmail()`, from the Web App's own session)
  against the expected approver for that stage. The Web App is deployed
  with `executeAs: USER_ACCESSING` / `access: DOMAIN`
  (`src/appsscript.json`) specifically so that identity can be trusted.
- **A state machine, not booleans.** `RequestState.js` makes illegal
  transitions (replaying a stale link, approving twice, approving out of
  order) structurally impossible rather than something every call site has
  to remember to check.
- **Server-side group allowlist.** The form only ever submits short
  identifiers (`urv`, `tothom`, ...); `Groups.resolveGroupEmails` maps them
  against `Config.getAllowedGroups()`. A tampered request can never target
  an arbitrary/unlisted group.
- **No password ever exists to leak.** The account is created with a
  random password nobody sees, `changePasswordAtNextLogin: true`, and the
  personal email/phone from the form set as Workspace account recovery
  info, so the new user activates their own account via Google's own
  "Forgot password" flow. Nothing to email, nothing to intercept.
- **Provisioning is decoupled from the HTTP request.** The final approval
  click only flips a status; a separate time-driven trigger
  (`processProvisioningQueue`) does the actual account creation. This
  keeps the approver-facing request fast and makes retries after a
  transient failure straightforward.
- **Directory-admin privilege is split from the automation's identity —
  and held keylessly.** Nothing that runs as `automatitzacions@asbtec.cat`
  (the account owning this Apps Script project) has any Workspace admin
  role. The power to actually create users/manage groups lives entirely
  on a dedicated GCP service account holding a narrowly scoped custom
  admin role (Users: Create/Read; Groups: Read/Update — no Delete, no
  Super Admin) assigned **directly to it**, exercised through
  `functions/provisioning-directory-api` (a Cloud Function) that
  `src/DirectoryClient.js` calls over an IAM-authenticated request
  (`ScriptApp.getIdentityToken()`). That service account's credentials
  never exist as a static, copyable secret in production — Cloud
  Functions get them from GCP's metadata server on demand — so there is
  no key anywhere that, if leaked, would grant Directory-admin power.
  See `CLAUDE.md`'s "Identity architecture" note and
  `secrets/README.md` for the full reasoning and setup.

See [Security Recommendations & Open Questions](#security-recommendations--open-questions)
for hardening this project should get before going into production.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Built With

- [Google Apps Script](https://developers.google.com/apps-script) (V8 runtime) — the Form/Sheet/approval/email layer
- [clasp](https://github.com/google/clasp) — local development & CI/CD for Apps Script
- [Google Cloud Functions](https://cloud.google.com/functions) (2nd gen) — `provisioning-directory-api`, the only thing that calls the Admin SDK
- [Admin SDK Directory API](https://developers.google.com/admin-sdk/directory) — user/group provisioning, called only from the Cloud Function
- [Google Cloud IAM](https://cloud.google.com/iam) / [Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation) — keyless auth, both for invoking the function and for deploying it from CI
- [Jest](https://jestjs.io/) — unit tests for both the Apps Script code and the Cloud Function, with hand-written fakes/mocks, no real Google API calls
- [ESLint](https://eslint.org/) + [Prettier](https://prettier.io/) — linting & formatting
- [Docker](https://www.docker.com/) / Docker Compose — containerized, reproducible tooling
- [GitHub Actions](https://github.com/features/actions) — CI/CD (two independent pipelines — see [CI/CD](#cicd))

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Getting Started

### Prerequisites

- A Google Workspace super admin, one-time only, to create the mailbox in
  step 0 and assign the custom admin role in step 2. Nobody needs
  standing super-admin access after that — see the identity architecture
  in [Security Model](#security-model) and `CLAUDE.md`.
- Someone with IAM admin rights on the `gworkspace-user-request` GCP
  project (or able to create one), for steps 1-4.
- Node.js 20+ and npm (or just Docker — see [Usage](#usage-makefile)), and
  the `gcloud` CLI for the Cloud Function steps.

### Infrastructure setup (required manual steps)

This is the final, agreed architecture — two identities, doing two
different jobs, so neither one is a single point of failure:
**`automatitzacions@asbtec.cat`** (a Workspace mailbox) owns the Apps Script
side and holds **zero** Workspace admin privilege; a **GCP service
account** holds the actual Directory-admin privilege and is never logged
into by anyone. Full reasoning is in `CLAUDE.md`'s "Identity architecture"
note and `secrets/README.md`.

**0. Create the `automatitzacions@asbtec.cat` Workspace mailbox.**
This is deliberately a generic, shared name, not
`gworkspace-user-request@...` — it's meant to eventually own several
similar internal automations (this one plus, e.g., the QR/certificate/
image-conversion tools), each with its own dedicated GCP service account
for whatever privilege it individually needs. This mailbox itself never
gets one.

- Create the user in Admin Console like any other account.
- **Do not assign it any admin role.** Its only job is to own Apps
  Script projects/triggers and to be grantable `roles/run.invoker` on
  Cloud Functions — nothing here requires Workspace admin privilege.
- Turn on 2-Step Verification and store its credentials like any shared
  organizational secret (restricted-access password manager), not a
  person's personal device.
- Consider hiding it from the company directory (its profile → "Directory"
  visibility) so it doesn't show up as if it were a colleague.
- Keep a lightweight registry (even a single Sheet) of which automations
  run under it, once there's more than one — see the discussion in
  project memory / the design conversation for why this matters once
  several automations share it.

**1-4. The GCP service account and its scoped role** — already set up and
verified for this automation
(`gworkspace-user-request@gworkspace-user-request.iam.gserviceaccount.com`,
custom role: Users Create/Read, Groups Read/Update, assigned **directly**
to the service account via Admin Console's "Assign service account"
button). Full step-by-step (including the exact `403`-debugging gotcha we
hit) is in `secrets/README.md` item 4 — follow that when setting this up
for a new automation.

**5. Deploy the Cloud Function:**

```sh
make functions-deploy RUNTIME_SERVICE_ACCOUNT=gworkspace-user-request@gworkspace-user-request.iam.gserviceaccount.com
```

Note the printed HTTPS URL — it goes into `DIRECTORY_FUNCTION_URL` in step 9.

**6. Grant `automatitzacions@asbtec.cat` permission to invoke it:**

```sh
gcloud functions add-invoker-policy-binding provisioning-directory-api \
  --project=gworkspace-user-request --region=europe-west1 --gen2 \
  --member="user:automatitzacions@asbtec.cat"
```

**7. Create the Apps Script project, Google Form, and Google Sheet — all
signed in as `automatitzacions@asbtec.cat`.**

- Apps Script: `clasp login` in a browser session logged into
  `automatitzacions@asbtec.cat`, then
  `clasp create --type standalone --title "gworkspace-user-request"` (or
  create one at [script.google.com](https://script.google.com) while
  signed in as that account, and copy its Script ID into `.clasp.json`,
  copied from `.clasp.json.example`). Doing this as the mailbox, not a
  personal login, is what makes the project outlive any one person.
- Form: fields must match `FORM_FIELD_TITLES`/`GROUP_LABEL_TO_ID` in
  `src/Triggers.js` exactly (or edit that file to match your wording).
  Enable **Settings → Responses → Collect email addresses** so
  `requesterEmail` is captured, and restrict the form to your
  organization if it shouldn't be public.
- Sheet: a blank spreadsheet is enough — `Sheet.js` creates the
  `Requests`/`AuditLog` tabs and headers on first use. Copy its ID for
  step 10.

**8. Wire up the identity-token trust between Apps Script and the Cloud
Function.** `ScriptApp.getIdentityToken()` (what `DirectoryClient.js`
uses to authenticate) issues a token whose _audience_ is the Apps Script
project's own OAuth client ID — Cloud Run/Cloud Functions won't accept
that token until you explicitly tell it to trust that audience. This can
only be done after step 7, since it needs that project's client ID:

- In the Apps Script editor (still as `automatitzacions@asbtec.cat`), run
  this once and check the execution log:
  ```js
  function logClientId() {
    const idToken = ScriptApp.getIdentityToken();
    const payload = JSON.parse(
      Utilities.newBlob(Utilities.base64Decode(idToken.split('.')[1])).getDataAsString()
    );
    Logger.log('Client ID: ' + payload.aud);
  }
  ```
  (You'll be prompted to authorize scopes the first time — accept, then
  run it again to see the log.)
- Then, with that client ID:
  ```sh
  gcloud run services update provisioning-directory-api \
    --project=gworkspace-user-request --region=europe-west1 \
    --add-custom-audiences=<CLIENT_ID_FROM_ABOVE>
  ```
- Confirm `src/appsscript.json`'s `oauthScopes` includes `"openid"` (it
  does by default in this repo) — without it, `getIdentityToken()` can't
  produce a valid token in the first place.

**9. Create a final-approvers Google Group** (e.g.
`workspace-provisioning-approvers@asbtec.cat`) instead of hard-coding a
person — see [Config.js](src/Config.js) `FINAL_APPROVERS_GROUP`. This is
what survives staff turnover on the _approving_ side, the same way
`automatitzacions@asbtec.cat` does on the _ownership_ side. Also review/edit
the group allowlist in `Config.js` (`ALLOWED_GROUPS`) to match your real
groups.

**10. Fill in `secrets/script-properties.json`** (copy from
`secrets/script-properties.example.json`): domain, the Sheet ID from
step 7, the approvers group from step 9, a freshly generated signing
secret (`openssl rand -hex 32`), and `DIRECTORY_FUNCTION_URL` from step 5.

**11. Deploy and wire up triggers, still as `automatitzacions@asbtec.cat`:**
`make deploy`, then set `WEBAPP_URL` in `secrets/script-properties.json`
to the printed `/exec` URL, `make push-secrets`, and finally
`make install-triggers FORM_ID=<your form's ID>`. Running
`installTriggers` while logged in as this mailbox is what makes the
triggers themselves run under that identity — see [CLAUDE.md](CLAUDE.md)
for why that specifically matters.

**12. CI/CD** — see [CI/CD](#cicd): `CLASPRC_JSON` is
`automatitzacions@asbtec.cat`'s own `clasp login` output; the Cloud Function's
deploy pipeline uses Workload Identity Federation instead (no key at
all) — one-time setup commands are in `secrets/README.md` item 5.

### Installation

```sh
git clone <this-repo-url>
cd gworkspace-user-request
cp .clasp.json.example .clasp.json          # then edit scriptId
cp secrets/script-properties.example.json secrets/script-properties.json  # then edit values
make install
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Usage (Makefile)

Everything is a `make` target — see `make help` for the full list — with a
Docker-based equivalent (`make docker-*`) for every one that needs Node,
so nobody has to install Node/clasp locally just to contribute:

| Task                                | Local                               | Containerized                     |
| ----------------------------------- | ----------------------------------- | --------------------------------- |
| Install dependencies                | `make install`                      | _(handled automatically)_         |
| Lint                                | `make lint`                         | `make docker-lint`                |
| Format                              | `make format`                       | -                                 |
| Test                                | `make test`                         | `make docker-test`                |
| Lint + format-check + test          | `make ci`                           | `make docker-ci`                  |
| Push code to Apps Script            | `make push`                         | `make docker-deploy`* covers this |
| Push + create a deployment          | `make deploy`                       | `make docker-deploy`              |
| Load secrets into Script Properties | `make push-secrets`                 | `make docker-push-secrets`        |
| Install Apps Script triggers        | `make install-triggers FORM_ID=...` | -                                 |
| Interactive shell with `clasp`      | -                                   | `make docker-shell`               |

\* Docker packages the Node/clasp **tooling** used to lint/test/push this
project — Apps Script code itself always runs on Google's infrastructure,
never inside a container. There is intentionally no "run the app in
Docker" target because that isn't how Apps Script deployment works.

`make docker-shell` drops you into a `bash` shell in the same tooling
image, with `secrets/` mounted and `HOME` pointed at it (like the other
`docker-*` targets) — useful for poking at `clasp` directly
(`clasp run <function>`, `clasp logs`, `clasp open`, `clasp versions`,
etc.) instead of going through a fixed Makefile target. If you haven't
run `make login` on the host yet, `clasp login` can't open a browser from
inside the container — use `npx clasp login --no-localhost` and follow
the printed URL instead.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Testing, Linting, and Formatting

- **Tests**: every `src/*.js` module is unit tested (`test/*.test.js`)
  against hand-written fakes of the Apps Script global services
  (`test/mocks/gasGlobals.js`) — no real Google account or network access
  needed to run the suite. `make test-coverage` for a coverage report.
- **Linting**: ESLint (`eslint:recommended` + Prettier compatibility).
- **Formatting**: Prettier, enforced (not just suggested) via
  `format:check` in CI.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## CI/CD

Two independent pipelines, matching the two independent identities:

**`.github/workflows/ci-cd.yml`** (Apps Script) runs on every push/PR:

1. **`ci` job** (always): install, lint, format-check, test with coverage.
2. **`deploy` job** (push to `master` only, after `ci` passes): writes
   `.clasp.json`/`.clasprc.json` from the `CLASP_JSON`/`CLASPRC_JSON`
   GitHub repo secrets, then `clasp push --force && clasp deploy`.

`CLASPRC_JSON` should be `automatitzacions@asbtec.cat`'s own `clasp login`
output (see [Infrastructure setup, step 7](#infrastructure-setup-required-manual-steps))
— never a personal account's token. That mailbox holds zero Workspace
admin privilege, so a leaked CI credential here only grants "may deploy
this Apps Script project," not Directory access. See
[secrets/README.md](secrets/README.md) item 3 for how to extract and
store it.

**`.github/workflows/deploy-directory-function.yml`** (Cloud Function)
runs only on changes under `functions/provisioning-directory-api/`:
lint + test, then — on push to `master` — deploys via **Workload
Identity Federation** using a separate, deploy-only GCP service account
(not the runtime one holding Directory privilege). No key of any kind
touches CI for this pipeline. One-time GCP setup and the four required
repo secrets are in [secrets/README.md](secrets/README.md) item 5.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Extending the Project

The codebase is split so a given change touches as few files as possible:

| Change you want to make                    | File(s) to touch                                                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add/rename a form question                 | `src/Triggers.js` (+ `src/Sheet.js` if it's a new stored field)                                                                                                                 |
| Add/remove an assignable group             | `src/Config.js` (`ALLOWED_GROUPS`)                                                                                                                                              |
| Change the email-address naming convention | `src/EmailAddress.js`                                                                                                                                                           |
| Change email copy/branding                 | `src/Notifications.js`                                                                                                                                                          |
| Add an approval stage                      | `src/RequestState.js` (transitions), `src/Approvals.js`                                                                                                                         |
| Change what "final approver" means         | `Config.getFinalApproversGroup()` / the Google Group's membership                                                                                                               |
| Add/change a Directory operation           | `functions/provisioning-directory-api/lib/directory.js` + `index.js`'s `HANDLERS`, then `src/DirectoryClient.js` — never call `AdminDirectory`/`UrlFetchApp` from anywhere else |

See [CLAUDE.md](CLAUDE.md) for the module-boundary rules an AI coding
agent (or a new contributor) should follow when editing this repo.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Security Recommendations & Open Questions

Implemented in this bootstrap, worth your explicit sign-off before
production use:

- ✅ Signed/expiring approval tokens, authenticated-caller check, state
  machine, server-side group allowlist, no-password account creation,
  async provisioning, full audit log (all described above).

Not implemented here — flagged for a deliberate decision, since this
automates a sensitive, security-relevant process:

- **PII in a Google Sheet.** Personal email, phone number, and notes are
  stored in the `Requests` sheet. Restrict sharing on that spreadsheet to
  the minimum necessary people, and decide a retention/deletion policy
  (GDPR-style "right to erasure" if applicable to your jurisdiction/staff).
- **Form abuse/spam.** If the Form is reachable by anyone (not restricted
  to your Workspace domain), consider Google's built-in
  "Restrict to users in \<domain\>" setting and/or a lightweight rate
  limit in `Approvals.submitRequest` (e.g. reject if the same personal
  email submitted more than once in 24h).
- **Approver account compromise.** A phished first-approver or a
  compromised final-approvers-group member can still approve a bogus
  request — this design can authenticate _who_ clicked, not whether their
  account is currently compromised. Consider requiring the final approver
  group to enforce 2-Step Verification org-wide.
- **Token secret rotation.** `APPROVAL_SIGNING_SECRET` has no rotation
  mechanism; rotating it invalidates all outstanding links. Fine for a
  low-volume internal tool, worth revisiting if approval turnaround times
  grow long.
- **Sheets as a datastore.** Appropriate for the expected volume of a
  self-service internal tool; if request volume grows significantly,
  consider migrating `Sheet.js`'s storage to Firestore behind the same
  interface (`appendRequest`/`findRequestById`/`updateRequest`/
  `listRequestsByStatus`/`appendAuditLog`) without touching any other
  module.
- **Photo provisioning trusts the Drive link's content.** Any Drive file
  the service account can read will be set as the profile photo — this is
  a low-severity trust boundary since only members of your domain can
  generate an approved request in the first place, but consider
  restricting `Provisioning.trySetProfilePhoto_` to specific MIME
  types/sizes if this ever becomes externally reachable.
- **`asbtec.cat` and the group list in `Config.js` are the real,
  intended values for this deployment**, not placeholders to swap out —
  double-check this if you're forking this repo for a different
  organization, since it'll otherwise look like a leftover example.
- **`automatitzacions@asbtec.cat` is shared infrastructure by design** — it's
  meant to eventually own other similarly low-privilege internal
  automations, not just this one. Whoever adds a new automation to it
  should update a registry of what runs under it (even a single Sheet:
  automation name, Apps Script project ID, its dedicated service account
  if any, who's responsible) — cheap to maintain, expensive to
  reconstruct later once several things depend on one mailbox.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## License

Distributed under the GNU General Public License v3.0. See [LICENSE](LICENSE).

<p align="right">(<a href="#readme-top">back to top</a>)</p>
