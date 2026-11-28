import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { mergeRequestLabel } from "./git-host.js";
import {
  classifyRollup,
  evaluateCheckGate,
  withoutDynamicChecks,
  formatCheckGateProblems,
  type ClassifiedCheck,
  type RawRollupItem,
} from "./check-rollup.js";
import {
  isMergeRequestReadyToMerge,
  isPipelineActive,
  pipelineGateState,
  pipelineStatusFromHost,
  type MergeRequestReadiness,
  type PipelineStatus,
} from "./merge-request-readiness.js";
import {
  evaluateActionsRuns,
  isDynamicRun,
  listExpectedPullRequestWorkflows,
  listWorkflowRunsForSha,
  parseGitHubPullUrl,
  type ActionsGateResult,
  type ExpectedWorkflow,
} from "./github-actions-gate.js";
import { dim, log } from "./logger.js";
import { checkBaseInHead } from "./merge-base-freshness.js";
import { MERGE_GATE_DEFAULTS, mergeGateTiming } from "./merge-config.js";
import type { GitHost } from "../types/config.js";

const execFileAsync = promisify(execFile);

export interface CreateMergeRequestOptions {
  readonly cwd: string;
  readonly host: GitHost;
  readonly baseBranch: string;
  readonly headBranch: string;
  readonly title: string;
  readonly body: string;
  readonly dryRun?: boolean;
}

export interface CreateMergeRequestResult {
  readonly url: string;
}

async function ghPrCreate(opts: CreateMergeRequestOptions): Promise<string> {
  const { stdout } = await execFileAsync(
    "gh",
    [
      "pr",
      "create",
      "--base",
      opts.baseBranch,
      "--head",
      opts.headBranch,
      "--title",
      opts.title,
      "--body",
      opts.body,
    ],
    { cwd: opts.cwd, maxBuffer: 4 * 1024 * 1024 },
  );
  const line = stdout.trim().split("\n").pop()?.trim();
  if (line && line.startsWith("http")) return line;
  throw new Error("gh pr create did not return a URL.");
}

async function glabMrCreate(opts: CreateMergeRequestOptions): Promise<string> {
  const { stdout } = await execFileAsync(
    "glab",
    [
      "mr",
      "create",
      "--target-branch",
      opts.baseBranch,
      "--source-branch",
      opts.headBranch,
      "--title",
      opts.title,
      "--description",
      opts.body,
    ],
    { cwd: opts.cwd, maxBuffer: 4 * 1024 * 1024 },
  );
  const line = stdout.trim().split("\n").pop()?.trim();
  if (line && (line.startsWith("http") || line.includes("merge_requests"))) return line;
  const match = stdout.match(/https?:\/\/[^\s]+/);
  if (match) return match[0]!;
  throw new Error("glab mr create did not return a URL.");
}

export async function createMergeRequest(
  opts: CreateMergeRequestOptions,
): Promise<CreateMergeRequestResult> {
  const label = mergeRequestLabel(opts.host);
  if (opts.dryRun) {
    log.info(`would create ${label}: ${opts.headBranch} → ${opts.baseBranch}`);
    return { url: `(dry-run ${label})` };
  }

  const url =
    opts.host === "gitlab" ? await glabMrCreate(opts) : await ghPrCreate(opts);
  return { url };
}

export async function probeMergeRequestCli(host: GitHost): Promise<boolean> {
  try {
    if (host === "gitlab") {
      await execFileAsync("glab", ["--version"], { maxBuffer: 1024 });
      return true;
    }
    await execFileAsync("gh", ["--version"], { maxBuffer: 1024 });
    return true;
  } catch {
    return false;
  }
}

export type MergeRequestMergeMethod = "merge" | "squash" | "rebase";

export type MergeRequestState = "merged" | "open" | "closed" | "unknown";

export interface MergeRequestDetails {
  readonly state: MergeRequestState;
  readonly mergedAt: string | null;
  readonly mergeCommitSha: string | null;
  readonly squashCommitSha: string | null;
  readonly mergeStatus: string | null;
  readonly detailedMergeStatus: string | null;
  readonly pipelineStatus: PipelineStatus;
  readonly hasConflicts: boolean | null;
  /** GitHub: classified `statusCheckRollup` items. GitLab: `null` (head pipeline only). */
  readonly checks: readonly ClassifiedCheck[] | null;
  /** Head commit SHA (GitHub `headRefOid`, GitLab `sha`), used to pin the merge. */
  readonly headSha: string | null;
  /** Target branch (GitHub `baseRefName`, GitLab `target_branch`), when reported. */
  readonly baseBranch: string | null;
  /** Source branch (GitHub `headRefName`, GitLab `source_branch`). */
  readonly headBranch: string | null;
  /** Reports when the request comes from another repository. */
  readonly crossRepository: boolean | null;
}

