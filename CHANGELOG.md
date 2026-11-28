# Changelog

All notable changes to VibeOps are documented here.

## Unreleased

## 3.7.0 - 2026-11-29

### Added

- **`task merge` cleans up an eligible linked TASK worktree** after GitHub or GitLab confirms the merge, including squash merges. Git removes a clean, inactive checkout without force when its HEAD matches the merged source commit. Protected checkouts are reported with their paths and reasons (TASK-074).

## 3.6.1 - 2026-11-27

### Fixed

- **`codex-oauth`: `task add` / `task ship` always fell back to "LLM unavailable".** The Codex stream sends the reply as `response.output_text.delta` events and again in `response.completed`; both were appended, so a JSON reply came back doubled (`{"ok":true}{"ok":true}`) and failed to parse while `vibeops llm status` was fine. Non-empty deltas are now used when present and the completed output only when no delta arrived, also when the completed event is the last, unterminated part of the stream (TASK-072).
- **"LLM unavailable" now says why.** `task add`, `task ship`, `ship --new-cycle`, PR text and commit message generation keep their fallbacks but print a one-line cause (tokens masked); with no provider connected the fallback stays silent. A Codex `model_not_found` / `model_not_in_accessible_catalog` error hints to set `VIBEOPS_CODEX_MODEL` to a model your account can use. Codex, Codex OAuth refresh and OpenAI HTTP errors no longer include the response body, only the status and a short extracted error code / message; causes mask Bearer tokens, `sk-` keys, JWTs, `Authorization` header values and token / API key / client secret / password values (TASK-072).

## 3.6.0 - 2026-11-22

### Changed

