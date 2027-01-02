# Releasing Epiora

This is the release checklist. Follow it top to bottom; every box must be
ticked before you publish. The helpers under `scripts/release/` automate
everything that can be automated — they are **read-only by default**
towards GitHub and Netlify: they never create a tag or release, never push,
never upload assets and never change settings. The one exception is the
checkpoint's explicit `--dispatch` flag, which starts the missing workflow
runs it names. They print the publishing commands; only you (the owner) run
the ones that publish anything.

Rules that apply throughout:

- **Only the owner** creates tags, publishes releases, deploys to
  production, merges PRs, changes rulesets/secrets or edits baselines
  (fixtures, thresholds, golden receipts).
- **The engine version is not the release version.** The release is the
  app version (`app/package.json` etc.). The root `Cargo.toml` workspace
  version (currently 1.0.0) is stamped into receipts via
  `env!("CARGO_PKG_VERSION")` and is covered by golden-receipt tests —
  do NOT bump it for a release; that is an owner-only baseline change.
- The `main` ruleset has no required status checks, so **CI green is
  verified by the checkpoint script**, not by GitHub.
- Everything the scripts write lands in `target/release/v<version>/`
  (gitignored). Never commit it.

---

## Phase 0 — one-time setup

Do this once, before the first release.

- [ ] **Tag ruleset bypass.** Settings → Rules → Rulesets → `release
  tags` → *Bypass list* must include an actor that covers you (e.g.
  Repository admin / Maintain). The ruleset restricts creation, update
  and deletion of `refs/tags/v*`; without a bypass the tag push that a
  published release performs is refused.
- [ ] **Netlify secrets exist.** Settings → Secrets and variables →
  Actions must contain `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID`.
- [ ] **npm publishing is ready.** The owner controls the `@epiora` npm
  scope, and Settings → Secrets and variables → Actions must contain
  `NPM_TOKEN`: an npm access token with publish permission for
  `@epiora/tools`, `@epiora/mcp` and `@epiora/cli`. Never commit the
  token or print it in a log.
- [ ] **Netlify token is valid.** The token must not be expired — a dead
  token fails the deploy step *after* the release is already public.
  Mint a fresh token before release day if in doubt.
- [ ] **Netlify site settings** (site `epiora-dev`): *Build & deploy →
  Build settings* — builds are stopped/not linked to a repo (GitHub
  Actions deploys the finished `app/dist`); *Domain management → HTTPS*
  — HTTPS enforced.
- [ ] **Know who does what.** Owner: merges, tags, publishes, deploys,
  bypasses. Conductor: everything else, including writing the
  post-release `docs/decisions.md` entry via a PR.

## Phase 1 — automated pre-flight

