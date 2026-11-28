import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const gitBin = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
const task = "task/001-fixture";
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.invalid",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};
const fixtures = `
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
const name = path.basename(process.argv[1]);
if (name === 'git') {
  if (args.slice(0, 2).join(' ') === 'worktree remove') {
    fs.appendFileSync(process.env.REMOVAL_LOG, JSON.stringify(args) + '\\n');
    if (process.env.REFUSE_REMOVAL) {
      console.error('fixture: Git refused removal');
      process.exit(1);
    }
  }
  process.exit(spawnSync(process.env.FIXTURE_GIT, args, { stdio: 'inherit' }).status);
}
if (name === 'lsof') {
  if (process.env.IGNORED_FILE_CREATED_DURING_SCAN &&
      path.dirname(process.env.IGNORED_FILE_CREATED_DURING_SCAN) === args.at(-1)) {
    fs.writeFileSync(process.env.IGNORED_FILE_CREATED_DURING_SCAN, 'local data');
  }
  if (process.env.ACTIVE_CHECKOUT === args.at(-1)) {
    console.log('p123');
    process.exit(0);
  }
  if (process.env.INSPECTION_ERROR) console.error('fixture: could not inspect the worktree');
  process.exit(1);
}
const gitlab = name === 'glab';
const stateFile = process.env.HOST_STATE_FILE;
const state = fs.readFileSync(stateFile, 'utf8');
const url = gitlab ? 'https://gitlab.com/example/repo/-/merge_requests/1' : 'https://github.com/example/repo/pull/1';
if (args[0] === '--version') { console.log('fixture'); process.exit(0); }
if (args[0] === 'api') {
  if (args.at(-1).includes('/contents/')) {
    console.error('gh: Not Found (HTTP 404)');
    process.exit(1);
  }
  console.log(JSON.stringify({ total_count: 0, workflow_runs: [] }));
  process.exit(0);
}
if (args[1] === 'list') {
  const filter = gitlab ? (args.includes('-M') ? 'merged' : 'open') : args[args.indexOf('--state') + 1];
  console.log(state === filter ? JSON.stringify([gitlab ? { web_url: url, state } : { url, state }]) : '[]');
  process.exit(0);
}
if (args[1] === 'merge') {
  fs.appendFileSync(process.env.MERGE_LOG, JSON.stringify(args) + '\\n');
  if (process.env.MERGE_OUTCOME === 'failed') {
    console.error('fixture: merge refused');
    process.exit(1);
  }
  if (process.env.MERGE_OUTCOME !== 'queued') fs.writeFileSync(stateFile, 'merged');
  process.exit(0);
}
if (args[1] === 'view') {
  const timestamp = state === 'merged' ? '2026-11-29T00:00:00Z' : null;
  const head = state === 'merged' && process.env.MERGED_HEAD ? process.env.MERGED_HEAD : process.env.HOST_HEAD;
  const source = process.env.HOST_SOURCE;
  const base = process.env.HOST_BASE;
  const result = gitlab
    ? { state, merged_at: timestamp, sha: head, source_branch: source, target_branch: base,
        source_project_id: 1, target_project_id: 1, detailed_merge_status: 'mergeable', head_pipeline: { status: 'success' } }
    : { state, mergedAt: timestamp, headRefOid: head, headRefName: source, baseRefName: base, isCrossRepository: Boolean(process.env.FORK_REQUEST), mergeable: 'MERGEABLE', statusCheckRollup: [] };
  console.log(JSON.stringify(result));
  process.exit(0);
}
process.exit(2);
`;

function git(cwd, ...args) {
  return execFileSync(gitBin, args, { cwd, env, encoding: "utf8" }).trim();
}

