.PHONY: help install lint lint-fix format format-check test test-watch test-coverage ci \
        login push deploy push-secrets install-triggers verify-service-account clasp-config \
        docker-build docker-ci docker-test docker-lint docker-deploy docker-push-secrets docker-shell \
        docker-verify-service-account functions-install functions-lint functions-test functions-ci \
        functions-deploy clean

help:
	@echo "Local (Node) targets:"
	@echo "  make install          Install npm dependencies"
	@echo "  make lint             Lint src/ and test/ with ESLint"
	@echo "  make lint-fix         Lint and auto-fix"
	@echo "  make format           Auto-format everything with Prettier"
	@echo "  make format-check     Check formatting without writing"
	@echo "  make test             Run the Jest test suite"
	@echo "  make test-watch       Run Jest in watch mode"
	@echo "  make test-coverage    Run Jest with a coverage report"
	@echo "  make ci               lint + format-check + test (what CI runs)"
	@echo ""
	@echo "Apps Script deployment (requires clasp + Google login):"
	@echo "  make login            Authenticate clasp with your Google account"
	@echo "  make push             Push src/ to the Apps Script project (enough for trigger-driven code)"
	@echo "  make deploy           Push + update the Web App deployment (needed only when WebApp.js changes)"
	@echo "  make push-secrets     Load secrets/script-properties.json into Script Properties"
	@echo "  make install-triggers FORM_ID=<id>   Install the onFormSubmit + queue triggers"
	@echo ""
	@echo "GCP service-account diagnostics (requires secrets/service-account-key.json):"
	@echo "  make verify-service-account [DOMAIN=asbtec.cat]   Confirm the service account can read the Directory"
	@echo ""
	@echo "provisioning-directory-api Cloud Function (functions/provisioning-directory-api):"
	@echo "  make functions-install    Install its dependencies (separate package.json)"
	@echo "  make functions-lint       Lint it"
	@echo "  make functions-test       Run its Jest suite (mocked - no GCP calls)"
	@echo "  make functions-ci         functions-lint + functions-test"
	@echo "  make functions-deploy RUNTIME_SERVICE_ACCOUNT=<sa-email> [REGION=europe-west1]"
	@echo "                            gcloud functions deploy, --no-allow-unauthenticated"
	@echo ""
	@echo "Same targets, containerized (no local Node/clasp install needed):"
	@echo "  make docker-build     Build the tooling image"
	@echo "  make docker-ci        lint + format-check + test, inside Docker"
	@echo "  make docker-test      Run tests inside Docker"
	@echo "  make docker-lint      Run lint inside Docker"
	@echo "  make docker-deploy    clasp push && clasp deploy, inside Docker"
	@echo "  make docker-push-secrets   push-secrets, inside Docker"
	@echo "  make docker-shell     Interactive shell in the tooling image (poke at clasp directly)"
	@echo "  make docker-verify-service-account [DOMAIN=asbtec.cat]   verify-service-account, inside Docker"
	@echo ""
	@echo "  make clean            Remove node_modules/ and coverage/"

node_modules: package.json
	npm install
	@touch node_modules

install: node_modules

clasp-config:
	@test -f .clasp.json || (echo "Missing .clasp.json - copy .clasp.json.example, fill in your scriptId, and re-run." && exit 1)

lint: install
	npm run lint

lint-fix: install
	npm run lint:fix

format: install
	npm run format

format-check: install
	npm run format:check

test: install
	npm test

test-watch: install
	npm run test:watch

test-coverage: install
	npm run test:coverage

ci: lint format-check test

login: install
	npm run login

push: install clasp-config
	npm run push

deploy: install clasp-config
	npx clasp push
	@deployment_id=$$(node -e "try{process.stdout.write(require('./.clasp.json').deploymentId||'')}catch(e){}"); \
	if [ -n "$$deployment_id" ]; then \
		echo "Updating existing deployment $$deployment_id (same Web App URL)..."; \
		npx clasp deploy -i "$$deployment_id"; \
	else \
		npx clasp deploy; \
		echo ""; \
		echo "No deploymentId saved in .clasp.json yet, so a NEW deployment (a NEW /exec URL) was just created."; \
		echo "Copy the deployment ID printed above (the AKfycb... string) into .clasp.json's \"deploymentId\""; \
		echo "field now, so the next 'make deploy' updates THIS SAME URL instead of minting another one."; \
	fi

push-secrets: install clasp-config
	npm run push-secrets

install-triggers: install clasp-config
	@test -n "$(FORM_ID)" || (echo "Usage: make install-triggers FORM_ID=<your-google-form-id>" && exit 1)
	npx clasp run installTriggers --params '["$(FORM_ID)"]'

verify-service-account: install
	node scripts/verify-service-account.js $(DOMAIN)

# --- Containerized equivalents -------------------------------------------
# Docker packages the Node/clasp TOOLING only. Apps Script itself always
# runs on Google's infrastructure, never inside this container - "deploy"
# here means "run clasp push/deploy from inside a reproducible container".

DOCKER_COMPOSE = docker compose

docker-build:
	$(DOCKER_COMPOSE) build

docker-ci: docker-build
	$(DOCKER_COMPOSE) run --rm ci

docker-test: docker-build
	$(DOCKER_COMPOSE) run --rm test

docker-lint: docker-build
	$(DOCKER_COMPOSE) run --rm lint

docker-deploy: docker-build
	$(DOCKER_COMPOSE) run --rm deploy

docker-push-secrets: docker-build
	$(DOCKER_COMPOSE) run --rm push-secrets

docker-shell: docker-build
	$(DOCKER_COMPOSE) run --rm shell

docker-verify-service-account: docker-build
	$(DOCKER_COMPOSE) run --rm verify-service-account $(DOMAIN)

# --- provisioning-directory-api Cloud Function ---------------------------
# A separate subproject (own package.json/deps/tests) - see
# functions/provisioning-directory-api and secrets/README.md.

FUNCTIONS_DIR = functions/provisioning-directory-api
REGION ?= europe-west1

functions-install:
	cd $(FUNCTIONS_DIR) && npm install

functions-lint: functions-install
	cd $(FUNCTIONS_DIR) && npm run lint

functions-test: functions-install
	cd $(FUNCTIONS_DIR) && npm test

functions-ci: functions-lint functions-test

functions-deploy: functions-install
	@test -n "$(RUNTIME_SERVICE_ACCOUNT)" || (echo "Usage: make functions-deploy RUNTIME_SERVICE_ACCOUNT=gworkspace-user-request@gworkspace-user-request.iam.gserviceaccount.com" && exit 1)
	cd $(FUNCTIONS_DIR) && gcloud functions deploy provisioning-directory-api \
		--gen2 \
		--runtime=nodejs20 \
		--region=$(REGION) \
		--trigger-http \
		--no-allow-unauthenticated \
		--entry-point=provisioningDirectoryApi \
		--service-account=$(RUNTIME_SERVICE_ACCOUNT)

clean:
	rm -rf node_modules coverage