- [ ] `git checkout main && git pull --ff-only`
- [ ] Run `./scripts/release/checkpoint.sh --dispatch 1.2.1` and read
  `target/release/v1.2.1/checkpoint.md`. It starts only the missing or
  stale workflow runs it names. Once those runs finish, run
  `./scripts/release/checkpoint.sh 1.2.1` again. **0 FAIL is required to
  continue.** Every row means:

  | row | what it means | fix |
  |---|---|---|
  | `app version` | one of `app/package.json`, `app/package-lock.json` (top **and** `packages[""]`), `app/src-tauri/tauri.conf.json`, `app/src-tauri/Cargo.toml` `[workspace.package]` ≠ the version | fix the field in a PR; do not touch the root `Cargo.toml` (engine version, see above) |
  | `on main` / `clean tree` / `up to date` | wrong branch, dirty tree or behind origin | checkout/pull/commit |
  | `tag free` / `release free` / `draft` | `v1.2.1` already exists as tag or release | pick a higher version (e.g. `1.2.2`) or — owner decision — delete the draft |
  | `tag ruleset` / `tag bypass` | release tags are unprotected, or you may not be able to create the protected tag | fix the ruleset/bypass in Phase 0 (owner) |
  | `release title` | the `Title`/`Release title` rows in this file are missing, disagree, or are not for `v1.2.1` | fix this file in a PR |
  | `owner gates merged` / `open PRs` | an `[OWNER GATE]`/`[OWNER REVIEW]` PR is still open, or non-gated PRs are still open | merge the gated PRs (owner); decide whether the others may ship later |
  | `validation report` | `docs/validation/v1.2.md` is missing | merge the closing task that committed it |
  | `closing record` (R1) | neither accepted v1.2 closing heading is in `docs/decisions.md` | merge the closing PR; do not edit history to force a pass |
  | `app`/`desktop`/`import`/`engine`/`spikes`/`fixtures`/`r-export CI` (R2) | the named push-on-main workflow's latest green main run is stale — its path-filtered files changed since — or is red | wait for the run on HEAD; if it ran and is red, the release is blocked |
  | `legacy CI` / `legacy-golden CI` (R3) | no completed run on any branch covers the unchanged path-filtered tree, or the covering run is red | use the printed `gh workflow run … --ref main` command (or `--dispatch`); if red, fix the failing job/step |
  | `ei7`/`openepi`/`fuzz-nightly CI` (R3 advisory) | the newest scheduled/reference run is red or stale | investigate the named failed job/step; these are WARN rows, but the owner should consciously accept them |
  | `perf gate` | the perf job failed | see the rerun policy below |
  | `perf coverage` (R5) | the validation report gates a scenario missing from the perf job summary table | regenerate or fix the perf/report artifact; never type over the mismatch |
  | `desktop bundles` / `desktop smoke` | a desktop artifact is missing/expired or the Linux smoke failed | fix CI; artifacts expire after 90 days |
  | `validation artifact` (R4) | `docs/validation/v1.2.md` is not byte-identical to the `validation-report-v1.2` artifact of the run named inside it | replace it only with the unchanged artifact or regenerate the report in CI |
  | `validation sha256` (R4) | the report file's sha256 is not recorded in `docs/decisions.md` | update the closing record in a PR after verifying the artifact |
  | `validation gates` (R4) | a data row of the report's `## Gates` table is not `PASS` | the release is blocked until the underlying gate is green |
  | `validation gaps` / `validation commit` / `validation drift` (R4) | informational context: unmeasured values, whether the report commit is an ancestor, and non-doc changes since it | read them; a non-ancestor report commit is a WARN to resolve before release |
  | `release preview` (R6) | no green `app.yml` dispatch run at the release commit, it is still running, or the preview failed `verify-deploy.py` | use the printed dispatch command and re-run; a failed preview deploy blocks the release |
  | `secret NETLIFY_*` / `Netlify secrets` | a secret is missing, or the token cannot list secrets | add/check it (owner); a 403 leaves this MANUAL |
  | `Netlify token evidence` (R7) | the newest deploy step that ran succeeded (INFO), failed (FAIL), or no deploy-step evidence exists (MANUAL) | fix the token/deploy if red; otherwise confirm the token in Phase 0 |
  | `open issues` (R8) | open GitHub issues the owner should consciously accept for this release | close, defer, or accept them |
  | `Dependabot alerts` (R8) | open Dependabot alerts by severity, or the API is not readable | fix or consciously accept alerts; 403/404 is INFO because the token cannot read them |
  | `README status` (R9) | the README `Status:` line does not name v1.2 | fix it in a PR |
  | `release notes` (R10) | `docs/release-notes/v1.2.md` is missing, lacks the tag, or lacks `## Known limitations` | fix the per-version notes file in a PR |
  | `To start the missing runs` section (R11) | the checkpoint found no covering run for one or more workflows | run the listed commands yourself, or use `--dispatch`; then re-run the checkpoint when they finish |
  | `browser — core` / `browser — legacy and programs` / `desktop` / `SQL Server (desktop)` (R12) | manual checks only you can perform | do the named Phase 2 section |
  | `desktop-check.sh` (R13) | owner-run post-install verification of download hashes and encrypted-at-rest store | run it on Linux/macOS after installing and importing; all PASS is expected |