function fixture(t, { host = "github", primary = false, state = "open" } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "vibeops-merge-worktree-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, "repo");
  const linked = join(dir, "checkout with spaces");
  const tools = join(dir, "bin");
  const remote = join(dir, "origin.git");
  mkdirSync(tools);
  for (const name of ["git", "gh", "glab", "lsof"]) {
    writeFileSync(join(tools, name), "#!/usr/bin/env node\n" + fixtures, { mode: 0o755 });
  }

  git(dir, "init", "-q", "--bare", remote);
  git(dir, "init", "-q", "-b", "develop", repo);
  git(repo, "remote", "add", "origin", remote);
  writeFileSync(join(repo, ".gitignore"), "local-cache\n");
  writeFileSync(join(repo, "tracked"), "base\n");
  writeFileSync(join(repo, ".vibeops.json"), JSON.stringify({
    name: "fixture",
    schemaVersion: 1,
    vibeopsVersion: "3.1.0",
    createdAt: "2026-11-29T00:00:00Z",
    git: { remote: "origin", host, integrationBranch: "develop", productionBranch: "main" },
    merge: { allowNoChecks: true, waitTimeoutSeconds: 5, pollIntervalSeconds: 1 },
  }));
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "base");
  git(repo, "push", "-q", "origin", "develop");
  const base = git(repo, "rev-parse", "HEAD");
  const checkout = primary ? repo : linked;
  if (primary) git(repo, "switch", "-qc", task);
  else git(repo, "worktree", "add", "-qb", task, linked, "develop");
  mkdirSync(join(checkout, "docs", "tasks"), { recursive: true });
  writeFileSync(join(checkout, "docs", "tasks", "TASK-001-fixture.md"), [
    "# TASK-001: fixture", "", "## Status", "", "Shipped", "", "## Git Context", "",
    "- Base Branch: `develop`", `- Base Commit: \`${base}\``, `- Task Branch: \`${task}\``,
    "- Started At: `2026-11-29T00:00:00Z`",
    "- Merge Request: https://github.com/example/repo/pull/1", "",
  ].join("\n"));
  writeFileSync(join(checkout, "tracked"), "published\n");
  git(checkout, "add", "-A");
  git(checkout, "commit", "-qm", "task");
  const head = git(checkout, "rev-parse", "HEAD");
  git(checkout, "push", "-q", "origin", task);

  const stateFile = join(dir, "state");
  const removalLog = join(dir, "remove");
  const mergeLog = join(dir, "merge");
  writeFileSync(stateFile, state);
  const cliEnv = {
    ...env,
    PATH: `${tools}:${env.PATH}`,
    FIXTURE_GIT: gitBin,
    HOST_STATE_FILE: stateFile,
    HOST_HEAD: head,
    HOST_SOURCE: task,
    HOST_BASE: "develop",
    REMOVAL_LOG: removalLog,
    MERGE_LOG: mergeLog,
  };

  return {
    checkout, dir, repo, head, base,
    merge({ args = [], cwd = repo, overrides = {} } = {}) {
      const run = spawnSync(process.execPath, [cli, "task", "merge", "TASK-001", ...args], {
        cwd, env: { ...cliEnv, ...overrides }, encoding: "utf8", timeout: 15_000,
      });
      assert.ifError(run.error);
      return { code: run.status, output: run.stdout + run.stderr };
    },
    removals() {
      return existsSync(removalLog) ? readFileSync(removalLog, "utf8").trim().split("\n").map(JSON.parse) : [];
    },
    merges() {
      return existsSync(mergeLog) ? readFileSync(mergeLog, "utf8").trim().split("\n").map(JSON.parse) : [];
    },
  };
}

for (const [host, args, flag] of [
  ["github", [], "--squash"],
  ["gitlab", ["--merge"], null],
]) {
  test(`${host} confirms the merge and removes only the matching linked checkout`, (t) => {
    const f = fixture(t, { host });
    const unrelated = join(f.dir, "unrelated");
    git(f.repo, "worktree", "add", "-qb", "task/002-unrelated", unrelated, "develop");
    const result = f.merge({ args });
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /Removed worktree/);
    assert.equal(existsSync(f.checkout), false);
    assert.equal(existsSync(unrelated), true);
    assert.equal(git(f.repo, "rev-parse", task), f.head);
    // The fake host does not change the base. Cleanup therefore cannot rely on ancestry,
    // which would also fail for a real squash merge.
    assert.equal(git(f.repo, "rev-parse", "develop"), f.base);
    assert.deepEqual(f.removals(), [["worktree", "remove", "--", f.checkout]]);
    assert.equal(f.merges().length, 1);
    if (flag) assert.ok(f.merges()[0].includes(flag));
  });
}

test("verified already-merged requests can clean up a kept worktree on retry", (t) => {
  const f = fixture(t, { state: "merged" });
  const kept = f.merge({ cwd: f.checkout });
  assert.equal(kept.code, 0, kept.output);
  assert.match(kept.output, /the invoking checkout/);
  const removed = f.merge();
  assert.equal(removed.code, 0, removed.output);
  assert.match(removed.output, /Removed worktree/);
  assert.equal(f.merges().length, 0);
});

test("primary checkout is kept even when it has the merged TASK branch", (t) => {
  const f = fixture(t, { primary: true, state: "merged" });
  const result = f.merge();
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /the primary checkout/);
  assert.deepEqual(f.removals(), []);
});