export type { MergeRequestReadiness, PipelineStatus };
export { isMergeRequestReadyToMerge, isPipelineActive };

export type MergeRequestListState = "open" | "merged" | "closed" | "all";

export interface FindMergeRequestByBranchesOptions {
  readonly cwd: string;
  readonly host: GitHost;
  readonly headBranch: string;
  readonly baseBranch: string;
  readonly state?: MergeRequestListState;
}

export interface MergeRequestRef {
  readonly url: string;
  readonly state: MergeRequestState;
}

function normalizeGhMergeRequestState(raw: string): MergeRequestState {
  const state = raw.trim().toUpperCase();
  if (state === "MERGED") return "merged";
  if (state === "OPEN") return "open";
  if (state === "CLOSED") return "closed";
  return "unknown";
}

function normalizeGlabMergeRequestState(raw: string): MergeRequestState {
  const state = raw.trim().toLowerCase();
  if (state === "merged") return "merged";
  if (state === "opened" || state === "open") return "open";
  if (state === "closed") return "closed";
  return "unknown";
}

async function ghFindMergeRequestByBranches(
  opts: FindMergeRequestByBranchesOptions,
): Promise<MergeRequestRef | null> {
  const state = opts.state ?? "open";
  const { stdout } = await execFileAsync(
    "gh",
    [
      "pr",
      "list",
      "--head",
      opts.headBranch,
      "--base",
      opts.baseBranch,
      "--state",
      state,
      "--limit",
      "1",
      "--json",
      "url,state",
    ],
    { cwd: opts.cwd, maxBuffer: 1024 * 1024 },
  );
  const trimmed = stdout.trim();
  if (trimmed.length === 0 || trimmed === "[]") return null;
  const rows = JSON.parse(trimmed) as Array<{ url?: string; state?: string }>;
  const row = rows[0];
  if (row?.url === undefined || row.url.length === 0) return null;
  return {
    url: row.url,
    state: normalizeGhMergeRequestState(row.state ?? ""),
  };
}

async function glabFindMergeRequestByBranches(
  opts: FindMergeRequestByBranchesOptions,
): Promise<MergeRequestRef | null> {
  const state = opts.state ?? "open";
  const args = [
    "mr",
    "list",
    "--source-branch",
    opts.headBranch,
    "--target-branch",
    opts.baseBranch,
    "-F",
    "json",
    "-P",
    "1",
  ];
  if (state === "merged") {
    args.push("-M");
  } else if (state === "closed") {
    args.push("-c");
  } else if (state === "all") {
    args.push("-A");
  }

  const { stdout } = await execFileAsync("glab", args, {
    cwd: opts.cwd,
    maxBuffer: 1024 * 1024,
  });
  const trimmed = stdout.trim();
  if (trimmed.length === 0 || trimmed === "[]") return null;
  const rows = JSON.parse(trimmed) as Array<{ web_url?: string; state?: string }>;
  const row = rows[0];
  const url = row?.web_url?.trim();
  if (url === undefined || url.length === 0) return null;
  return {
    url,
    state: normalizeGlabMergeRequestState(row.state ?? ""),
  };
}

/** Resolve MR/PR by `(headBranch, baseBranch)` — source of truth for ship/reship (no TASK URL). */
export async function findMergeRequestByBranches(
  opts: FindMergeRequestByBranchesOptions,
): Promise<MergeRequestRef | null> {
  try {
    if (!(await probeMergeRequestCli(opts.host))) return null;
    if (opts.host === "gitlab") {
      return glabFindMergeRequestByBranches(opts);
    }
    return ghFindMergeRequestByBranches(opts);
  } catch {
    return null;
  }
}

/** Extract the numeric PR/MR id from a host URL (e.g. `#42`), or `null`. */
export function prNumberFromUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (trimmed.length === 0) return null;
  const pullMatch = /\/pull\/(\d+)/i.exec(trimmed);
  if (pullMatch) return pullMatch[1]!;
  const mrMatch = /\/merge_requests\/(\d+)/i.exec(trimmed);
  if (mrMatch) return mrMatch[1]!;
  if (/^\d+$/.test(trimmed)) return trimmed;
  return null;
}

function prRefFromUrl(url: string): string {
  return prNumberFromUrl(url) ?? url.trim();
}

export async function getMergeRequestState(
  cwd: string,
  host: GitHost,
  url: string,
): Promise<MergeRequestState> {
  const details = await getMergeRequestDetails(cwd, host, url);
  return details?.state ?? "unknown";
}

/** Host CLI returned JSON without a field the merge gate needs — fail closed. */
export class MergeRequestShapeError extends Error {
  constructor(tool: string, problems: readonly string[]) {
    super(`${tool} output cannot be trusted for the merge gate: ${problems.join("; ")}.`);
    this.name = "MergeRequestShapeError";
  }
}

type FieldRule = "nonEmptyString" | "array" | "present";