- [ ] **Red perf policy (Task 17 owner decision).** A single red `perf`
  job on a main push is rerun twice (job rerun or
  `gh workflow run app.yml --ref main`); it counts as a real failure —
  and blocks the release — only if a rerun fails again. Runner variance
  alone (`import_1m` swung ~70 s vs ~100 s on identical code) is not a
  blocker.

The script also wrote `release-notes.md` (draft release body) and
`ci.env` (the verified run ids `collect-assets.sh` reads).

## Phase 2 — manual checks on the exact release content

### browser — core (Chromium, Firefox, then Safari)

Safari matters most: CI's "webkit" project actually runs Chromium (issue
#92), so Safari is only ever tested here.

- [ ] First load renders; install as PWA works.
- [ ] Reload while offline (DevTools → Network → Offline) — the app still loads.
- [ ] Create a project; import `fixtures/import/utf8_comma/input.csv` (preview → confirm).
- [ ] Run **FREQ**, then **TABLES** (AGE × NAME). The receipt shows the project and engine version `1.0.0`.
- [ ] Reload — the output log survives. A second tab shows the lock message.
- [ ] Themes incl. high contrast; run one procedure keyboard-only.

### browser — legacy and programs (Chromium, then Safari)

- [ ] **Legacy import, Epi Info 7:** Legacy import → pick
  `fixtures/legacy/samples/ei7/EColi/EColi.prj` and `EColi.mdb`. The
  preview lists the views; FoodHistory has **359** records; value labels
  show. Confirm → the dataset opens with labels.
- [ ] **Legacy import, larger project:**
  `fixtures/legacy/samples/ei7/CommunityHealthAssessment/` —
  PreInterventionSurvey has **800** records.
- [ ] **Legacy import, Epi Info 3.5.x:**
  `fixtures/legacy/samples/ei3/Asthma Survey 2005 Sample.mdb` imports and
  previews without errors.
- [ ] **Re-import** the EColi project into the same Epiora project → the
  diff reports no changes. Import a different file into it → the diff
  shows the changes before you confirm.
- [ ] **Cleaning dialogs:** on the EColi data run SELECT, RECODE and DEFINE
  from the dialogs. The working-view bar shows the active filter; FREQ
  respects it; clearing the filter restores the full count.
- [ ] **Program editor:** run a short program (READ the dataset, DEFINE +
  ASSIGN a new variable, SELECT, FREQ). Output matches the dialogs. Add one
  unsupported command (e.g. `MATCH`) → it is reported as unsupported, the
  rest still runs.
- [ ] **Migration report** (project → Report) opens, shows parity results
  and the unsupported-command list; it prints or exports.
- [ ] **Register** page lists the commands with their status.
- [ ] **R export** of the filtered working view downloads a script. If R
  is installed: `Rscript <file>` gives the same counts as Epiora.
- [ ] **Validation** page shows measured worst errors for the statistics.
  It must NOT say "observed errors not measured in this build" — that means
  the deploy did not bundle `validation.json`.

### desktop (install the bundles `collect-assets.sh` collected — unsigned)

- [ ] Linux: `chmod +x Epiora_1.2.1_amd64.AppImage && ./Epiora_1.2.1_amd64.AppImage`
  (or `sudo apt install ./Epiora_1.2.1_amd64.deb`).
- [ ] Windows: `Epiora_1.2.1_x64-setup.exe` → SmartScreen → **More info → Run anyway**.
- [ ] macOS (arm64): `Epiora_1.2.1_aarch64.dmg` → drag to Applications →
  right-click → **Open** (or `xattr -dr com.apple.quarantine /Applications/Epiora.app`).
- [ ] On each: the EColi legacy import and FREQ, then **restart the app — the data is still there**.
- [ ] Linux and macOS: `./scripts/release/desktop-check.sh 1.2.1` → all PASS
  (download hashes + the store is encrypted at rest). Windows: the
  first 16 bytes of `%APPDATA%\org.epiora.app\epiora.db` are not
  `SQLite format 3`.

