import { execFile } from "node:child_process";
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import { currentWorktreeRoot, listWorktrees, type WorktreeEntry } from "./git-worktree.js";
import { runGit } from "./git.js";
import { log } from "./logger.js";
import type { MergeRequestDetails } from "./pr-create.js";
import { withTaskLock } from "./task-lock.js";
import type { GitContext } from "../types/task.js";

const exec = promisify(execFile);
const objectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const basicMetadata = new Set(["HEAD", "ORIG_HEAD", "commondir", "gitdir", "index", "logs", "refs", "COMMIT_EDITMSG"]);

function contains(parent: string, path: string): boolean {
  const child = relative(parent, path);
  return child !== ".." && !child.startsWith(".." + sep) && !isAbsolute(child);
}

/** An empty lsof selection exits 1 with no output. Any diagnostic means the scan is incomplete. */
async function activityReason(path: string): Promise<string | null> {
  try {
    // lsof's default budget for potentially blocking system calls (-S) is 15 s.
    const { stdout, stderr } = await exec("lsof", ["-nP", "-Fp", "+D", path], {
      timeout: 15_000,
      maxBuffer: 256 * 1024,
    });
    if (stdout.startsWith("p")) return "a running process is using the worktree";
    if (!stdout && !stderr) return null;
  } catch (error) {
    const result = error as { code?: number; stdout?: string; stderr?: string };
    if (result.code === 1 && result.stdout === "" && result.stderr === "") return null;
  }
  return "could not check for running processes with lsof";
}