for (const [label, setup, pattern] of [
  ["locked", (f) => git(f.repo, "worktree", "lock", f.checkout), /worktree is locked/],
  ["active", (f) => ({ ACTIVE_CHECKOUT: f.checkout }), /running process/],
  ["activity unknown", () => ({ INSPECTION_ERROR: "1" }), /could not check for running processes/],
  ["modified", (f) => appendFileSync(join(f.checkout, "tracked"), "local\n"), /modified, staged/],
  ["staged", (f) => {
    appendFileSync(join(f.checkout, "tracked"), "staged\n");
    git(f.checkout, "add", "tracked");
  }, /modified, staged/],
  ["untracked", (f) => writeFileSync(join(f.checkout, "untracked"), "local\n"), /untracked or ignored/],
  ["ignored", (f) => writeFileSync(join(f.checkout, "local-cache"), "local\n"), /untracked or ignored/],
  ["assume unchanged", (f) => {
    git(f.checkout, "update-index", "--assume-unchanged", "tracked");
    appendFileSync(join(f.checkout, "tracked"), "hidden\n");
  }, /index hides paths/],
  ["local head", (f) => git(f.checkout, "commit", "--allow-empty", "-qm", "local"), /local HEAD differs/],
  ["merge state", (f) => {
    const dir = git(f.checkout, "rev-parse", "--absolute-git-dir");
    writeFileSync(join(dir, "MERGE_HEAD"), f.base + "\n");
  }, /in-progress Git operation/],
  ["private reflog", (f) => {
    git(f.checkout, "commit", "--allow-empty", "-qm", "local");
    git(f.checkout, "reset", "--hard", f.head);
  }, /checkout-local Git history/],
  ["wrong source", () => ({ HOST_SOURCE: "task/002-unrelated" }), /did not confirm the matching/],
  ["fork request", () => ({ FORK_REQUEST: "1" }), /did not confirm the matching/],
  ["wrong base", (f) => ({ HOST_BASE: f.base }), /did not confirm the matching/],
  ["ambiguous source SHA", (f) => ({ HOST_HEAD: f.head.slice(0, 7) }), /did not confirm the matching/],
]) {
  test(`keeps a worktree with ${label} and reports the reason and path`, (t) => {
    const f = fixture(t, { state: "merged" });
    const overrides = setup(f);
    const result = f.merge({ overrides });
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, pattern);
    assert.ok(result.output.includes(f.checkout), result.output);
    assert.equal(existsSync(f.checkout), true);
    assert.deepEqual(f.removals(), []);
  });
}

test("keeps success when Git refuses a non-forced removal", (t) => {
  const f = fixture(t, { state: "merged" });
  const result = f.merge({ overrides: { REFUSE_REMOVAL: "1" } });
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /Git refused removal/);
  assert.equal(existsSync(f.checkout), true);
  assert.deepEqual(f.removals(), [["worktree", "remove", "--", f.checkout]]);
});

test("keeps ignored local data created during activity inspection", (t) => {
  const f = fixture(t, { state: "merged" });
  const ignored = join(f.checkout, "local-cache");
  const result = f.merge({ overrides: { IGNORED_FILE_CREATED_DURING_SCAN: ignored } });
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /untracked or ignored/);
  assert.equal(readFileSync(ignored, "utf8"), "local data");
  assert.deepEqual(f.removals(), []);
});

test("keeps the checkout when merged host details disagree with the pinned head", (t) => {
  const f = fixture(t);
  git(f.checkout, "reset", "--hard", f.base);
  // Keep the TASK file in the primary checkout so the CLI can resolve the request.
  git(f.repo, "restore", "--source", f.head, "--worktree", "docs/tasks/TASK-001-fixture.md");
  const result = f.merge({ overrides: { MERGED_HEAD: f.base } });
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /did not confirm the matching/);
  assert.deepEqual(f.removals(), []);
});

for (const outcome of ["queued", "failed", "closed", "dry-run"]) {
  test(`${outcome} merge leaves the worktree untouched`, (t) => {
    const f = fixture(t, { state: outcome === "closed" ? "closed" : "open" });
    const result = f.merge({
      args: outcome === "dry-run" ? ["--dry-run"] : [],
      overrides: { MERGE_OUTCOME: outcome },
    });
    assert.equal(result.code, outcome === "dry-run" ? 0 : 1, result.output);
    assert.equal(existsSync(f.checkout), true);
    assert.deepEqual(f.removals(), []);
  });
}