### SQL Server (desktop)

- [ ] Open the SQL Server import form. A wrong host or password gives a
  clear error, not a hang.
- [ ] Optional, with Docker: start SQL Server the way `legacy.yml`'s
  `sqlserver` job does (same image and seed script), import the seeded
  project, and check the record counts that job asserts.

## Phase 3 — create the release

- [ ] **Run the checkpoint again on the day of publishing.** Advisories
  published after an older checkpoint failed the v1.2.0 release run, so the
  same-day checkpoint must still report 0 FAIL before the release is created.
- [ ] **Owner: clear the hosted-count test key.** Delete the `2026-12-23` key
  from the `mcp-counts` blob store (the Task 20 owner follow-up). This is a
  manual owner step; never script it or ask the conductor to run it.
- [ ] **Owner: check the public MCP origin before publishing.** Confirm
  `https://epiora-dev.netlify.app` is served over HTTPS. This checklist row
  is a manual check only; it does not record or assume the origin's current
  state.
- [ ] `./scripts/release/collect-assets.sh 1.2.1` — downloads the three
  desktop artifacts of the verified run into
  `target/release/v1.2.1/upload/` and writes `SHA256SUMS.txt`. It
  refuses if the checkpoint had FAILs or a bundle's filename version ≠
  `1.2.1`.
- [ ] **GitHub → Releases → Draft a new release**, values:

  | field | value |
  |---|---|
  | Choose a tag | `v1.2.1` — **Create new tag: v1.2.1 on publish** |
  | Target | `main` — confirm the commit shown is the checkpoint's `HEAD_SHA` (in `target/release/v1.2.1/ci.env`) |
  | Release title | `Epiora v1.2.1 — AI tools, regression and the collection bridge` |
  | Description | paste `target/release/v1.2.1/release-notes.md` verbatim |
  | Attach binaries | everything in `target/release/v1.2.1/upload/` (6 bundles + `SHA256SUMS.txt`) |
  | Set as a pre-release | **CHECKED** — adviser sign-off pending and unsigned desktop builds; a published pre-release still fires `published` and deploys |
  | Set as the latest release | n/a — GitHub does not offer it for a pre-release |
  | Create a discussion | unchecked |

- [ ] **Save draft** → attach the assets → re-read the draft →
  **Publish release**.

CLI equivalent (prints the same thing — also printed by
`collect-assets.sh`):

```bash
gh release create v1.2.1 --draft --prerelease \
  --target "$(grep '^HEAD_SHA' target/release/v1.2.1/ci.env | cut -d= -f2)" \
  --title "Epiora v1.2.1 — AI tools, regression and the collection bridge" \
  --notes-file target/release/v1.2.1/release-notes.md \
  target/release/v1.2.1/upload/*
gh release edit v1.2.1 --draft=false   # publish
```

## Phase 4 — watch the deploy run

Publishing `v1.2.1` fires `app.yml` on `release: [published]`; the `app`
job re-runs the full gate on the tagged tree, rebuilds without
`VITE_TEST_HOOKS`, asserts the canary, then `netlify deploy --prod`.
After that job is green, the `npm-publish` job builds the Node wasm
packages, packs `@epiora/tools`, `@epiora/mcp` and `@epiora/cli`, runs
the offline `npx` smoke, and publishes the three tarballs with
`--provenance` using the `NPM_TOKEN` secret. A manual
`workflow_dispatch` run of `app.yml` exercises the same pack, smoke and
publish commands with `npm publish --dry-run` and publishes nothing.
(The `perf` and desktop-bundle jobs do NOT run on release — desktop
bundles already shipped as the artifacts you attached.)

- [ ] `gh run list --workflow app.yml --event release` →
  `gh run watch <run-id>`
