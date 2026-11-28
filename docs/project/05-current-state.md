# 05 — Current State

> Facts only. Updated when implementation or release milestones land.

## Stage

- **Package:** `@goodtek/vibeops` **3.7.0** prepared for release. Public npm version at release prep: **3.6.1**.
- **3.5.0:** `init` supports self-managed GitLab — base URL default `https://gitlab.com`, set by prompt / `--gitlab-url` / `git.gitlabUrl` (D-017, TASK-063).
- **3.5.0:** README no longer hardcodes a "current release" version (npm badge + CHANGELOG instead); release checklist notes README needs no bump (TASK-062).
- **3.5.1:** GitLab `task merge` strict MR check accepts `detailed_merge_status` without the deprecated `merge_status` (one of the two required; both missing fails closed) (TASK-066).
- **3.6.0:** `init` writes an AGENTS.md "Testing and host safety" rule (tests in CI/locally only, host-control behind a test-runner guard, no test markers in prod/staging); TASK template, `task add` stub and skills reference it (TASK-069).
- **3.6.1:** `codex-oauth` reads streamed text once (deltas, or `response.completed` only when no delta came), so `task add` / `task ship` JSON replies parse again; "LLM unavailable" warnings name a one-line cause; Codex `model_not_found` hints `VIBEOPS_CODEX_MODEL` (TASK-072).
- **3.7.0:** `task merge` removes eligible linked TASK worktrees after a verified GitHub or GitLab merge, including squash merges. Protected worktrees are kept with a path and reason (TASK-074).
- **CLI lifecycle:** `init` · `task add` · `task del` · **`task ship` (state-aware)** · `task merge` · `task sync` · `pull` · `task release` · **`status` (Now/Next)** · `llm`.
- **Breaking (2.5.0):** `task reship` removed — use `task ship` / `--new-cycle`.
- **2.5.1:** `task add` preflight + sync diagnosis + incomplete resume.
- **2.5.2:** `.vibeops.json` / governance dirt soft-pass on integration sync.
- **3.0.0 (breaking):** merge gate — CheckRun/StatusContext classification fix, fail-closed (incl. no checks unless `merge.allowNoChecks`), strict `merge` config, SHA-pinned merges; requires gh ≥ 2.13.0 (TASK-020).
- **3.1.1:** `task ship` commits staged / unstaged deletions and renames (`porcelain=v1 -z`, `git add -A` only for unstaged paths) (TASK-022).
- **3.1.2:** merge gate waits for the PR's own GitHub Actions runs (expected `pull_request` workflows + all runs for the head SHA), head re-read before merge (TASK-024); CI on PRs + `main` (lint, typecheck, build, tests, smoke, gitleaks), npm Trusted Publishing workflow, OSS hygiene (TASK-023).
- **3.4.1:** merge gate judges the latest run of each check — a passing re-run supersedes an earlier failure, fail-closed when the order is unknown (D-016, TASK-059).
- **3.4.0:** `.vibeops.json` `git.commitTrailers` — trailers (`git commit --trailer`) on commits VibeOps makes (TASK-057).
- **3.3.1:** `init` lists the coding agents as Claude Code, Codex CLI, Cursor (Cursor still pre-checked) (TASK-054).
- **3.3.0:** `task add --repair-baseline` (D-015, TASK-052).
- **3.2.0:** `ship --new-cycle` records the base it starts from as Base Commit (TASK-050).
- **3.2.0:** `task merge` updates a stale PR branch on GitHub (update-branch, no force push) and re-checks (D-014, TASK-048).
- **3.2.0:** `vibeops status` shows the baseline (checks, crew commit, other remote branches) (TASK-047).
- **3.2.0:** `task release --tag` tags the release merge commit (D-013, TASK-046).
- **3.2.0:** `task add` / `task ship` baseline checks (branch policy, remote default branch, persona crew when configured) (D-012, TASK-045).
- **3.1.9:** merge gate ignores dynamic workflow runs (Dependabot) (D-011, TASK-043).
- **3.1.8:** time values from official docs (D-009): merge wait default 21600 s, no empty-rollup grace, no post-merge polling (TASK-033). Lock values (D-006) still open.
- **3.1.8:** `init` sets the integration branch as the default branch of a repository it creates (TASK-035).
- **3.1.8:** this repository uses `develop` (integration, default) + `main` (releases only) (TASK-034).
- **3.1.7:** `ship --new-cycle` ships committed-but-unmerged work and keeps `-m` (TASK-032).
- **3.1.7:** PR body lists only this TASK's changes (against the fetched `<remote>/<base>`) (TASK-031).
- **3.1.6:** `task release` reuses an open release PR; unreadable Git Context stops `task ship` / `task add` with the line named (TASK-030).
- **3.1.5:** `task merge` refuses a stale base (head must contain `<remote>/<base>`, D-008); `ship -m` keeps body and trailers (TASK-029).
- **3.1.5:** Dependabot fixes — `js-yaml` 3.15.2, dev `tsx` / `esbuild` 0.28.2; `sprintf-js` advisory unfixable upstream and unreachable (TASK-027).
- **3.1.4:** no CLI changes; first release published by `publish.yml` (Trusted Publishing, provenance).
- **3.1.3:** `--no-merge` (`task release`), `--no-remote-delete` / `--no-close-mr` (`task del`, `task sync`) take effect; they were ignored before (TASK-025). `task add --dry-run` no longer crashes (ENOENT) and names the real task branch (TASK-026).
- **3.1.0:** worktree-safe `task add` / `task sync` / `task del` / new-cycle (no integration checkout), repository lock, stash by SHA, global TASK id allocation + ship-time remote id guard (TASK-021).

