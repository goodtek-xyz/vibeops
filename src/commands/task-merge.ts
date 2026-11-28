import { resolve } from "node:path";

import { GitConfigError, requireGitConfig } from "../lib/git-config.js";
import { MergeConfigError, mergeGateTiming, readMergeConfig } from "../lib/merge-config.js";
import { formatHostCliHint, formatHostCliMissingMessage } from "../lib/git-host-cli.js";
import { detectGitHost, mergeRequestLabel } from "../lib/git-host.js";
import { listWorktrees } from "../lib/git-worktree.js";
import { gitRemoteUrl } from "../lib/git.js";
import { bold, cyan, dim, log } from "../lib/logger.js";
import { projectPaths } from "../lib/paths.js";
import { taskNotFoundMessage } from "../lib/resolve-task.js";
import {
  getMergeRequestDetails,
  MergeGateError,
  mergeMergeRequest,
  probeMergeRequestCli,
  type MergeRequestMergeMethod,
} from "../lib/pr-create.js";
import { cleanupMergedTaskWorktree } from "../lib/task-merge-worktree.js";
import { assertMergeRequestMerged } from "../lib/task-merge-verify.js";
import { relPath } from "../lib/task-context.js";
import { resolveLifecycleTarget } from "../lib/task-lifecycle-target.js";
import { resolveTaskMergeRequestLifecycle } from "../lib/task-effective-status.js";
import { readGitContext } from "../lib/task.js";

export interface TaskMergeCommandOptions {
  dryRun?: boolean;
  cwd?: string;
  /** Use merge commit (default is squash). */
  merge?: boolean;
  rebase?: boolean;
}

function resolveMergeMethod(opts: TaskMergeCommandOptions): MergeRequestMergeMethod {
  if (opts.rebase === true) return "rebase";
  if (opts.merge === true) return "merge";
  return "squash";
}

function mergeFailureHint(error: unknown): string {
  if (error instanceof MergeGateError) {
    if (error.problems.some((p) => p.startsWith("stale base:"))) {
      return "Not merged. Bring the task branch up to date with its base (see above), push, wait for CI, then rerun `vibeops task merge`.";
    }
    return "Not merged. Fix the failing checks (re-run `vibeops task ship` to push a fix and re-run CI), then rerun `vibeops task merge`.";
  }
  return "Merge in the host UI if branch protection blocks CLI merge.";
}