- [ ] If it fails: `gh run rerun <run-id> --failed`. The release stays
  published but **production is not deployed until this run is green**.
  A perf-style flake does not apply here — there is no perf job on
  release; a red gate is real.
- [ ] Confirm the `npm-publish` job is green. If it failed before any
  package uploaded, rerun the failed job. If a partial publish is
  possible, check `npm view @epiora/tools@$(node -p 'require("./packages/epiora-tools/package.json").version') version`
  and the `mcp`/`cli` equivalents before deciding whether the remaining
  versions need a patch release; never reuse a version npm already has.

## Phase 5 — verify production

- [ ] `python3 scripts/release/verify-deploy.py https://epiora-dev.netlify.app`
  — all PASS (redirect, SPA fallback, every `_headers` rule, all assets
  incl. wasm content types, no `VITE_TEST_HOOKS`, test-hook canary
  present).
- [ ] Short manual pass on `https://epiora-dev.netlify.app`: first load,
  offline reload, import, FREQ + TABLES, plus the EColi legacy import.
- [ ] Confirm `https://epiora-dev.netlify.app/mcp` answers an MCP
  `initialize` request through an MCP client. A browser page load or an HTML
  response is not evidence for this check.
- [ ] Directory-submission gate: submit no directory listing — the MCP
  Registry, Anthropic connector directory, OpenAI app directory or community
  lists — until the `https://epiora-dev.netlify.app/mcp` `initialize` check
  above passes. The MCP Registry name `org.epiora/mcp` needs proof of control
  of `epiora.org`, so there is no MCP Registry submission until the owner
  controls that domain or chooses another registry name.

## Phase 6 — record it

- [ ] Tell the conductor: the release URL, the release-event `app.yml`
  run URL, and the Netlify deploy id (Netlify dashboard → site
  `epiora-dev` → Deploys → top deploy; the id is on its detail page).
  The conductor writes the `### v1.2.1 released` entry in
  `docs/decisions.md` via a PR — you don't edit it by hand.

## Rollback

- **Web app:** Netlify dashboard → site `epiora-dev` → Deploys →
  *Publish deploy* on the previous production deploy, or fix forward as the
  next patch release. The v1.1.0 production deploy id is not recorded in
  `docs/decisions.md`; pick the previous production deploy in the dashboard
  rather than reusing the older v1.0.0 id.
- **GitHub release:** edit it back to a draft
  (`gh release edit v1.2.1 --draft=true`) or leave it marked
  pre-release. **Never delete the tag to "retry"** — deletion needs the
  ruleset bypass, and `deployed` history/trust is preserved by keeping
  it.
- **npm packages:** npm versions are immutable for practical purposes.
  Do not unpublish or reuse `1.2.1`; deprecate a bad version or fix
  forward as the next patch release.

## Values for v1.2.1

| field | value |
|---|---|
| Version / tag | `1.2.1` / `v1.2.1` (create on publish) |
| Target | `main` at the checkpoint `HEAD_SHA` |
| Title | `Epiora v1.2.1 — AI tools, regression and the collection bridge` |
| Type | pre-release (`--draft --prerelease`, publish via `--draft=false` or the web form) |
| Latest | n/a (pre-release) |
| Discussion | none |
| Description | `target/release/v1.2.1/release-notes.md` |
| Assets | `target/release/v1.2.1/upload/`: `Epiora_1.2.1_amd64.AppImage`, `Epiora_1.2.1_amd64.deb`, `Epiora-1.2.1-1.x86_64.rpm`, `Epiora_1.2.1_x64-setup.exe`, `Epiora_1.2.1_x64_en-US.msi`, `Epiora_1.2.1_aarch64.dmg`, `SHA256SUMS.txt` |
| Production URL | `https://epiora-dev.netlify.app` |
| Preview of release commit | `https://main--epiora-dev.netlify.app` (dispatch `app.yml` on `main`, `-f runs=1`) |
| Engine version | `1.0.0 (unchanged since v1.0; receipts show 1.0.0)` |