/** Describe every field that violates its rule (`undefined`, `null`, `""`, wrong type). */
function shapeProblems(
  obj: Record<string, unknown>,
  rules: Readonly<Record<string, FieldRule>>,
): string[] {
  const out: string[] = [];
  for (const [field, rule] of Object.entries(rules)) {
    const v = obj[field];
    if (rule === "present") {
      if (!(field in obj) || v === undefined) out.push(`\`${field}\` is missing`);
    } else if (rule === "array") {
      if (!Array.isArray(v)) out.push(`\`${field}\` is missing or not a list`);
    } else if (typeof v !== "string" || v.trim().length === 0) {
      out.push(`\`${field}\` is missing or empty`);
    }
  }
  return out;
}

export async function getMergeRequestDetails(
  cwd: string,
  host: GitHost,
  url: string,
): Promise<MergeRequestDetails | null> {
  try {
    return await readMergeRequestDetails(cwd, host, url, { strict: false });
  } catch {
    return null;
  }
}

/**
 * Read MR/PR details from the host CLI. Throws on CLI / JSON errors. With
 * `strict`, also throws `MergeRequestShapeError` when a field the merge gate
 * relies on is absent (never treat missing data as green).
 */
export async function readMergeRequestDetails(
  cwd: string,
  host: GitHost,
  url: string,
  options: { readonly strict: boolean },
): Promise<MergeRequestDetails> {
  const ref = prRefFromUrl(url);
  if (host === "gitlab") {
    const { stdout } = await execFileAsync(
      "glab",
      ["mr", "view", ref, "-F", "json"],
      { cwd, maxBuffer: 1024 * 1024 },
    );
    const parsed = JSON.parse(stdout.trim()) as {
      state?: string;
      merged_at?: string | null;
      merge_commit_sha?: string | null;
      squash_commit_sha?: string | null;
      merge_status?: string | null;
      detailed_merge_status?: string | null;
      has_conflicts?: boolean | null;
      head_pipeline?: { status?: string | null } | null;
      sha?: string | null;
      target_branch?: string | null;
      source_branch?: string | null;
      source_project_id?: number | null;
      target_project_id?: number | null;
    };
    if (options.strict) {
      const problems = shapeProblems(parsed as Record<string, unknown>, {
        state: "nonEmptyString",
        // `null` = no pipeline; the key itself must be there.
        head_pipeline: "present",
        sha: "nonEmptyString",
      });
      // GitLab 15.6 deprecated `merge_status` for `detailed_merge_status`, and some
      // instances return only the latter; one of the two is enough (readiness
      // prefers the detailed one).
      // https://docs.gitlab.com/api/merge_requests/#merge-status
      const raw = parsed as Record<string, unknown>;
      const hasMergeStatus = ["merge_status", "detailed_merge_status"].some(
        (field) => field in raw && raw[field] !== undefined,
      );
      if (!hasMergeStatus) {
        problems.push("`merge_status` and `detailed_merge_status` are both missing");
      }
      const pipeline = parsed.head_pipeline;
      if (
        pipeline !== null &&
        pipeline !== undefined &&
        (typeof pipeline.status !== "string" || pipeline.status.trim().length === 0)
      ) {
        problems.push("`head_pipeline.status` is missing or empty");
      }
      if (problems.length > 0) throw new MergeRequestShapeError("glab", problems);
    }
    const state = normalizeGlabMergeRequestState(parsed.state ?? "");
    return {
      state,
      mergedAt: parsed.merged_at ?? null,
      mergeCommitSha: parsed.merge_commit_sha ?? null,
      squashCommitSha: parsed.squash_commit_sha ?? null,
      mergeStatus: parsed.merge_status ?? null,
      detailedMergeStatus: parsed.detailed_merge_status ?? null,
      pipelineStatus: pipelineStatusFromHost(parsed.head_pipeline?.status),
      hasConflicts: parsed.has_conflicts ?? null,
      checks: null,
      headSha: parsed.sha ?? null,
      baseBranch: parsed.target_branch ?? null,
      headBranch: parsed.source_branch ?? null,
      crossRepository: typeof parsed.source_project_id === "number" && typeof parsed.target_project_id === "number"
        ? parsed.source_project_id !== parsed.target_project_id
        : null,
    };
  }
  const { stdout } = await execFileAsync(
    "gh",
    [
      "pr",
      "view",
      ref,
      "--json",
      "state,mergedAt,mergeCommit,mergeable,headRefOid,headRefName,baseRefName,isCrossRepository,statusCheckRollup",
    ],
    { cwd, maxBuffer: 4 * 1024 * 1024 },
  );
  const parsed = JSON.parse(stdout.trim()) as {
    state?: string;
    mergedAt?: string | null;
    mergeCommit?: { oid?: string | null } | null;
    mergeable?: string | null;
    headRefOid?: string | null;
    baseRefName?: string | null;
    headRefName?: string | null;
    isCrossRepository?: boolean | null;
    statusCheckRollup?: RawRollupItem[] | null;
  };
  if (options.strict) {
    const problems = shapeProblems(parsed as Record<string, unknown>, {
      state: "nonEmptyString",
      mergeable: "nonEmptyString",
      headRefOid: "nonEmptyString",
      statusCheckRollup: "array",
    });
    if (problems.length > 0) throw new MergeRequestShapeError("gh", problems);
  }
  const checks = classifyRollup(parsed.statusCheckRollup);
  // Dynamic workflows' check runs are not the commit's CI (see `withoutDynamicChecks`);
  // required ones are still judged by name in the merge gate.
  const ciChecks = withoutDynamicChecks(checks);
  const gate = evaluateCheckGate(ciChecks);
  let pipelineStatus: PipelineStatus = "none";
  if (gate.state === "red") {
    pipelineStatus = "failed";
  } else if (gate.state === "pending") {
    pipelineStatus = "running";
  } else if (ciChecks.length > 0) {
    pipelineStatus = "success";
  }
  const mergeable = parsed.mergeable?.trim().toUpperCase() ?? "";
  return {
    state: normalizeGhMergeRequestState(parsed.state ?? ""),
    mergedAt: parsed.mergedAt ?? null,
    mergeCommitSha: parsed.mergeCommit?.oid ?? null,
    squashCommitSha: null,
    mergeStatus: mergeable === "MERGEABLE" ? "can_be_merged" : mergeable.toLowerCase(),
    detailedMergeStatus: mergeable.toLowerCase(),
    pipelineStatus,
    hasConflicts: mergeable === "CONFLICTING" ? true : mergeable === "MERGEABLE" ? false : null,
    checks,
    headSha: parsed.headRefOid ?? null,
    baseBranch: parsed.baseRefName ?? null,
    headBranch: parsed.headRefName ?? null,
    crossRepository: parsed.isCrossRepository ?? null,
  };
}

