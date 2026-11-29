# Development shortcuts. Run `make help` to list them; each target wraps an npm script from package.json.

NODE_MIN := 20

.DEFAULT_GOAL := help
.PHONY: help check-node install clean-install build build-plugin typecheck test watch-test test-file \
        test-plugin-install test-clean-install quality replay release

help: ## List the targets
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-20s %s\n", $$1, $$2}'

check-node: ## Check that Node is at least the engines minimum
	@node -e 'process.exit(+process.versions.node.split(".")[0] >= $(NODE_MIN) ? 0 : 1)' || { echo "Canon needs Node >= $(NODE_MIN) (package.json engines) but found $$(node -v)."; exit 1; }

install: check-node ## Install dependencies (npm ci)
	npm ci

clean-install: check-node ## Remove node_modules and dist, then install again
	rm -rf node_modules dist
	npm ci

build: check-node ## Build dist/ (JS + .d.ts for the exports and the `canon` bin)
	npm run build

build-plugin: check-node ## Regenerate the generated parts of plugin/ after a change to src/ or template/
	npm run build:plugin

typecheck: check-node ## Typecheck
	npm run typecheck

test: check-node ## Unit, property, differential and end-to-end tests (Vitest)
	npm test

watch-test: check-node ## Tests in watch mode
	npx vitest

test-file: check-node ## One test file or name filter: make test-file F=tests/check.test.ts
	@test -n "$(F)" || { echo "Usage: make test-file F=<path or filter>"; exit 1; }
	npx vitest run $(F)

test-plugin-install: check-node ## Real `claude plugin install` test (needs the claude binary)
	npm run test:plugin-install

test-clean-install: check-node ## Clean-install end-to-end test against a pushed tag: make test-clean-install REF=v0.5.0
	npm run test:clean-install -- $(if $(REF),--ref $(REF))

# Local gate before a PR: what a release runs first.
quality: typecheck test build ## Local gate: typecheck + test + build

replay: check-node ## Replay the pricing-reversal example
	npm run replay

release: check-node ## Release from a clean main: make release V=0.5.1 (test, build, version commit, release)
	@test -n "$(V)" || { echo "Usage: make release V=<version>"; exit 1; }
	npm run release -- $(V)
