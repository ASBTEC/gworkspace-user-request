# secrets/

Everything in this folder (except this file and `.gitkeep`) is **git-ignored**
on purpose. Never commit real credentials.

> **Identity architecture (final).** Two identities, two different jobs:
> `automatitzacions@asbtec.cat` (items 2-3) is a Workspace mailbox that owns
> the Apps Script project/triggers/CI credentials and holds **zero**
> Workspace admin privilege. The GCP service account (items 4-5) holds a
> Workspace admin role assigned **directly to it** (no impersonation,
> no Workspace user) and is exercised only through a Cloud Function
> (`functions/provisioning-directory-api`) that Apps Script calls over
> HTTP — see `CLAUDE.md`'s "Non-obvious infra facts" for the full
> reasoning. **Code status:** done and tested (`make test`,
> `make functions-test`). **Deployment status:** the function has not
> been deployed yet, and `automatitzacions@asbtec.cat` doesn't exist yet
> either — see README → Infrastructure setup for the ordered checklist.

This project has secret stores for a few different systems:

## 1. `secrets/script-properties.json` (Apps Script runtime config)

Copy `script-properties.example.json` to `script-properties.json` and fill
in real values. This is the file `make push-secrets` reads to populate the
Apps Script project's **Script Properties** (Google's own encrypted,
per-project key/value store — this is where the app reads its config from
at runtime, never from a `.env` file, since Apps Script has no such thing).

| Key                        | Meaning                                                                 |
| --------------------------- | ------------------------------------------------------------------------ |
| `WORKSPACE_DOMAIN`          | Your Workspace domain, e.g. `asbtec.cat`                                |
| `SPREADSHEET_ID`             | ID of the Google Sheet used as the datastore (see README setup steps)  |
| `APPROVAL_SIGNING_SECRET`   | Long random string (`openssl rand -hex 32`) used to HMAC-sign approval links |
| `FINAL_APPROVERS_GROUP`     | Google Group email whose members can give final/IT approval             |
| `WEBAPP_URL`                 | The deployed Web App's `/exec` URL (fill in after first `clasp deploy`) |

## 2. `secrets/.clasprc.json` (clasp/Google OAuth login)

Created automatically by `clasp login` (`make login`). **Run this while
signed into a browser session for `automatitzacions@asbtec.cat`** (see README
→ Infrastructure setup, step 0) — never your own personal account. Every
other identity-bearing step (creating the Apps Script project, installing
triggers, CI/CD deploys) inherits from whichever account produced this
file, so getting this one login right is what makes the whole system
independent of any specific employee. This mailbox is shared
infrastructure — expect other automations to eventually log in as it too
(each still using its own dedicated GCP service account for privilege,
same as this one).

Never generate or edit this file by hand. The `docker-*` compose services
that need it (`push`, `deploy`, `push-secrets`, `shell`) set `HOME=/app/secrets`
so `clasp` finds it here (`$HOME/.clasprc.json`) instead of your own home
directory.

## 3. GitHub Actions secrets (NOT stored in this folder)

CI/CD auto-deploys on every push to `master` (see
`.github/workflows/ci-cd.yml`). It needs its own credentials, configured
under the repo's **Settings > Secrets and variables > Actions**, never in
this folder or in Git:

| Secret name    | Meaning                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| `CLASPRC_JSON`  | The **same** `secrets/.clasprc.json` content from item 2 above — the service account's clasp login, not a separate CI-only identity |
| `CLASP_JSON`    | Contents of `.clasp.json` (the real `scriptId`, i.e. what `.clasp.json.example` is a template for)   |

There's no second account to provision for CI: since the Apps Script
project and its triggers are already owned by `automatitzacions@asbtec.cat`
(README step 0/7/10), CI just needs that same account's credentials to
act on its behalf. Rotate by re-running `clasp login` as that account and
updating the `CLASPRC_JSON` secret — nothing else changes.

## 4. `secrets/service-account-key.json` (GCP service account — temporary)

A downloaded JSON key for the GCP service account
`gworkspace-user-request@gworkspace-user-request.iam.gserviceaccount.com`
(GCP Console → IAM & Admin → Service Accounts → the account → Keys → Add
key → JSON). Used only by `scripts/verify-service-account.js`
(`make verify-service-account [DOMAIN=asbtec.cat]`) to confirm the
Workspace admin role assigned directly to this service account actually
works, before any application code depends on it.