function mergeRequestReadinessFromDetails(
  details: MergeRequestDetails | null,
): MergeRequestReadiness | null {
  if (details === null) return null;
  return {
    state: details.state,
    mergeStatus: details.mergeStatus,
    detailedMergeStatus: details.detailedMergeStatus,
    pipelineStatus: details.pipelineStatus,
    hasConflicts: details.hasConflicts,
  };
}

export interface MergeGateOptions {
  /** Max time to wait for pending checks / mergeability. Default: `merge.waitTimeoutSeconds`. */
  readonly timeoutMs?: number;
  /** Poll interval. Default: `merge.pollIntervalSeconds`. */
  readonly intervalMs?: number;
  /** Wait while checks are pending. When false, pending checks refuse immediately. */
  readonly waitForPending?: boolean;
  /** Check names (exact or `*` glob) that must be present and green. GitHub only. */
  readonly requiredChecks?: readonly string[];
  /**
   * Right after a push the host may not have registered any checks yet. While the
   * rollup is empty, keep polling this long. Default: `merge.emptyRollupGraceSeconds`.
   */
  readonly emptyRollupGraceMs?: number;
  /**
   * After the grace window, a PR with no checks at all refuses unless this is true
   * (`merge.allowNoChecks`). Default false — fail closed.
   */
  readonly allowNoChecks?: boolean;
}

export type MergeGateResult =
  | { readonly ok: true; readonly alreadyMerged: boolean; readonly details: MergeRequestDetails }
  | { readonly ok: false; readonly problems: readonly string[] };

/** Thrown by `mergeMergeRequest` when the merge gate refuses (red / pending / missing checks). */
export class MergeGateError extends Error {
  readonly problems: readonly string[];
  constructor(label: string, problems: readonly string[]) {
    super(
      `Refusing to merge ${label}:\n${problems.map((p) => `  - ${p}`).join("\n")}`,
    );
    this.name = "MergeGateError";
    this.problems = problems;
  }
}

interface GateEvaluation {
  readonly state: "green" | "pending" | "red";
  readonly problems: string[];
  readonly noChecks: boolean;
}