## Implementation (this repo)

| Area | Path | Notes |
|------|------|--------|
| Integration sync UX | `src/lib/git-integration-sync.ts`, `task-add.ts`, `git.ts` | Preflight; governance-only dirty OK |
| CI | `.github/workflows/ci.yml` | PRs + pushes to `develop` / `main`; GitHub-hosted only; required by `.vibeops.json` `merge.requiredChecks` / `releaseRequiredChecks` |
| npm publish | `.github/workflows/publish.yml`; fallback `scripts/npm-publish.sh` | Trusted Publishing (OIDC, provenance), active since 3.1.4; fallback Infisical / `.env` → temp npmrc |
| Init remote UX | `src/lib/git-remote.ts`, `src/lib/git-host-cli.ts` | Ask host → create/connect |
| Status Now/Next | `src/commands/status.ts` | Human layout |
| Worktrees / lock / TASK ids | `src/lib/git-worktree.ts`, `src/lib/task-lock.ts`, `src/lib/task-id-allocation.ts` | D-006 |
| Post-merge worktree cleanup | `src/lib/task-merge-worktree.ts` | Exact merged head, local data and activity checks, ordinary `git worktree remove` (TASK-074) |
| Merge gate | `src/lib/check-rollup.ts`, `src/lib/github-actions-gate.ts`, `src/lib/merge-base-freshness.ts`, `src/lib/merge-config.ts`, `src/lib/pr-create.ts` (`waitForMergeGate`) | Fail closed; rollup + GitHub Actions runs (D-007), dynamic runs ignored (D-011), latest run per check (D-016); head must contain base (D-008); `.vibeops.json` `merge` block |

## Next

- Consumers: once npm lists 3.7.0, run `npm i -g @goodtek/vibeops@3.7.0` (or `volta install @goodtek/vibeops@3.7.0`). Repos without CI: `"merge": {"allowNoChecks": true}`.
- Maintainers: TASK PRs → `develop`; release = release-prep TASK on `develop` → `vibeops task release --tag` (develop → main after its CI, then tag `vX.Y.Z` on the merge commit) → `publish.yml` publishes via npm Trusted Publishing (no token; 09-deployment.md). Manual `pnpm publish:npm` is a fallback only.

## Handoff (2026-11-29)

- TASK-074 merged into `develop`. TASK-075 prepares version 3.7.0. After the release-prep PR merges, publish through `vibeops task release --tag` and verify the version in the npm registry.

## Handoff (2026-11-18)

State at handoff — clean, ready to start the next feature from `develop`:

- Released: `@goodtek/vibeops` **3.6.1** (via `task release --tag`) on npm (`latest`, SLSA provenance); each release is tagged `vX.Y.Z` on its release merge commit on `main`, published by `publish.yml` (Trusted Publishing, connection *Valid*). Releases go through `develop → main` (D-010; the first was 3.1.8).
- Branches: `develop` (default, integration) and `main` (releases only). No other branches and no worktrees.
- Open PRs: none once #62 `actions/setup-node` 7.1.0, #63 `@inquirer/prompts` 8.7.5 and #65 npm-development group are merged (judged in TASK-065: minor / patch, CI green, `engines` unchanged). Dependabot minor / patch groups are merged after CI (#34 eslint, #35 @inquirer/prompts); the major PRs #36 `@types/node`, #37 `typescript`, #38 `commander` were judged and closed with reasons (TASK-056), with `ignore` rules in `.github/dependabot.yml` for the `@types/node` and `commander` majors.
- TASKs: none In Progress (TASK-000 is the template). TASK-001…017 still carry the old status words `done` / `Review` from before the Shipped vocabulary.
- CI green on `develop` and `main`. One open Dependabot alert: `sprintf-js` (no fixed release; reached only through `js-yaml`'s CLI, not used — see TASK-027).

Ready to start the next TASK from `develop` with `vibeops task add`.

Next feature candidates (each its own TASK, smallest first):

1. `task sync --non-interactive`: accept the flag like `task add` / `task ship` (sync never prompts, but scripts that pass it fail with "unknown option").
2. `task ship -m` trailers on the metadata commit (also requested as a config option, e.g. a `Co-Authored-By` trailer for every generated commit): the "mark shipped" commit (and the open-PR / new-cycle metadata commits) uses a fixed message (`docsCommitMessageFor`, `src/commands/task-ship.ts`), so the body and trailers of `-m` (e.g. `Co-Authored-By`) are missing there. Carry the trailers of `-m` over to the metadata commit (or accept trailers separately).
3. `findMergeRequestByBranches` error contract: it returns the helper's promise without `await` inside its `try`, so lookup errors escape the intended `catch` (`task ship`, `task del`; `task release` already handles it). Decide per caller: swallow vs. surface.
4. Repository lock without design-value timeouts (D-006 / D-009): event-based wait (file watch) instead of the 50 ms retry, process start time for pid reuse instead of `staleSeconds` age, explicit handling of other-host / unreadable locks.
5. TypeScript 6 migration (Dependabot #37 failed CI: TS 6 no longer loads `@types/*` automatically — `types` must be set in `tsconfig.json` — plus follow-up `noImplicitAny` errors).
6. Raise the Node floor to `>=22.12` to adopt commander 15 (owner decision; also re-check negated-flag parsing, TASK-025; remove the `commander` ignore rule then).
7. Normalise the status words of TASK-001…017 (`done` / `Review` → `Shipped`) after checking each was merged.

Owner decisions pending:

- Organization baseline check: Dependabot configuration (TASK-038) and the persona crew + agent-contract section (TASK-041, public variant) are in; "Update branch" on PRs (`allow_update_branch`) is applied by the maintainers' platform tooling.
- npm package setting: *Require two-factor authentication and disallow tokens* (recommended by npm now that OIDC publishing works; disables the manual `pnpm publish:npm` fallback).
- Dependabot `sprintf-js` alert: handled through Dependabot (TASK-038) — no fixed release exists yet; replacing `gray-matter` would remove it (TASK, if wanted).

## Progress rules

- One TASK at a time in consumer repos.
- Docs before ship: Result, Test Result, `05-current-state.md`, daily log.
- `task sync` does not edit TASK markdown.

## TASK-068 · Security: Dependabot alert 7 (minimatch GHSA-g3hv-75wg-m249)

- Dev-only: `eslint` 10.15.0, `typescript-eslint` 8.73.0 → transitive minimatch 10.2.6 → 11.0.9 (no overrides). Security update, so the 14-day cooldown does not apply. npm package unaffected.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` (192 pass), `pnpm smoke` OK.

## TASK-069 · Templates: tests in CI and locally only; host-control faked in tests

- `templates/core/AGENTS.md` "Testing and host safety" section; references in TASK template, `task add` scaffold, `plan-task` / `implement-task` skills. Smoke asserts `init` installs it.

## TASK-070 · Docs: existing projects copy the Testing and host safety section by hand

- CHANGELOG and TASK-069 Result no longer advise re-running `vibeops init` (it overwrites `AGENTS.md` and client rules, dropping project-specific sections); copy the section by hand and add `@AGENTS.md` to `CLAUDE.md`. Docs only.