async function optionalText(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

async function directoryHasEntries(path: string, allowed: ReadonlySet<string>): Promise<boolean> {
  try {
    const items = await readdir(path, { withFileTypes: true });
    return items.some((item) => !allowed.has(item.name) || item.isSymbolicLink());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** Removing a worktree also removes its private Git metadata. */
async function localMetadataReason(path: string, gitDir: string, head: string): Promise<string | null> {
  if (
    (await directoryHasEntries(gitDir, basicMetadata)) ||
    (await directoryHasEntries(join(gitDir, "logs"), new Set(["HEAD"]))) ||
    (await directoryHasEntries(join(gitDir, "refs"), new Set()))
  ) {
    return "contains an in-progress Git operation or checkout-local Git data";
  }

  const entries = await optionalText(join(gitDir, "logs", "HEAD"));
  const commits = new Set<string>();
  for (const entry of entries.split("\n").filter(Boolean)) {
    const [previous, next] = entry.split(" ", 2);
    if (!previous || !next || !objectId.test(previous) || !objectId.test(next)) {
      return "could not read the checkout's HEAD history";
    }
    commits.add(previous);
    commits.add(next);
  }
  const originalHead = (await optionalText(join(gitDir, "ORIG_HEAD"))).trim();
  if (originalHead) commits.add(originalHead);
  if ([...commits].some((commit) => !objectId.test(commit))) {
    return "could not read the checkout's original HEAD";
  }
  const nonzero = [...commits].filter((commit) => !/^0+$/.test(commit));
  // Shared branches, tags and remote refs survive a worktree removal; HEAD's
  // private reflog and original head do not. Keep any otherwise unreachable commit.
  if (nonzero.length > 0) {
    const { stdout } = await runGit(path, [
      "rev-list", "--max-count=1", ...nonzero, "--not", head, "--branches", "--tags", "--remotes",
    ]);
    if (stdout) return "contains commits kept only by checkout-local Git history";
  }
  return null;
}

async function removalBlocker(
  cwd: string,
  ctx: GitContext,
  request: MergeRequestDetails,
  pinnedHead: string | null,
  candidate: WorktreeEntry,
  worktrees: WorktreeEntry[],
): Promise<string | null> {
  if (candidate === worktrees[0] || candidate.bare) return "the primary checkout";
  if (candidate.locked) return "the worktree is locked";
  if (candidate.prunable || candidate.detached) return "the worktree registration is incomplete";
  if (
    request.state !== "merged" || !request.mergedAt || !Number.isFinite(Date.parse(request.mergedAt)) ||
    request.headBranch !== ctx.taskBranch || request.baseBranch !== ctx.baseBranch ||
    request.crossRepository !== false ||
    typeof request.headSha !== "string" || !objectId.test(request.headSha) ||
    (pinnedHead !== null && pinnedHead !== request.headSha)
  ) return "the host did not confirm the matching merged branches and source commit";
  if (candidate.head !== request.headSha) return "the local HEAD differs from the merged source commit";

  const path = await realpath(candidate.path);
  if (contains(path, await currentWorktreeRoot(cwd)) || contains(path, await realpath(process.cwd()))) {
    return "the invoking checkout";
  }
  if (worktrees.some((other) => other !== candidate && contains(path, resolve(other.path)))) {
    return "contains another registered worktree";
  }

  const { stdout: localVariables } = await runGit(cwd, ["rev-parse", "--local-env-vars"]);
  if (localVariables.split("\n").some((name) => process.env[name] !== undefined)) {
    return "Git environment overrides prevent safe inspection";
  }

  const { stdout: adminPath } = await runGit(path, ["rev-parse", "--absolute-git-dir"]);
  const gitDir = await realpath(adminPath.replace(/\r?\n$/, ""));
  const { stdout: commonPath } = await runGit(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const commonDir = await realpath(commonPath.replace(/\r?\n$/, ""));
  const dotGit = join(path, ".git");
  const backlink = (await readFile(join(gitDir, "gitdir"), "utf8")).replace(/\r?\n$/, "");
  if (
    dirname(gitDir) !== join(commonDir, "worktrees") ||
    (await currentWorktreeRoot(path)) !== path ||
    !(await lstat(dotGit)).isFile() ||
    (await realpath(resolve(gitDir, backlink))) !== dotGit
  ) return "the registered checkout and Git directory do not match";

  const activity = (await activityReason(gitDir)) ?? (await activityReason(path));
  if (activity !== null) return activity;

  const current = (await listWorktrees(cwd, { nul: true })).find((entry) => entry.path === candidate.path);
  if (!current || current.locked || current.prunable || current.branch !== candidate.branch || current.head !== candidate.head) {
    return "the checkout changed during inspection";
  }

  const { stdout: indexFlags } = await runGit(path, ["ls-files", "-v", "-z"]);
  if (indexFlags.split("\0").some((entry) => /^[Sa-z] /.test(entry))) {
    return "the index hides paths from normal status checks";
  }
  const { stdout: resolveUndo } = await runGit(path, ["ls-files", "--resolve-undo", "-z"]);
  if (resolveUndo) return "contains Git index conflict recovery data";

  const metadata = await localMetadataReason(path, gitDir, request.headSha);
  if (metadata !== null) return metadata;

  // Git's non-forced removal checks for changes itself but permits ignored
  // files. Check those too, after the slower activity and metadata inspection.
  const { stdout: status, stderr } = await runGit(path, [
    "--no-optional-locks", "-c", "core.fsmonitor=false",
    "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored", "--ignore-submodules=none",
  ]);
  if (stderr) return "could not reliably read worktree status";
  return status ? "contains modified, staged, untracked or ignored files" : null;
}

/** Best-effort cleanup after the host confirms a merge. The task branch stays in place. */
export async function cleanupMergedTaskWorktree(
  cwd: string,
  ctx: GitContext,
  request: MergeRequestDetails,
  pinnedHead: string | null,
): Promise<void> {
  let path: string | undefined;
  let attempted = false;
  let initialCandidates: WorktreeEntry[] = [];
  const matchesTask = (entry: WorktreeEntry): boolean => entry.branch === ctx.taskBranch;
  const keep = (reason: string): void => {
    log.warn(path === undefined ? `Worktree cleanup skipped: ${reason}` : `Kept worktree ${path}: ${reason}.`);
  };
  try {
    initialCandidates = (await listWorktrees(cwd, { nul: true })).filter(matchesTask);
    if (initialCandidates.length === 0) return;
    // Resolve the candidate inside the same lifecycle lock used by add/sync/del.
    await withTaskLock(cwd, "task merge worktree cleanup", async () => {
      const worktrees = await listWorktrees(cwd, { nul: true });
      const candidates = worktrees.filter(matchesTask);
      if (candidates.length > 1) {
        for (const candidate of candidates) {
          path = candidate.path;
          keep("the TASK branch has multiple registered checkouts");
        }
        return;
      }
      const candidate = candidates[0];
      if (candidate === undefined) return;
      path = candidate.path;
      const blocker = await removalBlocker(cwd, ctx, request, pinnedHead, candidate, worktrees);
      if (blocker !== null) {
        keep(blocker);
        return;
      }
      attempted = true;
      await runGit(cwd, ["worktree", "remove", "--", path]);
      log.ok(`Removed worktree ${path}.`);
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message.trim() : String(error);
    if (attempted) {
      log.warn(`Worktree cleanup could not be completed for ${path}: ${reason}`);
      return;
    }
    if (path === undefined && initialCandidates.length > 0) {
      for (const candidate of initialCandidates) {
        path = candidate.path;
        keep(reason);
      }
      return;
    }
    keep(reason);
  }
}