function evaluateDetailsGate(
  details: MergeRequestDetails,
  requiredChecks: readonly string[],
): GateEvaluation {
  if (details.checks !== null) {
    const checks = withoutDynamicChecks(details.checks, requiredChecks);
    const gate = evaluateCheckGate(checks, requiredChecks);
    return {
      state: gate.state,
      problems: formatCheckGateProblems(gate),
      noChecks: checks.length === 0,
    };
  }
  const state = pipelineGateState(details.pipelineStatus);
  return {
    state,
    problems: state === "green" ? [] : [`head pipeline is ${details.pipelineStatus}`],
    noChecks: details.pipelineStatus === "none",
  };
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

/**
 * Upper bound for the back-off after consecutive host read errors. GitHub asks
 * clients that hit a secondary rate limit to wait at least one minute before
 * retrying (docs.github.com/rest/using-the-rest-api/rate-limits-for-the-rest-api).
 */
const ERROR_BACKOFF_CAP_MS = 60_000;

/** Exponential back-off with full jitter in [base, min(cap, base·2^n)]. */
export function errorBackoffMs(baseMs: number, consecutiveErrors: number): number {
  const ceiling = Math.min(ERROR_BACKOFF_CAP_MS, baseMs * 2 ** Math.max(0, consecutiveErrors));
  return baseMs + Math.random() * Math.max(0, ceiling - baseMs);
}

interface ActionsEvaluation {
  readonly result: ActionsGateResult;
  readonly runCount: number;
  readonly expectedCount: number;
}

/**
 * GitHub Actions view of the head commit (see `github-actions-gate.ts`).
 * Expected workflows depend only on the head SHA, so they are cached per SHA.
 */
async function evaluateGitHubActions(
  cwd: string,
  url: string,
  details: MergeRequestDetails,
  expectedCache: Map<string, readonly ExpectedWorkflow[]>,
): Promise<ActionsEvaluation> {
  const pr = parseGitHubPullUrl(url);
  if (pr === null) {
    throw new MergeGateError("PR", [
      `cannot derive the repository from "${url}" to read its GitHub Actions runs`,
    ]);
  }
  const sha = details.headSha!;
  let expected = expectedCache.get(sha);
  if (expected === undefined) {
    expected = await listExpectedPullRequestWorkflows(cwd, pr, sha, details.baseBranch);
    expectedCache.set(sha, expected);
  }
  const runs = (await listWorkflowRunsForSha(cwd, pr, sha)).filter((r) => !isDynamicRun(r));
  return {
    result: evaluateActionsRuns(
      runs,
      expected.map((w) => w.path),
    ),
    runCount: runs.length,
    expectedCount: expected.length,
  };
}

function shortSha(sha: string | null): string {
  return (sha ?? "?").slice(0, 7);
}

/**
 * Merge gate: poll the MR/PR until every check is green and the host reports it
 * mergeable. Refuses immediately on any failed check, on host output it cannot
 * trust, and on "no checks at all" (unless allowed); refuses after the timeout
 * when checks stay pending or a required / expected check never appears.
 *
 * GitHub: besides `statusCheckRollup`, the head commit's GitHub Actions runs
 * must all be finished and green, and every workflow that triggers on this
 * PR's `pull_request` event must have a run for the head SHA — so checks left
 * on the commit by other events never stand in for the PR's own CI. Before
 * returning green, the head SHA is read again; if it moved, the new head is
 * evaluated from scratch (the merge is also pinned with `--match-head-commit`).
 */
export async function waitForMergeGate(
  cwd: string,
  host: GitHost,
  url: string,
  options: MergeGateOptions = {},
): Promise<MergeGateResult> {
  const defaults = mergeGateTiming(MERGE_GATE_DEFAULTS);
  const timeoutMs = options.timeoutMs ?? defaults.timeoutMs;
  const intervalMs = options.intervalMs ?? defaults.intervalMs;
  const graceMs = options.emptyRollupGraceMs ?? defaults.emptyRollupGraceMs;
  const allowNoChecks = options.allowNoChecks ?? MERGE_GATE_DEFAULTS.allowNoChecks;
  const waitForPending = options.waitForPending !== false;
  const required = options.requiredChecks ?? [];
  const label = mergeRequestLabel(host);
  const start = Date.now();
  const deadline = start + timeoutMs;
  const expectedCache = new Map<string, readonly ExpectedWorkflow[]>();
  let lastLogged = "";
  let warnedGitLabRequired = false;
  let consecutiveErrors = 0;

  for (;;) {
    let problems: string[] = [];
    let readError = false;
    let details: MergeRequestDetails | null = null;
    try {
      details = await readMergeRequestDetails(cwd, host, url, { strict: true });
    } catch (error) {
      if (error instanceof MergeRequestShapeError) {
        return { ok: false, problems: [error.message] };
      }
      const msg = error instanceof Error ? error.message.split("\n")[0] : String(error);
      problems = [`could not read ${label} details from the host: ${msg}`];
      readError = true;
    }
    if (details === null) {
      // problems set in catch; keep polling (transient CLI / network error).
    } else if (details.state === "merged") {
      return { ok: true, alreadyMerged: true, details };
    } else if (details.state !== "open") {
      return { ok: false, problems: [`${label} is ${details.state}, not open`] };
    } else {
      const gitlab = details.checks === null;
      if (gitlab && required.length > 0 && !warnedGitLabRequired) {
        log.warn("merge.requiredChecks is GitHub-only; GitLab uses the head pipeline status.");
        warnedGitLabRequired = true;
      }
      const ev = evaluateDetailsGate(details, required);
      if (ev.state === "red") {
        return { ok: false, problems: ev.problems };
      }
      if (details.hasConflicts === true) {
        return { ok: false, problems: [`${label} has merge conflicts`] };
      }

      let actions: ActionsEvaluation | null = null;
      if (!gitlab) {
        try {
          actions = await evaluateGitHubActions(cwd, url, details, expectedCache);
        } catch (error) {
          if (error instanceof MergeGateError) return { ok: false, problems: error.problems };
          const msg = error instanceof Error ? error.message.split("\n")[0] : String(error);
          problems = [`could not read GitHub Actions runs for ${shortSha(details.headSha)}: ${msg}`];
          readError = true;
        }
        if (actions !== null && actions.result.failed.length > 0) {
          return { ok: false, problems: [...actions.result.failed] };
        }
      }

      const actionsPending =
        actions === null
          ? []
          : [
              ...actions.result.pending,
              ...actions.result.missing.map(
                (p) => `workflow ${p} (pull_request) has not started for ${shortSha(details!.headSha)} yet`,
              ),
            ];
      const actionsSilent =
        actions === null || (actions.runCount === 0 && actions.expectedCount === 0);

      // "No checks at all" is judged here only when no required check could
      // report it instead (GitHub with requiredChecks → "never ran" path) and
      // no GitHub Actions run exists or is expected for the head commit.
      const noChecksRule =
        !readError && ev.noChecks && actionsSilent && (gitlab || required.length === 0);
      const inGrace = waitForPending && noChecksRule && Date.now() - start < graceMs;
      if (readError) {
        // problems set above; keep polling with back-off.
      } else if (ev.state === "pending" || actionsPending.length > 0) {
        problems = [...ev.problems, ...actionsPending];
      } else if (inGrace) {
        problems = ["no status checks reported yet"];
      } else if (noChecksRule && !allowNoChecks) {
        return {
          ok: false,
          problems: [
            `the host reports no checks for this ${label} — refusing (fail closed). ` +
              "Configure CI and `merge.requiredChecks`, or set `merge.allowNoChecks: true` in .vibeops.json for a repo without CI",
          ],
        };
      } else {
        const readiness = mergeRequestReadinessFromDetails(details);
        if (readiness !== null && isMergeRequestReadyToMerge(readiness)) {
          // Race guard: the head may have moved while the checks were read.
          let again: MergeRequestDetails | null = null;
          try {
            again = await readMergeRequestDetails(cwd, host, url, { strict: true });
          } catch (error) {
            if (error instanceof MergeRequestShapeError) {
              return { ok: false, problems: [error.message] };
            }
            readError = true;
            problems = [`could not re-read the ${label} head before merging`];
          }
          if (again !== null && again.state === "merged") {
            return { ok: true, alreadyMerged: true, details: again };
          }
          if (again !== null && again.headSha === details.headSha && again.state === "open") {
            if (noChecksRule) {
              // Once, after the gate has decided to merge — not on every poll.
              log.warn(
                `WARNING: merging ${label} with NO checks (merge.allowNoChecks is true). Nothing verified this change.`,
              );
            }
            return { ok: true, alreadyMerged: false, details };
          }
          if (again !== null) {
            problems = [
              `${label} head moved from ${shortSha(details.headSha)} to ${shortSha(
                again.headSha,
              )} while checks were read; re-checking the new head`,
            ];
          }
        } else {
          problems = [
            `host does not report the ${label} as mergeable yet (${
              details.detailedMergeStatus || details.mergeStatus || "unknown"
            })`,
          ];
        }
      }
    }

    consecutiveErrors = readError ? consecutiveErrors + 1 : 0;
    const now = Date.now();
    if (!waitForPending || now >= deadline) {
      const suffix = waitForPending
        ? ` (gave up after ${Math.round(timeoutMs / 1000)}s)`
        : "";
      return {
        ok: false,
        problems: problems.map((p, i) => (i === problems.length - 1 ? `${p}${suffix}` : p)),
      };
    }
    const summary = problems.join("; ");
    if (summary !== lastLogged) {
      log.info(dim(`Waiting for ${label} checks: ${summary}…`));
      lastLogged = summary;
    }
    const delay = readError ? errorBackoffMs(intervalMs, consecutiveErrors) : intervalMs;
    await sleep(Math.min(delay, deadline - now));
  }
}

function isMergeHttp405(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.includes("405") || msg.toLowerCase().includes("method not allowed");
}

export interface MergeMergeRequestOptions {
  readonly cwd: string;
  readonly host: GitHost;
  readonly url: string;
  readonly method?: MergeRequestMergeMethod;
  readonly dryRun?: boolean;
  /**
   * Wait (bounded) for pending checks before merging. Default false: pending checks
   * refuse immediately. Failed checks always refuse — there is no bypass.
   */
  readonly waitForCi?: boolean;
  /** Check names (exact or `*` glob) that must be present and green (GitHub). */
  readonly requiredChecks?: readonly string[];
  /** Merge-gate timing / no-checks policy (from `.vibeops.json` `merge`). */
  readonly gate?: Pick<
    MergeGateOptions,
    "timeoutMs" | "intervalMs" | "emptyRollupGraceMs" | "allowNoChecks"
  >;
  /**
   * Refuse unless the head commit the gate approved contains `<remote>/<baseBranch>`
   * (`task merge`: a stale head can silently revert work merged since).
   */
  readonly requireBaseInHead?: {
    readonly remote: string;
    readonly baseBranch: string;
    /** GitHub: update a stale branch (update-branch) and re-check instead of refusing. */
    readonly updateBranch?: boolean;
  };
}

export type UpdateBranchOutcome = "accepted" | "head-moved" | "conflict" | "error";

/**
 * GitHub "Update a pull request branch": merges the base branch into the PR branch on the
 * host (a merge commit — no rebase, no force push) and answers `202 Accepted`; a
 * non-matching `expected_head_sha` answers 422
 * (docs.github.com/rest/pulls/pulls#update-a-pull-request-branch).
 */
export async function updateGitHubPullBranch(
  cwd: string,
  url: string,
  expectedHeadSha: string,
): Promise<UpdateBranchOutcome> {
  const pr = parseGitHubPullUrl(url);
  if (pr === null) return "error";
  try {
    await execFileAsync(
      "gh",
      [
        "api",
        "--hostname",
        pr.hostname,
        "--method",
        "PUT",
        `repos/${pr.owner}/${pr.repo}/pulls/${pr.number}/update-branch`,
        "--raw-field",
        `expected_head_sha=${expectedHeadSha}`,
      ],
      { cwd, maxBuffer: 1024 * 1024 },
    );
    return "accepted";
  } catch (e) {
    const text = `${(e as { stderr?: string }).stderr ?? ""} ${e instanceof Error ? e.message : ""}`.toLowerCase();
    if (text.includes("conflict")) return "conflict";
    if (text.includes("expected head sha") || text.includes("head branch was modified")) {
      return "head-moved";
    }
    return "error";
  }
}

export interface CloseMergeRequestOptions {
  readonly cwd: string;
  readonly host: GitHost;
  readonly url: string;
  readonly dryRun?: boolean;
}

export async function closeMergeRequest(opts: CloseMergeRequestOptions): Promise<void> {
  const ref = prRefFromUrl(opts.url);
  const label = mergeRequestLabel(opts.host);

  if (opts.dryRun === true) {
    log.info(`would close ${label} ${ref}`);
    return;
  }

  if (opts.host === "gitlab") {
    await execFileAsync("glab", ["mr", "close", ref], {
      cwd: opts.cwd,
      maxBuffer: 4 * 1024 * 1024,
    });
    return;
  }

  await execFileAsync("gh", ["pr", "close", ref], {
    cwd: opts.cwd,
    maxBuffer: 4 * 1024 * 1024,
  });
}

/** Return the pinned head when a merge was submitted. */
export async function mergeMergeRequest(opts: MergeMergeRequestOptions): Promise<string | null> {
  const ref = prRefFromUrl(opts.url);
  const method = opts.method ?? "squash";
  const label = mergeRequestLabel(opts.host);

  if (opts.dryRun === true) {
    const required =
      opts.requiredChecks && opts.requiredChecks.length > 0
        ? ` + required: ${opts.requiredChecks.join(", ")}`
        : "";
    log.info(`would check ${label} status checks (all green${required}) before merging`);
    if (opts.requireBaseInHead !== undefined) {
      const { remote, baseBranch, updateBranch } = opts.requireBaseInHead;
      log.info(
        updateBranch === true && opts.host === "github"
          ? `would update a stale branch from ${remote}/${baseBranch} on the host (update-branch, merge) and re-check`
          : `would refuse unless the head commit contains ${remote}/${baseBranch} (stale base)`,
      );
    }
    if (opts.host === "gitlab") {
      log.info(
        `would ${label} merge ${ref} (glab ${gitLabMergeArgs(ref, method, "<head sha>").join(" ")})`,
      );
    } else {
      log.info(`would gh ${gitHubMergeArgs(ref, method, "<head sha>").join(" ")}`);
    }
    return null;
  }

  const timing = { ...mergeGateTiming(MERGE_GATE_DEFAULTS), ...opts.gate };
  // One budget for the whole merge, including branch updates (`waitTimeoutSeconds`).
  const deadline = Date.now() + timing.timeoutMs;
  const runGate = async (): Promise<MergeRequestDetails | null> => {
    let updateErrors = 0;
    for (;;) {
      const gate = await waitForMergeGate(opts.cwd, opts.host, opts.url, {
        ...opts.gate,
        timeoutMs: Math.max(1, deadline - Date.now()),
        waitForPending: opts.waitForCi === true,
        requiredChecks: opts.requiredChecks ?? [],
      });
      if (!gate.ok) throw new MergeGateError(label, gate.problems);
      if (gate.alreadyMerged) return null;
      const headSha = gate.details.headSha;
      if (headSha === null || headSha.trim().length === 0) {
        // Strict read already guarantees this; never merge unpinned.
        throw new MergeGateError(label, ["host did not report the head commit SHA"]);
      }
      const base = opts.requireBaseInHead;
      if (base === undefined) return gate.details;
      const baseBranch = gate.details.baseBranch ?? base.baseBranch;
      const fresh = await checkBaseInHead({ cwd: opts.cwd, remote: base.remote, baseBranch, headSha });
      if (fresh.ok) return gate.details;
      const canUpdate =
        base.updateBranch === true && opts.host === "github" && fresh.problem.startsWith("stale base:");
      if (!canUpdate) throw new MergeGateError(label, [fresh.problem]);
      if (Date.now() >= deadline) {
        throw new MergeGateError(label, [fresh.problem, "gave up updating the branch (waitTimeoutSeconds)"]);
      }
      const outcome = await updateGitHubPullBranch(opts.cwd, opts.url, headSha);
      if (outcome === "conflict") {
        throw new MergeGateError(label, [
          fresh.problem,
          `update-branch reports a merge conflict — merge ${base.remote}/${baseBranch} into the task branch locally, resolve, task ship`,
        ]);
      }
      if (outcome === "error") {
        // Read / API error: exponential back-off with full jitter, within the same budget.
        await sleep(Math.min(errorBackoffMs(timing.intervalMs, updateErrors++), deadline - Date.now()));
        continue;
      }
      updateErrors = 0;
      log.info(
        dim(`${baseBranch} moved — updated the ${label} branch on the host (merge, no force push); re-checking the new head…`),
      );
      await waitForHeadChange(opts.cwd, opts.host, opts.url, headSha, deadline, timing.intervalMs, label);
    }
  };

  const details = await runGate();
  if (details === null) return null;

  if (opts.host === "gitlab") {
    try {
      await execGlabMerge(opts.cwd, gitLabMergeArgs(ref, method, details.headSha!));
    } catch (error) {
      if (!isMergeHttp405(error)) throw error;
      // 405: GitLab not ready to accept the merge yet (e.g. mergeability still
      // being computed). Re-run the gate, then retry once with the same flags
      // (still `--auto-merge=false`, pinned to the re-checked SHA).
      const again = await runGate();
      if (again === null) return null;
      await execGlabMerge(opts.cwd, gitLabMergeArgs(ref, method, again.headSha!));
      return again.headSha;
    }
    return details.headSha;
  }

  // Pinned to the commit the gate checked: a push after the gate makes GitHub refuse.
  await execFileAsync("gh", gitHubMergeArgs(ref, method, details.headSha!), {
    cwd: opts.cwd,
    maxBuffer: 4 * 1024 * 1024,
  });
  return details.headSha;
}

/** After update-branch (202, applied asynchronously): wait until the PR reports a new head. */
async function waitForHeadChange(
  cwd: string,
  host: GitHost,
  url: string,
  oldHead: string,
  deadline: number,
  intervalMs: number,
  label: string,
): Promise<void> {
  for (;;) {
    const details = await getMergeRequestDetails(cwd, host, url);
    if (details !== null && (details.state === "merged" || (details.headSha !== null && details.headSha !== oldHead))) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new MergeGateError(label, [
        `update-branch was accepted but the ${label} head is still ${oldHead.slice(0, 7)} (gave up, waitTimeoutSeconds)`,
      ]);
    }
    await sleep(Math.min(intervalMs, deadline - Date.now()));
  }
}

/** `gh pr merge` argv. `--match-head-commit` needs gh ≥ 2.13.0. */
export function gitHubMergeArgs(
  ref: string,
  method: MergeRequestMergeMethod,
  headSha: string,
): string[] {
  return ["pr", "merge", ref, `--${method}`, "--match-head-commit", headSha];
}

/** `glab mr merge` argv: immediate (never schedule auto-merge) and pinned with `--sha`. */
export function gitLabMergeArgs(
  ref: string,
  method: MergeRequestMergeMethod,
  headSha: string,
): string[] {
  const args = ["mr", "merge", ref, "--auto-merge=false", "--sha", headSha];
  if (method === "squash") args.push("--squash");
  else if (method === "rebase") args.push("--rebase");
  return args;
}

async function execGlabMerge(cwd: string, args: readonly string[]): Promise<void> {
  await execFileAsync("glab", [...args], { cwd, maxBuffer: 4 * 1024 * 1024 });
}