This role assignment is done in `admin.google.com` → **Account → Admin
roles** → a custom role (Users: Create/Read/Update, Groups: Read/Update)
→ its **"Assign service account"** button specifically — **not** the
generic "Members" list on that page, which looks similar but does not
actually grant the role (this cost real debugging time — the role showed
the account as a "member" while API calls still failed with
`403 Not Authorized`). Assign by the service account's **email**, not its
numeric Unique ID.

This key is a long-lived secret and is explicitly a stopgap: once this
identity is wired into a real deployment (the planned Cloud Function),
it should authenticate via **Workload Identity Federation** instead — no
key file, nothing to rotate, nothing to leak. Don't copy this key into
CI secrets or reuse it beyond local verification.

## 5. GitHub Actions secrets for the Cloud Function deploy (WIF, no key)

`.github/workflows/deploy-directory-function.yml` deploys
`functions/provisioning-directory-api` on push to `master`, authenticating
via **Workload Identity Federation** — GitHub's own OIDC token is
exchanged for short-lived GCP credentials, so there is no service-account
key anywhere in CI. This needs a one-time GCP setup (run once, by whoever
has IAM admin rights on the `gworkspace-user-request` project) and four
repo secrets.

**One-time setup** (run locally with `gcloud`, once):

```sh
PROJECT_ID="gworkspace-user-request"
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
POOL_ID="github-actions-pool"
PROVIDER_ID="github-actions-provider"
REPO="asbtec/gworkspace-user-request"   # exact GitHub owner/repo

# 1. A pool + OIDC provider that only trusts tokens from THIS repo
gcloud iam workload-identity-pools create "$POOL_ID" \
  --project="$PROJECT_ID" --location="global" --display-name="GitHub Actions"

gcloud iam workload-identity-pools providers create-oidc "$PROVIDER_ID" \
  --project="$PROJECT_ID" --location="global" --workload-identity-pool="$POOL_ID" \
  --display-name="GitHub Actions" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository=='$REPO'" \
  --issuer-uri="https://token.actions.githubusercontent.com"

# 2. A SEPARATE, deploy-only service account - deliberately NOT the same
#    account that holds the Workspace admin role, so CI never has that
#    privilege even indirectly.
gcloud iam service-accounts create gworkspace-ci-deployer \
  --project="$PROJECT_ID" --display-name="CI deployer for provisioning-directory-api"
DEPLOYER_SA="gworkspace-ci-deployer@$PROJECT_ID.iam.gserviceaccount.com"
RUNTIME_SA="gworkspace-user-request@$PROJECT_ID.iam.gserviceaccount.com"

# 3. Let GitHub Actions (from this repo only) impersonate the deployer
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER_SA" \
  --project="$PROJECT_ID" --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL_ID/attribute.repository/$REPO"

# 4. Give the deployer just enough to deploy, and to hand the runtime
#    identity to the function at deploy time (not to act as it otherwise)
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:$DEPLOYER_SA" --role="roles/cloudfunctions.developer"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:$DEPLOYER_SA" --role="roles/run.admin"
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" \
  --project="$PROJECT_ID" \
  --member="serviceAccount:$DEPLOYER_SA" --role="roles/iam.serviceAccountUser"
```

Then, in the repo's **Settings → Secrets and variables → Actions**:

| Secret name                       | Value                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| `GCP_WORKLOAD_IDENTITY_PROVIDER`  | `projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL_ID/providers/$PROVIDER_ID` |
| `GCP_DEPLOYER_SERVICE_ACCOUNT`    | `$DEPLOYER_SA`                                                                                    |
| `GCP_RUNTIME_SERVICE_ACCOUNT`     | `$RUNTIME_SA` (the one holding the Workspace admin role)                                          |
| `GCP_PROJECT_ID`                  | `gworkspace-user-request`                                                                         |
| `GCP_FUNCTION_REGION` (optional)  | Defaults to `europe-west1` if unset                                                              |

**Separately (not part of this workflow):** `automatitzacions@asbtec.cat` —
the mailbox owning the Apps Script project — needs `roles/run.invoker` on
the deployed function so it's actually allowed to call it:

```sh
gcloud functions add-invoker-policy-binding provisioning-directory-api \
  --project="$PROJECT_ID" --region=europe-west1 --gen2 \
  --member="user:automatitzacions@asbtec.cat"
```