export async function taskMergeCommand(
  taskRef: string | undefined,
  options: TaskMergeCommandOptions = {},
): Promise<void> {
  const cwd = resolve(options.cwd ?? process.cwd());
  const dryRun = options.dryRun === true;
  const paths = projectPaths(cwd);

  let gitCfg;
  try {
    gitCfg = await requireGitConfig(cwd);
  } catch (e) {
    if (e instanceof GitConfigError) {
      log.error(e.message);
      process.exitCode = 1;
      return;
    }
    throw e;
  }

  let mergeCfg;
  try {
    mergeCfg = await readMergeConfig(cwd);
  } catch (e) {
    if (e instanceof MergeConfigError) {
      log.error(e.message);
      process.exitCode = 1;
      return;
    }
    throw e;
  }
  const requiredChecks = mergeCfg.requiredChecks;
  const gate = { ...mergeGateTiming(mergeCfg), allowNoChecks: mergeCfg.allowNoChecks };

  let target = await resolveLifecycleTarget(paths, cwd, taskRef);
  const taskFileInCheckout = target !== null;
  if (target === null && taskRef?.trim()) {
    // Before merge, the new TASK file may only exist in its own checkout.
    const matches = [];
    try {
      for (const worktree of await listWorktrees(cwd, { nul: true })) {
        if (!worktree.branch?.startsWith("task/") || worktree.prunable) continue;
        const linked = await resolveLifecycleTarget(projectPaths(worktree.path), worktree.path, taskRef);
        if (linked?.taskBranch === worktree.branch) matches.push(linked);
      }
    } catch {
      // An unavailable worktree registry leaves the normal TASK lookup result.
    }
    if (matches.length === 1) target = matches[0]!;
  }
  if (target === null) {
    if (taskRef?.trim()) {
      log.error(taskNotFoundMessage(taskRef));
    } else {
      log.error(
        "No TASK to merge. Pass TASK-NNN, checkout a task/* branch, or run task ship first.",
      );
    }
    process.exitCode = 1;
    return;
  }

  const ctx = await readGitContext(target.taskFile);
  if (ctx === null) {
    log.error("No Git Context on TASK — run task add first.");
    process.exitCode = 1;
    return;
  }
  const resolvedMr = dryRun
    ? null
    : await resolveTaskMergeRequestLifecycle(cwd, target.taskFile);

  if (!dryRun && !resolvedMr?.url) {
    log.error(
      `No MR/PR for ${ctx.taskBranch} → ${ctx.baseBranch}. Run task ship first.`,
    );
    process.exitCode = 1;
    return;
  }

  const mergeRequestUrl =
    resolvedMr?.url ??
    `(dry-run: would resolve open MR for ${ctx.taskBranch} → ${ctx.baseBranch})`;

  const remoteUrl = await gitRemoteUrl(cwd, gitCfg.remote);
  const host =
    resolvedMr?.host ??
    (remoteUrl !== null && detectGitHost(remoteUrl, gitCfg.gitlabUrl) !== null
      ? detectGitHost(remoteUrl, gitCfg.gitlabUrl)!
      : gitCfg.host);

  const method = resolveMergeMethod(options);
  const label = mergeRequestLabel(host);

  log.info(bold(`vibeops task merge ${target.taskId}`));
  log.info(`  ${dim("file")}       ${relPath(cwd, target.taskFile)}`);
  log.info(`  ${dim("MR/PR")}      ${mergeRequestUrl}`);
  log.info(`  ${dim("target")}     ${ctx.baseBranch} (${gitCfg.integrationBranch})`);
  log.info(`  ${dim("method")}     ${method}`);
  log.info(
    `  ${dim("gate")}       waits until every check on the head commit is green${
      requiredChecks.length > 0 ? ` + required: ${requiredChecks.join(", ")}` : ""
    }${mergeCfg.allowNoChecks ? dim(" (allowNoChecks: true)") : ""}`,
  );
  log.blank();

  if (dryRun) {
    await mergeMergeRequest({
      cwd,
      host,
      url: mergeRequestUrl,
      method,
      requiredChecks,
      gate,
      requireBaseInHead: {
        remote: gitCfg.remote,
        baseBranch: ctx.baseBranch,
        updateBranch: mergeCfg.updateBranch,
      },
      dryRun: true,
    });
    log.info("would inspect the linked TASK worktree after a confirmed merge");
    log.blank();
    log.info(`Next: ${cyan("vibeops task sync")}`);
    return;
  }

  const request = await getMergeRequestDetails(cwd, host, mergeRequestUrl);
  if (request?.state === "merged") {
    log.ok(`${label} already merged.`);
    await cleanupMergedTaskWorktree(cwd, ctx, request, null);
  } else if (request?.state === "closed" || (request === null && resolvedMr?.state === "closed")) {
    log.warn(`${label} is closed but not merged — resolve manually.`);
    process.exitCode = 1;
    return;
  } else {
    if (request?.state === "open") {
      const cliOk = await probeMergeRequestCli(host);
      if (!cliOk) {
        log.error(formatHostCliMissingMessage(host, `merge the ${label}`));
        for (const line of formatHostCliHint(host, gitCfg.gitlabUrl)) {
          log.info(dim(`  ${line}`));
        }
        log.info(dim("Or merge in the host UI, then task sync."));
        process.exitCode = 1;
        return;
      }
    } else {
      log.warn(`Could not read ${label} state — attempting merge anyway.`);
    }

    try {
      const pinnedHead = await mergeMergeRequest({
        cwd,
        host,
        url: mergeRequestUrl,
        method,
        waitForCi: true,
        requiredChecks,
        gate,
        requireBaseInHead: {
          remote: gitCfg.remote,
          baseBranch: ctx.baseBranch,
          updateBranch: mergeCfg.updateBranch,
        },
      });
      const verified = await assertMergeRequestMerged({
        cwd,
        host,
        url: mergeRequestUrl,
        integrationBranch: ctx.baseBranch,
      });
      if (!verified.ok) {
        log.error(verified.message);
        process.exitCode = 1;
        return;
      }
      log.ok(`${label} merged into ${ctx.baseBranch}.`);
      await cleanupMergedTaskWorktree(cwd, ctx, verified.details, pinnedHead);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log.error(`Merge failed: ${msg}`);
      log.info(dim(mergeFailureHint(e)));
      process.exitCode = 1;
      return;
    }
  }

  log.blank();
  log.info(taskFileInCheckout
    ? `Next: ${cyan("vibeops task sync")}`
    : `After updating the integration checkout, run ${cyan(`vibeops task sync ${target.taskId}`)}.`);
}