- **Consumer agents keep tests off servers.** `init` now writes a "Testing and host safety" section into `AGENTS.md`: run tests only in CI and on developer machines, verify deploys with CI results, artifact hash, restart and health checks; route host-control code (service managers, process kill, cluster CLIs) through one guard that refuses under a test runner and fake it in tests; never set test-marker env vars in production or staging. The TASK template, the `task add` Test Plan stub, and the `plan-task` / `implement-task` skills point to it. Background: a test that ran a real service-stop command on a production host stopped a running service (TASK-069).
- **Claude Code and Cursor see the rule too.** The generated `CLAUDE.md` imports `@AGENTS.md` (Claude Code reads `CLAUDE.md`, not `AGENTS.md`) and points to the section; the Cursor `01-task-source-of-truth.mdc` rule points to it. New projects get all of this from `vibeops init`. Existing projects: copy the "Testing and host safety" section from `templates/core/AGENTS.md` ([on GitHub](https://github.com/goodtek-xyz/vibeops/blob/main/templates/core/AGENTS.md) after 3.6.0, or in the installed package; global installs live under `npm root -g`) into your `AGENTS.md` by hand, and for Claude Code add an `@AGENTS.md` line to `CLAUDE.md`. Do not re-run `vibeops init` for this: it overwrites `AGENTS.md` and client rule files entirely and drops project-specific sections you added (TASK-069, TASK-070).

### Security

- **Dev dependencies: minimatch DoS advisory (GHSA-g3hv-75wg-m249) resolved.** `eslint` 10.14.0 → 10.15.0 and `typescript-eslint` 8.72.1 → 8.73.0 move the transitive `minimatch` from 10.2.6 to 11.0.9. Development tooling only; the published npm package does not depend on minimatch and is unaffected (TASK-068).

## 3.5.1 - 2026-11-18

### Fixed

- **`task merge` on GitLab refused an MR without the deprecated `merge_status`.** The strict MR shape check required both `merge_status` and `detailed_merge_status`; GitLab 15.6 deprecated `merge_status` in favor of `detailed_merge_status` and some instances return only the latter. One of the two is now enough (readiness already prefers `detailed_merge_status`); both missing still fails closed (TASK-066).

## 3.5.0 - 2026-11-18

### Added

- **Self-managed GitLab for `init`.** The GitLab base URL defaults to `https://gitlab.com` and can be changed: interactive "GitLab URL" prompt, `init --gitlab-url <url>`, or `.vibeops.json` `git.gitlabUrl` (port and sub-path allowed; validated and normalized, invalid values exit 1). Create uses `glab repo create <base>/<path>`, connect accepts `group/sub/project` and custom-host HTTPS / SSH URLs, a remote on the configured host is detected as GitLab, and `glab api` / `auth` calls pass `--hostname` for that instance (port-less; a port is set once with `glab auth login --api-host`). A sub-path instance supports connect and detection only (create is refused: glab cannot reach a sub-path API). GitLab.com users run the same glab commands as before, except the create fix below (D-017, TASK-063).

### Fixed

- **`init` GitLab create used an unknown glab flag** (`--remote=origin`); it now passes `--remoteName <remote>` as documented for `glab repo create` (TASK-063).

### Docs

- **README no longer goes stale on release.** The "Current release" line (still `2.5.1` while npm was at 3.4.1) and the pinned `@2.5.1` install / Volta examples are replaced by version-free text: the npm badge shows the latest version and `CHANGELOG.md` lists what each release contains. The release checklist in `09-deployment.md` notes that README needs no version bump (TASK-062).

## 3.4.1 - 2026-11-08

### Fixed

- **Merge gate: a re-run supersedes the earlier run of the same check.** `statusCheckRollup` keeps every run of a check on the head commit, and any failure among them refused the merge — so a check that failed once (e.g. a transient host error) and then passed on a re-run still blocked `task merge`. The gate now keeps the latest item per check identity (CheckRun: workflow + name; StatusContext: context), latest = started last (`startedAt`, then `completedAt`; still running = newest). A later failure still beats an earlier pass, a newer pending run still waits, and when the order is unknown (an item without `startedAt`, or an exact tie) every run of that check is kept, so the gate stays fail-closed (D-016, TASK-059).

## 3.4.0 - 2026-11-07

### Added

- **`.vibeops.json` `git.commitTrailers`**: git trailers (e.g. `Co-Authored-By: …`) added with `git commit --trailer` to every commit `task ship` / `--new-cycle` makes, including the `mark shipped` and new-cycle metadata commits. Entries are validated strictly (one-line `Token: value`); an invalid entry exits 1 naming it. `--dry-run` lists them (TASK-057).

## 3.3.1 - 2026-10-18

### Changed

- **`init` lists the coding agents as Claude Code, Codex CLI, Cursor** (was Cursor, Claude Code, Codex) — in the prompt, the `init` / `--clients` help, the `--clients` error messages and the README. Cursor stays the pre-checked default. The selection keeps the prompt order, so an interactive init now writes `.vibeops.json` `clients` in that order (e.g. `["claude", "cursor"]`) and lists the shared-skill lines of the install report in it (installed files unchanged); `--clients` keeps the order typed (TASK-054).

## 3.3.0 - 2026-10-18

### Added

- **`task add --repair-baseline`**: open the TASK that repairs a broken baseline even in `enforce` mode (failures shown as warnings for that command only); the TASK file records it (`## Baseline` → Repair) and its `task ship` requires every baseline check to pass, whatever the mode (D-015, TASK-052).

## 3.2.0 - 2026-10-18

### Fixed

- **`task ship --new-cycle` recorded the TASK's own commit as Base Commit** (the task branch HEAD after the follow-up commit). It now records where the cycle starts on the base: the merge base of the task branch and the freshly fetched `<remote>/<base>` (TASK-050).

### Added

- **`task merge` updates a stale PR branch** (GitHub, `merge.updateBranch`, default on): update-branch merges the base into the PR branch on the host (no force push), the gate waits for the new head's CI and re-checks with the same rules, repeating while bot PRs keep moving the base, within `waitTimeoutSeconds`; conflicts stop. `task ship`'s push-rejected hint now says merge (`git pull --no-rebase`), never rebase + force-push (D-014, TASK-048).
- **`vibeops status` shows the repository baseline**: the baseline checks, mode, the persona crew and its pinned catalog commit, and other remote branches (`--json` → `baseline`) (TASK-047).
- **`task release --tag`**: after the release merge, tag the merge commit `v<package.json version>` and push the tag (refuses when the commit is not on the production branch, the version is not semver, or the tag already exists) — merge into production and tagging for publish become one step (D-013, TASK-046).
- **Baseline checks before `task add` / `task ship`** (`.vibeops.json` → `baseline`): `branch-policy` (integration ≠ production), `default-branch` (remote default = integration), and with `baseline.crew` set `personas` / `agents-contract`. `mode`: `warn` (default), `enforce` (stop, exit 1), `off` (D-012, TASK-045).

## 3.1.9 - 2026-10-17

### Fixed

- **The merge gate was blocked by GitHub's dynamic workflow runs.** A failed Dependabot run on the head commit (`event: dynamic`, `dynamic/dependabot/dependabot-updates`) refused a PR whose CI was green — and such runs cannot be re-run. Dynamic runs and `(dynamic)` check runs are now ignored; a `(dynamic)` check named in `requiredChecks` is still required (D-011, TASK-043).

## 3.1.8 - 2026-10-17

### Changed

- **Time values follow official documentation** (D-009, TASK-033). `merge.waitTimeoutSeconds` default 900 → 21600 (GitHub-hosted job limit; max 432000, the self-hosted limit) — the wait still ends as soon as checks finish. `merge.emptyRollupGraceSeconds` default 30 → 0: name CI outside GitHub Actions in `requiredChecks`. `task merge` / `task release` confirm the merge with one read instead of polling (the merge APIs answer synchronously). `scripts/npm-publish.sh` waits for the registry with back-off and jitter within a few-minute budget.
- **`vibeops init` makes the integration branch the default branch** of a repository it creates on GitHub (`gh repo edit --default-branch`) or GitLab (project API `default_branch`), so PRs and clones start from `develop`. Existing repositories are not changed; on failure the manual command is printed (TASK-035).

## 3.1.7 - 2026-10-17

### Fixed

- **`task ship --new-cycle` missed work already committed on the task branch** ("Nothing to do — merged with no new changes"). With no uncommitted files it now compares the branch with the fetched `<remote>/<base>` by content (earlier cycles were squash-merged, so commit counts would mislead) and opens the new PR for what is not merged yet (TASK-032).
- **`-m` was ignored in a new PR cycle**, so the commit used the TASK title and dropped trailers. The new cycle now resolves the message like a normal ship (body and trailers kept); `-m` with nothing to commit warns instead of making an empty commit (TASK-032).
- **PR body listed other TASKs' changes** after the base branch was merged into the task branch: the Commits / Files lists came from the TASK's Base Commit. They are now computed against the freshly fetched `<remote>/<base>` (commits without merges, files from the merge base); the Base Commit is only a fallback when the fetch fails (TASK-031).

## 3.1.6 - 2026-10-17

### Fixed

- **`task release` failed when the release PR was already open.** It now reuses the open integration → production PR; a failing lookup refuses. The dry-run now says the merge waits for the PR's own CI runs (it already did since 3.1.2) and shows `requiredChecks` as an extra by-name list (TASK-030).
- **An unreadable Git Context was skipped quietly.** `task ship` printed "push/MR skipped" and exited 0; it now exits 1 before committing or pushing and names the problem (e.g. ``line 160 is `## ## Git Context` ``). `task add` no longer "resumes" an In Progress TASK whose Git Context is damaged — that wrote a second section and blocked new TASKs in every worktree (TASK-030).

## 3.1.5 - 2026-10-16

### Fixed

- **`task merge` merged stale branches.** It now refuses unless the head commit the gate approved contains the current `<remote>/<base>` (`git merge-base --is-ancestor` after fetching both); the error says how many commits behind and how to update. Observed in a consumer repo: a branch rebuilt with `git reset --soft` on a stale `origin/develop` was squash-merged after `develop` had moved and silently reverted other TASKs' work. Fetch errors refuse. `task release` is unchanged (D-008, TASK-029).
- **`task ship -m` joined multi-line messages** into one line, so a `Co-Authored-By:` trailer ended up in the subject. Only the subject is TASK-scoped now; the body and trailers are kept (TASK-029).

### Security

- `js-yaml` 3.14.2 → 3.15.2 (via `gray-matter`; GHSA-52cp-r559-cp3m, GHSA-5p4m-2wfm-xmqj, GHSA-2883-xcg3-v3hh, GHSA-h67p-54hq-rp68). Dev: `tsx` ^4.23.15 → `esbuild` 0.28.2 (GHSA-g7r4-m6w7-qqqr). `sprintf-js` (GHSA-hp3w-g68c-fv3c) has no fixed release; it is only used by `js-yaml`'s command-line tool, which vibeops does not run (TASK-027).

## 3.1.4 - 2026-10-16

### Changed

- No CLI changes. First release published from GitHub Actions (`publish.yml`, npm Trusted Publishing with provenance) instead of a maintainer machine.

## 3.1.3 - 2026-10-16

### Fixed

- **Negated flags were ignored.** commander stores `--no-foo` as `foo: false` and never sets `noFoo`, but the CLI read `noFoo`, so these flags did nothing: `task release --no-merge` (created the release PR and merged it anyway — observed merging before the PR's checks finished), `task del --no-remote-delete` / `--no-close-mr` (deleted the remote branch / closed the open PR anyway) and `task sync --no-remote-delete` (deleted the remote branch anyway). They now take effect, in dry-run plans too (TASK-025).
- **`task add --dry-run` crashed** with `ENOENT` after printing its plan: the branch step read the TASK file the dry run never wrote. The plan now also names the real branch (`task/<NNN>-<slug>`; it omitted the TASK number) (TASK-026).

## 3.1.2 - 2026-10-16

### Fixed

- **`task merge` / `task release` merged before CI started (GitHub).** The gate judged only `statusCheckRollup`, which also holds checks from other events on the head commit (e.g. a finished `push` workflow). Right after a PR was opened or pushed, its own `pull_request` run — or that run's jobs — did not exist yet, so earlier green checks counted as "all green" (observed: a release PR merged 5 s after opening, before its CI job was created; a required check name satisfied by the same-named job of a `push` workflow). The gate now also reads the GitHub Actions API for the head SHA: every workflow whose `on:` triggers `pull_request` for this PR (base-branch, path and type filters evaluated as GitHub does; disabled workflows skipped) must have a `pull_request` run, and every Actions run for the SHA must be completed with `success` / `neutral` / `skipped`. Missing or running → wait up to `waitTimeoutSeconds`, then refuse with the workflow named; `startup_failure`, `action_required` and other conclusions → refuse immediately; unreadable Actions API → wait, then refuse (TASK-024).
- **Head SHA race:** right before merging, the gate re-reads the PR head; if it moved while checks were read, the new head is evaluated from scratch (the merge stays pinned with `--match-head-commit` / `--sha`) (TASK-024).
- The `task merge` header no longer prints `checks all green` before anything was checked; it states the rule (`waits until every check on the head commit is green`).

### Added

- **CI** (`.github/workflows/ci.yml`, pull requests + `main`): lint (ESLint, new `pnpm lint`), typecheck, build, tests and smoke on Node 20 / 22 / 24, GitHub-hosted runners only, read-only token, actions pinned by commit SHA (TASK-023).
- **Secret scanning in CI:** gitleaks 8.30.1 CLI (pinned release, sha256 checked against the pinned value and the release checksums file); PR commits `base..head`, full history on `main`; any finding fails the job (TASK-023).
- **npm Trusted Publishing** (`.github/workflows/publish.yml`): tag `vX.Y.Z` on `main` → verify → `npm publish` via OIDC with automatic provenance; no npm token in CI. Owner setup in `docs/project/09-deployment.md`; the manual `pnpm publish:npm` path stays until it is configured (TASK-023).

### Changed

- `merge.pollIntervalSeconds` default **5 → 10** (the default of `gh pr checks --watch`). Host read errors back off exponentially with jitter (cap 60 s) within `waitTimeoutSeconds`.
- "No checks at all" now also requires that no GitHub Actions run exists or is expected for the head commit; `emptyRollupGraceSeconds` only matters for CI outside GitHub Actions.
- New runtime dependency: `yaml` (ISC) to read workflow triggers.
- `package.json` `repository` / `homepage` / `bugs` point at `github.com/goodtek-xyz/vibeops` (required to match exactly for Trusted Publishing provenance).
- Docs, scripts and examples use placeholders instead of maintainer-internal hosts and paths; `.infisical.json` is no longer tracked (gitignored).

## 3.1.1 - 2026-10-15

### Fixed

- **`task ship` with deletions / renames:** a staged deletion (`D `, e.g. `git rm --cached <path>` + file removed) or a staged rename made ship fail with `fatal: pathspec '<path>' did not match any files`, because every dirty path was passed to `git add`. Ship now parses `git status --porcelain=v1 -z` and runs `git add -A -- :(literal)<path>` only for untracked / unstaged paths; staged changes are committed as they are. Unstaged deletions of tracked files are staged as deletions. Names with spaces or non-ASCII characters (previously quoted by porcelain output) are staged correctly (TASK-022).

## 3.1.0 - 2026-10-03

### Added

- **Worktree-safe lifecycle:** VibeOps never needs to check out the integration branch, so it works when another `git worktree` has `develop` checked out (previously `fatal: 'develop' is already used by worktree at …`).
  - `task add`: `git fetch <remote> <integration>`, then `git switch -c task/NNN-slug --no-track <remote>/<integration>`.
  - The local integration branch is fast-forwarded only where safe: in this worktree with `merge --ff-only`; otherwise with `git fetch . refs/remotes/<remote>/<integration>:refs/heads/<integration>` — git itself refuses non-fast-forward updates and branches checked out in any worktree, and that refusal is reported as "left for the owning worktree", not an error.
  - `task sync`: verifies the merge **before** moving HEAD; leaves the task branch by switching to the integration branch, or `git switch --detach <remote>/<integration>` when another worktree owns it; deletes local + remote task branch.
  - `task del` / `task ship --new-cycle` (branch recreate) use the same rules; `vibeops pull` refuses to switch (exit 1, names the worktree) instead of failing inside git.
- **Repository lock:** `task add` (id allocation → TASK file → branch), `task sync`, `task del`, `task ship --new-cycle` branch handling and `vibeops pull` run under an exclusive lock file `<git-common-dir>/vibeops-task.lock` (created atomically with content via temp file + `link`; pid, host, start time, operation, cwd). Another holder → wait up to `lock.waitSeconds` (default 60), then a clear error naming the holder. Stale lock (pid dead on this host, or older than `lock.staleSeconds`, default 600, on any host) → taken over under a breaker file with inode + token re-check, so concurrent takeovers never produce two holders. `.vibeops.json` `lock` is strictly validated. The git common dir must be on a local filesystem.
- **Collision-free TASK ids:** next id = 1 + max over local `docs/tasks`, `docs/tasks` on `<remote>/<integration>`, every worktree's `docs/tasks`, and VibeOps task branches (local + `git fetch --prune <remote> +refs/heads/task/*:refs/remotes/<remote>/task/*`). A branch counts only in the generated form `task/<NNN>[-<slug>]` (NNN zero-padded ≥ 3 digits, slug = lowercase `a-z0-9` words joined by single hyphens) **and** when its tree contains that TASK file — `task/2026-q4-plan` does not inflate ids. If the remote cannot be fetched, `task add` refuses without creating a TASK file.
- **Cross-machine id guard:** `task ship` runs `git ls-remote --heads <remote> 'task/*'` right before pushing and refuses when a different task branch with the same TASK number exists on the remote (or when the remote cannot be listed).

### Fixed

- **Shared `refs/stash`:** governance changes were set aside with `stash push` / `stash pop`, which act on the top of the stash list shared by all worktrees — another worktree's entry could be popped and the TASK file lost. Untracked governance files are no longer stashed (they move with the switch); tracked changes are saved with `git stash create` + `git stash store`, re-applied by SHA, and exactly that entry is dropped.

### Changed

- `task sync` checks merge verification before switching branches (a refused sync now leaves HEAD on the task branch).
- New task branches are created with `--no-track`, so they never inherit `<remote>/<integration>` as upstream; `task ship` sets the upstream on first push as before.
- Git Context `baseCommit` is recorded as a full SHA (was a 7-character prefix).
- All git commands run with `LC_ALL=C` / `LANG=C` so parsed output (porcelain, refusal messages) is never localized.

## 3.0.0 - 2026-10-03

### Breaking changes

- **`task merge` / `task release` refuse to merge a PR/MR with no checks at all** (default `merge.allowNoChecks: false`). Previously such PRs merged.
  **Migration (repos without CI):** add to `.vibeops.json`:
  ```json
  { "merge": { "allowNoChecks": true } }
  ```
  A warning is printed on each such merge.
- **Requires gh ≥ 2.13.0** (`gh pr merge --match-head-commit`). Check with `gh --version`; upgrade e.g. `brew upgrade gh`.
- **Invalid `.vibeops.json` `merge` block** (non-object, unknown key, wrong type, out-of-range number) makes `task merge` / `task release` exit 1.

### Fixed

- **`task merge` / `task release` (GitHub):** GitHub Actions checks (`CheckRun`) were read from a `state` field they do not have, so a **failed Actions check counted as green** and the PR merged. Checks are now classified from `status` + `conclusion` (CheckRun) and `state` (StatusContext); missing or undocumented values fail closed.
- **`task merge` / `task release` (GitLab):** `manual` and unknown head-pipeline statuses no longer count as mergeable; `scheduled` / `waiting_for_callback` / `canceling` count as running. A `405` on merge no longer falls back to scheduling auto-merge; it re-runs the gate and retries once with `--auto-merge=false`.

### Added

- **Merge gate:** refuse on any failed check (immediately), wait bounded on pending checks then refuse, refuse on merge conflicts. No override flag. Merges are pinned to the checked commit (`gh pr merge --match-head-commit`, `glab mr merge --sha`).
- **`.vibeops.json` `merge` block:** `requiredChecks`, `releaseRequiredChecks` (exact or `*` glob; absent → `required check "X" never ran`), `waitTimeoutSeconds` (900), `pollIntervalSeconds` (5), `emptyRollupGraceSeconds` (30), `allowNoChecks` (false). Strictly validated; `task release --dry-run` shows the release required checks.

### Behaviour changes

- No checks at all: refused after a 30 s grace (`emptyRollupGraceSeconds`) for checks not registered yet — see Breaking changes.
- **Host output is verified:** missing or empty `state` / `mergeable` / `headRefOid` / `statusCheckRollup` from `gh pr view` (GitLab: `state` / `sha` / `merge_status` / `detailed_merge_status` / `head_pipeline`) refuses the merge instead of being treated as green.
- **GitLab `manual` head pipelines refuse** (previously merged when the MR was otherwise mergeable).
- **Pending checks are always waited for** on `task merge` / `task release` (up to `waitTimeoutSeconds`); a PR whose checks are still running is no longer merged or auto-merge-scheduled.
- `glab mr merge --sha` verified with glab 1.106.

## 2.5.2 - 2026-07-20

### Fixed

- **`task add` / integration sync:** Governance-only dirt (`.vibeops.json`, `AGENTS.md`, `.vibeops/`, docs, `.cursor/rules/`) no longer blocks preflight. Right after `init`, `task add` works without stash. App-file dirt still fails and lists the blocking paths.

## 2.5.1 - 2026-07-20

### Fixed

- **`task add`:** Preflight-syncs the integration branch **before** creating a TASK file. On ff-only failure, prints a classified diagnosis (dirty / ahead / diverged) with copy-paste fix commands. Incomplete adds (file created, branch missing) resume on the next `task add` instead of blocking with “finish ship first”.
- **`vibeops pull`:** Uses the same integration sync diagnosis when `--ff-only` fails.

## 2.5.0 - 2026-07-19

### Breaking

- **Removed `vibeops task reship`.** Use `vibeops task ship` (state-aware). After merge, confirm or pass `--new-cycle`. Hidden flag `ship --reship` remains as an alias for `--new-cycle`.

### Changed

- **`vibeops init` remote setup:** ask GitHub / GitLab / Skip, then Create or Connect. Soft-gate when `gh`/`glab` is missing (install hints, optional `brew install` with consent, or manual URL).
- **`vibeops status`:** human output is a **Now / Next** card (focus, checklist, PR, next command); details (project, counts, LLM) move to a dim footer.
- Shared **host CLI install/login hints** for ship / merge / release when the tool is missing.

## 2.4.4 - 2026-06-25

### Fixed

- **`task sync`:** After merge verification passes, delete the local `task/*` branch with `-D`. Squash-merged TASK branches no longer require `--force` for cleanup.
- **`task merge` / `task release`:** Wait for MR/PR CI to finish before calling the host merge API. GitLab no longer gets an immediate `--auto-merge=false` merge while the pipeline is still running (405). Falls back to auto-merge when needed, then polls until `merged_at` is set.
- **`task release`:** Default merge strategy is now **merge commit** (integration → production). Use `--squash` to squash.

## 2.4.3 - 2026-06-25

### Fixed

- **`task merge` / `task release`:** GitLab merges use `--auto-merge=false` so CI running no longer schedules auto-merge and reports success prematurely. Commands poll the host until `merged_at` is set before succeeding.
- **`task sync`:** Refuses branch cleanup when the MR is open, closed-not-merged, auto-merge pending, or integration branch does not contain task commits. `--force` bypasses merge verification (local branch delete still uses `-D` when needed).

### Added

- **`task-sync-guard`:** MR lifecycle and integration-branch ancestry checks before `task sync` deletes branches.

## 2.4.2 - 2026-06-24

### Fixed

- **GitLab (`glab` 1.105+):** `task merge` / `task ship` now resolve merge requests using `-F json` and `-M`/`-c`/`-A` state filters instead of deprecated `--output` / `-S` flags.

## 2.4.0 - 2026-06-12

### Changed

- **`vibeops task ship` is now state-aware.** It detects the TASK's PR/MR state and branches:
  1. **No PR** → push + open a new PR (first submit, Status → Shipped).
  2. **Open PR (unmerged)** → commit + push the **same** branch to update the existing PR (no new PR); CI re-runs. This replaces the manual `git add/commit/push` loop.
  3. **Merged PR** → start a **new** PR cycle (former `reship`), guarded by an interactive confirm (`This starts a NEW PR cycle after merge. Continue? (y/N)`) or `--new-cycle` in non-interactive mode.
- Every path prints a one-line summary: `Created PR #<n> → <url>`, `Updated existing PR #<n> (pushed <sha>) — CI re-running`, `Started new PR cycle → PR #<n>`, or `Nothing to ship (working tree clean, PR #<n> up to date)`.
- Commit messages are auto-scoped with the TASK id (`feat(task-001): …`). `ship` refuses when HEAD is not the TASK branch.
- PR/MR state resolution is unified in a single source (`resolveTaskMergeRequestLifecycle`).

### Added

- **`vibeops task ship`** flags: `-m/--message <msg>` (TASK id auto-prefixed; LLM-drafted or prompted when omitted), `--new-cycle` (alias `--reship`), `--no-commit` (push committed history only), `--non-interactive`.

### Deprecated

- **`vibeops task reship`** is now a thin alias for `vibeops task ship --new-cycle` and prints a deprecation notice.

## 2.3.0 - 2026-06-09

### Added

- **`vibeops task del [TASK-NNN]`** — cancel a TASK before merge: delete `docs/tasks/*.md`, close open MR/PR (unless `--no-close-mr`), delete local/remote `task/*` branch. Refuses when the MR is **merged** into integration.

### Flags

- `--dry-run`, `--force` (dirty working tree), `--no-remote-delete`, `--no-close-mr`, `--cwd`

## 2.2.1 - 2026-06-09

### Fixed

- **`vibeops task reship --allow-open-mr`**: push then reuse the open MR/PR instead of failing on duplicate `gh pr create`. Skips reship metadata archive when updating the same PR.
- **`finishTaskWithPullRequest`**: push before checking for an open MR so follow-up commits reach the remote.

## 2.2.0 - 2026-06-09

### Added

- **`vibeops pull`** — one command: `git fetch`, switch to integration branch (e.g. `develop`), fast-forward pull.

### Changed

- **`vibeops task reship`**: no longer blocks on a dirty working tree — uncommitted edits (including on `develop`) are carried onto the task branch. When the task branch is missing locally and on the remote (e.g. after `task sync`), it is **created automatically** from the integration branch. Removed `--allow-dirty` (behavior is now default).

## 2.1.3 - 2026-06-08

### Changed

- **MR/PR resolution:** `task merge`, `status`, and `task sync` resolve the open PR by **`(taskBranch, baseBranch)`** via `gh` / `glab` (host is source of truth).
- **`task ship` / `task reship`:** no longer write `Merge Request` or `Pushed At` into TASK md after PR creation — **single push, clean working tree**, CI once per PR.
- **`task reship`:** archives the current open PR URL into `Previous Merge Requests` (from host lookup) in the reship metadata commit.
- **Legacy TASK files** that still have `Merge Request:` in Git Context remain supported as a fallback.

## 2.1.2 - 2026-06-08

### Changed

- **`task ship`** / **`task reship`**: commit ship/reship metadata **before** push and MR/PR creation so the branch is pushed once (avoids duplicate `pull_request` CI runs on `opened` + `synchronize`).

## 2.1.1 - 2026-06-08

### Added

- **`vibeops task reship [TASK-NNN]`** — follow-up on a **Shipped** TASK: integrate develop, archive prior MR, new MR/PR; Status stays **Shipped**.

### Changed

- **Docs:** living markdown, templates, and Cursor rules aligned with 2.1 lifecycle (`task reship`, two-status model, sync does not edit TASK md).
- **`task sync` CLI help:** description no longer says "mark Done".

## 2.1.0 - 2026-06-03

### Changed

- **TASK md status:** only **In Progress** → **Shipped** (`task ship`). Merge (CLI/UI) and **`task sync`** do not edit the TASK file.
- **`task sync`**: Git cleanup only (integration pull, delete `task/*` branches).
- **`task add`**: blocks only another **In Progress** TASK (not **Shipped**).
- Legacy statuses (Review, Done, Merged, Planned, …) normalize to **In Progress** or **Shipped** when read.

## 2.0.0 - 2026-06-03

### Breaking

- **TASK lifecycle commands renamed and split:** `task done` removed. Use **`task ship`** (submit: commit, push, PR, Status → Review), **`task merge`** (merge PR into integration), **`task sync`** (integration pull, Status → Done, branch cleanup), **`task release`** (integration → production PR).
- Daily commands: `init`, `task add`, `task ship`, `task merge`, `task sync`, `status`, `llm`. Optional: `task release`.

### Added

- **`vibeops task merge`** — default `gh pr merge` / `glab mr merge` (squash unless `--merge` / `--rebase`); `--dry-run`.
- **`vibeops task release`** — develop → main (or configured branches) release PR + merge; noop when trunk policy.

### Changed

- **`task ship`** replaces `task done`: Review on the task branch at ship; **Done** is derived from merged MR (see Unreleased — sync no longer writes TASK md).
- **`status`** next hints: ship → merge → sync.
- Templates and Cursor rules reference ship / merge / sync (rule file `03-docs-before-ship.mdc`).

## 1.1.3 - 2026-06-03

### Added

- **`vibeops task sync [TASK-NNN]`** — after the MR is merged on the host: `git fetch --prune`, fast-forward the integration branch (e.g. `develop`), delete the local task branch (`-d`, or `-D` with `--force`), and optionally delete the remote task branch (`--no-remote-delete` to skip). Resolves the task branch from the current `task/*` checkout, the latest Done TASK, or an explicit ref.

## 1.1.2 - 2026-06-03

### Fixed

- **`task done` two-phase close:** after push/MR, writes Status Done and Git Context (`doneAt`, MR URL from the prior step), commits closure metadata (`docs(task-nnn): close task metadata`), and pushes again so the remote task branch matches the TASK file instead of leaving governance changes uncommitted locally.

## 1.1.1 - 2026-05-27

### Fixed

- Removed dead `task-merge.ts` (local merge no longer used).
- `task add` checks out integration branch from `origin/<branch>` when only remote exists.
- `task done` sets Status **Done** only after push/MR succeed; skips duplicate PR when URL exists.
- Re-init creates missing integration branch on existing repos.
- `status` shows branch policy and MR/PR URL.

## 1.1.0 - 2026-05-27

### Breaking

- **`task done` no longer merges locally.** It pushes the task branch and opens a **pull/merge request** to the integration branch (`gh` / `glab`). Merge and deploy happen on the host (CI).
- **`init` requires a git remote** (`origin`) unless `--allow-no-remote` (smoke/CI).
- **`.vibeops.json` gains a `git` block** (integration/production branches, host). Re-run `vibeops init` on older projects.

### Added

- **Branch policy at init:** GitFlow lite (`develop` + `main`) or trunk (`main` only); `--git-policy`, `--integration-branch`, `--production-branch`.
- **`task add`** branches from the configured **integration** branch, not arbitrary HEAD.
- **LLM-generated MR/PR** title and body on `task done`; URL stored in TASK **Git Context**.
- **`--no-pr`** on `task done` to push only.

## 1.0.0 - 2026-05-27

### Added

- **`vibeops init --clients`**: choose **cursor**, **claude**, **codex** (≥1 required). Installs core + per-client rules/skills (`CLAUDE.md`, `.agents/skills/`, etc.).
- **Re-init guard**: existing projects prompt before overwriting templates; `docs/tasks/TASK-*.md` are preserved. Use `--yes` for non-interactive re-init.
- **`vibeops llm`**: `connect`, `status`, `use` for task add/done LLM providers.

### Breaking

- **Four commands only:** `init`, `task add`, `task done`, `status`.
- **Removed:** `plan`, `start`, `next`, `rollback`, `notion`, `github`, `task generate`, `task check`, `task prompt`, `task pull`, `agent`, and separate `task status`.
- **Removed Notion:** no `@notionhq/client`, no Notion config in `.vibeops.json`.
- **Single TASK model:** `TASK-NNN-<slug>.md` only (no `TASK-mvp` workflow).
- **`task add`:** if a TASK is In Progress, **guide only** and exit 1 — no auto `task done`.
- **Templates:** no `.vibeops/agents`, workflows, or prompts; slim `docs/project/` set.

### Added

- **`task add`** creates TASK file, task branch, and In Progress status in one step (replaces `start`).
- **`task done`** LLM assist for Result/Test Result and patches to `05-current-state`, `06-decisions`, `03-architecture`, daily log.
- **Unified `status`** briefing without Notion/GitHub sections.
- v3 Cursor rules (3) and optional skills (`plan-task`, `implement-task`).

### Fixed

- Governance stash **pop** after branch switch so new TASK files stay on disk.

## 0.7.22 - 2026-05-16

### Fixed

- **Branch switch after `task add` / `start`**: governance-only stash (`docs/tasks/`, `.vibeops/`) is **restored with `git stash pop`** after `git switch`, so a newly created TASK file is not left off-disk (ENOENT on `updateInlineStatus`).

## 0.7.21 - 2026-05-16

### Added

- **`vibeops task status`** — human briefing (or `--json`) for the active TASK: backlog counts, Goal/Result/Test Result, Git branch alignment, Cursor artifact paths, and the same **next step** hint as `vibeops next` (without the menu).

## 0.7.20 - 2026-05-16

### Changed

- **`vibeops task add`** is **interactive by default** (no required flags):
  - If a TASK is **In Progress**, asks whether to **`vibeops done`** it first (commit + merge + clean).
  - **Just create task** — short prompt, LLM-named `TASK-NNN` file, `start`, branch checkout, **In Progress**.
  - **Create plan using LLM** — Q&A → full TASK + `.vibeops/generated/task-build-TASK-NNN.md` for Cursor.
- CI: `--non-interactive` and optional `--idea`; `--dry-run` for smoke.

## 0.7.19 - 2026-05-16

### Added

- **`vibeops task add --idea "…"`** — writes the next `TASK-NNN-<slug>.md` as a **work-now slice** (links to the current In Progress TASK in Background when present). Does not edit `07-backlog.md`. Optional `--start`, `--parent`, `--phase`, `--dry-run`.

## 0.7.18 - 2026-05-16

### Fixed

- **Branch switch** stashes only **tracked** governance paths; **untracked** `.vibeops/generated/*` uses `stash -u` or is skipped so `git switch` does not fail on “did not match any file(s) known to git”.

## 0.7.17 - 2026-05-16

### Changed

- **`vibeops start`**, **`done`**, **`rollback`** with no task ref: use **TASK-mvp** when present; otherwise the **active / next backlog** TASK (`pickActiveTask`) — legacy projects without `TASK-mvp` no longer require `vibeops plan` first.

## 0.7.16 - 2026-05-16

### Changed

- **`vibeops next`** shows **Prepare git before TASK-NNN** when `start` would fail (dirty app files on `main`, etc.) instead of a failing **Start** loop.
- **`vibeops start`** prints clearer options (`commit`, `stash`, `--allow-dirty`, TASK-009 hint).

## 0.7.15 - 2026-05-16

### Fixed

- **Post-done cleanup** no longer runs `git switch -c` while a **merge is in progress**; auto-resolves `.vibeops/` / docs merge conflicts when possible and prompts `git commit` to finish the merge.

## 0.7.14 - 2026-05-16

### Fixed

- **`vibeops next`**: when Result/Test are filled and only **`.vibeops/` / docs** are dirty, shows **Finish** (`vibeops done`) instead of a stuck **Commit** loop; manual advance to Finish is preserved; Commit hints no longer say `git add -A`.

## 0.7.13 - 2026-05-16

### Fixed

- **`vibeops start`** / branch switch: when only governance paths are dirty (e.g. `.vibeops/state/guide.json`), auto-**stash** them before `git switch` so checkout does not fail.

## 0.7.12 - 2026-05-16

### Fixed

- **`vibeops start`** resumes an **existing** task branch (`git switch`) instead of failing with "Task branch already exists".
- **`vibeops next`** shows **Resume … branch** when the task branch exists but HEAD is elsewhere (e.g. stuck on `chore/vibeops-post-mvp-*`).

## 0.7.11 - 2026-05-16

### Fixed

- **Post-done cleanup** no longer runs `git add -A` on `node_modules/`, `.next/`, etc.; lists excluded paths and suggests `.gitignore`.
- **`runGit`** uses a larger `maxBuffer` and `git commit -q` to avoid `ERR_CHILD_PROCESS_STDIO_MAXBUFFER` on huge commits.
- **`vibeops done`** auto-commit uses the same safe path filter (not `git add -A`).

## 0.7.10 - 2026-05-16

### Fixed

- **`vibeops next`** stays on the current **`task/*` branch** until **`vibeops done`** (merge / Notion) — no longer jumps to the next Planned TASK when the TASK file is already **Done** but the branch is not merged.
- **Close out** step when Status is Done but you are still on the task branch; blocks starting another TASK from the manual Next flow.

## 0.7.9 - 2026-05-16

### Added

- **`vibeops next`** when **Result** / **Test Result** are empty or placeholders: writes **`.vibeops/generated/cursor-implement-<task>.md`** and tells you to **@-mention** that file in Cursor (ready-made implement prompt).

## 0.7.8 - 2026-05-16

### Fixed

- **`vibeops next`** treats `Pending.` / `TBD` / `TODO` in **Result** / **Test Result** as placeholders (no longer jumps to **Finish** right after **start**); **Implement** comes before **Commit** when sections are still empty.
- **`vibeops start`** for backlog TASKs points at the TASK file, not `mvp-build.md`.

## 0.7.7 - 2026-05-16

### Fixed

- **`vibeops start`** (and merge dirty checks) treat **`.vibeops/generated/`** (e.g. `next-task-suggestion.md`, done summaries) and other **`.vibeops/**`** paths like governance docs, so a dirty tree with only VibeOps artifacts no longer blocks starting the next TASK.

## 0.7.6 - 2026-05-16

### Fixed

- **`vibeops next`** no longer pins the guide to a stale `implement` step from `.vibeops/state/guide.json`; it re-detects from TASK + git (e.g. **Review** with Result/Test filled → **Finish** / `vibeops done`).
- **Next** on manual steps: re-checks the repo and offers **`vibeops done`** when ready; menu label distinguishes run vs advance.

## 0.7.5 - 2026-05-16

### Changed

- **`vibeops next`** on existing projects without `TASK-mvp`: picks the active backlog TASK (`in_progress` / `review` / next `planned`) or, when all numbered TASKs are **Done**, shows **Continue after MVP** (last TASK + `last-done-summary.md` / `next-task-suggestion.md`) instead of greenfield “run plan first”.
- **`next`** runnable steps use the resolved TASK id (`vibeops start TASK-017`, `vibeops done TASK-017`) for backlog work.

## 0.7.4 - 2026-05-16

### Changed

- **`vibeops done`** LLM auto-fill and next-task suggestion use the same providers as **`vibeops plan`**: **Codex OAuth** (`~/.codex/auth.json`), **Cursor Agent CLI**, then **OpenAI API key** — not only `OPENAI_API_KEY`.

## 0.7.3 - 2026-05-16

### Changed

- **`vibeops done`** auto-fills **Result** and **Test Result** in the TASK file (from git + optional LLM; placeholders like `(not yet)` are replaced). Use `--refresh-task-sections` to overwrite existing text, `--skip-summary` to skip.

## 0.7.2 - 2026-05-16

### Added

- **`vibeops done`** always writes **`.vibeops/generated/last-done-summary.md`** (plus dated archive under `done-summaries/`): TASK Result/Test Result, git log/stat, file list, patch excerpt, optional LLM narrative (`OPENAI_API_KEY`).
- **`vibeops plan`** and **`vibeops next`** include that summary when starting the next iteration (TASK-mvp + `mvp-build.md` + next-task suggestion).

## 0.7.1 - 2026-05-16

### Added

- **`vibeops done`** now runs **`vibeops notion sync` automatically** when Notion is enabled (`--no-notion-sync` to skip).
- **Post-done follow-up:** if the working tree is still dirty, offers a cleanup branch → commit → merge to `main`; when clean, writes **`.vibeops/generated/next-task-suggestion.md`** via OpenAI (when `OPENAI_API_KEY` is set).

## 0.7.0 - 2026-05-16

### Changed (breaking)

- **CLI surface reduced to the v2 MVP flow:** `init` · `plan` · `start` · `done` · `next` · `status`, plus optional `notion *`, `github *`, and `rollback`.
- **Removed:** `task *`, `agent *`, `plan --apply-planner`, legacy 20-question wizard, multi-TASK `generate` / `pull` / `add`, and agent paste prompts. Implementation is **drag `.vibeops/generated/mvp-build.md` into Cursor** only.
- **`plan`** always writes brief + `TASK-mvp` + `mvp-build.md` (no `--no-mvp`).
- **`next`** guide is MVP-only (start → implement → finish → optional Notion).

### Removed (code)

- `src/commands/task-*.ts`, `src/commands/agent-*.ts`, `src/lib/{plan-apply-planner,prompt-builder,task-generator,task-scaffold,task-prompt,task-pull,task-add-cursor,project-docs,plan-post-apply-setup}.ts`, `src/agent/*`.

## 0.6.0 - 2026-05-16

### Added (v2 MVP workflow — recommended)

- **`vibeops plan`** now writes **`docs/tasks/TASK-mvp-*.md`** and **`.vibeops/generated/mvp-build.md`** (orchestration prompt to **drag into Cursor**). Skip with **`--no-mvp`**.
- Top-level **`vibeops start`** (default **TASK-mvp**) and **`vibeops done`** (Result/Test Result, optional git summary, merge to main, delete task branch).
- **`vibeops status`** / **`vibeops next`** prefer the MVP flow when **TASK-mvp** is active.

### Note

- Legacy **`task *`**, **`--apply-planner`**, and eight-agent paste flows remain for existing projects; new work should use **plan → start → mvp-build.md in Cursor → done → next**.

## 0.5.0 - 2026-05-16

### Added

- **`vibeops next`**: interactive workflow guide for the active TASK — shows current step, your to-dos, suggested commands, and a **Next / Prev** menu with **Yes/No** (↑/↓). Runs `task start`, `task check`, `task done`, **`merge` (push + direct `git merge` into main + branch cleanup by default)**, `task done --finalize`, and `notion sync` when appropriate. Optional **`--merge-via-pr`** uses `gh pr create` + `gh pr merge`. Cursor implementation remains manual. Session history for Prev is in `.vibeops/state/guide.json`. Flags: `--non-interactive`, `--execute`, `--dry-run`, `--allow-dirty`, optional `[taskId]`.

## 0.4.0 - 2026-05-13

### Changed

- **Interactive plan LLM (`questionType`)**: system prompt prefers **`multi`** (checkbox, Space toggles) whenever several options can apply; reserve **`single`** for mutually exclusive choices. **`multi` vs `single` terminal behavior** is spelled out for the model.
- **Plan JSON parsing**: if `questionType` is missing or invalid and **two or more** `options` are present, default to **`multi`** so users get multi-select instead of a hard error or accidental single-only flow.

## 0.3.0 - 2026-05-13

### Changed

- **`vibeops plan` requires `vibeops init`**: exits early if `.vibeops.json` is missing so partial `.vibeops/` trees are not created outside a full VibeOps project.
- **Interactive LLM planning** (default): OpenAI API key, **Codex (ChatGPT OAuth)** via `~/.codex/auth.json`, or **Cursor Agent CLI**; always lists all three providers; live model catalogs (`/v1/models`, Codex `/models` with `client_version`, `agent models`); **`--model`** skips the picker. Codex uses ChatGPT-account models (default **`gpt-5.4`**); **`VIBEOPS_CODEX_CLIENT_VERSION`** / `codex --version` / bundled default for `client_version`.
- **Planning dialogue UX**: terminal **language picker** after model; **one question per turn**; **wrap up early** (`wrap` / `enough` or picker row) → `confirm` only; **go back** on pickers / `back` for text; **rough progress + ETA** line per question; **`confirm` then terminal Yes** before **`done`** ProjectBrief.
- **`--apply-planner`**: second LLM pass from `plan-prompt.md`, parses `<!-- file: docs/... -->` fences, writes **`docs/project/*`** and **`docs/tasks/*`**; interactive **commit → optional `github init` before push → push → Notion sync** prompts; **`--apply-dry-run`**, **`--no-git-commit`**, **`--push`**, **`--no-notion-sync`**; optional **`git init`**, **`notion init`**, same flow as **`vibeops github init`** when setup is missing.
- **LLM protocol / system prompt**: product-first pacing; session rule for wrap-up → `confirm` only.
- **`vibeops task start`**: allows a dirty tree when changes are limited to governance doc paths (`docs/tasks/`, `docs/project/`, `docs/logs/`, `.vibeops/state/`).

## 0.2.0 - 2026-05-12

Public release polish.

- Rename the npm package to `@goodtek/vibeops`. The CLI command is still `vibeops`.
- Publish as a public scoped package (`publishConfig.access = "public"`).
- Rewrite the README for public release: replace the internal walkthrough example with `Acme Automator`, remove internal phase labels, add a Support section (`support@goodtek.xyz`, `hello@goodtek.xyz`), and update the install command to `npm install -g @goodtek/vibeops`.
- Normalize CLI help, command descriptions, and program log/error messages to English so the output is consistent for international users.
- Replace the leftover internal example reference inside `src/types/config.ts` and the planner agent template with a generic project name.

No behavior changes — every command produces the same files and Git/Notion side effects as 0.1.0, only the user-facing text and packaging metadata changed.

## 0.1.0 - 2026-05-11

Initial release candidate.

- Project Bootstrapper: `vibeops init` installs Cursor rules, `AGENTS.md`, agents/prompts/workflows, project docs, and a TASK template into a project; `vibeops status` summarizes installation, tasks, Git, Notion, GitHub, and package state.
- Interactive Planner: `vibeops plan` runs 20 short questions and produces a normalized ProjectBrief plus a Cursor planning prompt.
- Task Generator: `vibeops task generate` builds a Cursor prompt for generating TASK files or, with `--scaffold`, writes placeholder TASK markdown directly.
- Git Task Lifecycle: `task start`, `task prompt`, `task check`, `task done`, and `task rollback` keep one TASK moving through `Planned → In Progress → Review → Done` with dry-run and read-only defaults and explicit rollback confirmation.
- Notion Dashboard Sync: `notion init`, `notion test`, `notion sync`, and `task pull` provide data-source-first discovery and resolution, schema and status-option validation, metadata-only sync, and local TASK skeleton pull.
- GitHub Integration: `github status` and `github init` use the `gh` CLI to connect or create a GitHub repository without storing `GITHUB_TOKEN` and without auto-pushing.
- Init Git Bootstrap: `vibeops init --git --initial-commit` optionally initializes Git and creates the first commit, and `vibeops status` distinguishes unborn / detached / normal HEAD states.
- Packaging: npm package metadata, MIT license, smoke checks, and publish dry-run workflow.
