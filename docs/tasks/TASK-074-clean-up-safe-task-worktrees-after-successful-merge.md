# TASK-074: Clean up safe TASK worktrees after successful merge

## Status

In Progress

## Goal

Keep linked worktrees from accumulating for VibeOps users who merge TASKs through the CLI. Remove the matching local TASK checkout when the merge is confirmed and the checkout can be removed safely.

## Scope

- Extend `vibeops task merge` on GitHub and GitLab with a best-effort cleanup step after merge confirmation, including a safely verifiable already-merged request.
- Consult Git's worktree registry for the exact TASK branch. Verify the server's merged state, merge timestamp, source and target branches, and full merged source head. Require the candidate's checked-out commit to equal that head, including for squash merges.
- Serialize cleanup with the repository lock. Preserve the primary and invoking checkouts, locked or active worktrees, worktrees with staged, modified, untracked or ignored files, and checkouts with in-progress operations or other checkout-local data requiring preservation. Treat unknown safety evidence as a reason to keep the path.
- Report the path and reason when cleanup preserves a candidate, and use ordinary `git worktree remove` for an eligible linked checkout.

## Out of Scope

- Sweeping historical or unrelated worktrees, changing TASK status or branch deletion, and altering CI gate policy.
- Package version changes and publishing, which follow the documented release flow after this TASK merges.

## Acceptance Criteria

1. An ordinary or squash merge confirmed by the host can remove the clean, inactive linked checkout of the exact TASK branch and reports its path. A local head differing from the confirmed source head is kept.
2. The primary checkout, invoking checkout, locked or active candidates, local changes and data, and candidates with ambiguous safety evidence are preserved with a path and reason.
3. Dry-run, failed, closed-unmerged, and queued merges leave worktrees untouched. A cleanup failure after a verified merge reports the issue and keeps the merge outcome successful.
4. Cleanup never passes force options to Git. Unrelated worktrees stay untouched.
5. Result and Test Result are filled before `vibeops task ship`.

## Test Plan

<!-- Tests run in CI and locally only, never on production/staging hosts; host-control code is faked (AGENTS.md "Testing and host safety"). -->

- Exercise merge and squash with temporary Git repositories and fake host CLI responses. Verify cleanup eligibility, preservation cases, and untouched unrelated worktrees.
- Exercise dry-run, failed, queued, closed-unmerged, and repeated merge attempts. Verify removals use no force flag.
- Run `pnpm lint` and `pnpm smoke`.

## Git Context

- Base Branch: `develop`
- Base Commit: `937bb8fea23c5d625994d890ee68429088c70a77`
- Task Branch: `task/074-clean-up-safe-task-worktrees-after-successful-merge`
- Started At: `2026-11-28T21:21:52.876Z`

## Result

- GitHub and GitLab merge confirmation supply the source branch and commit, target branch, timestamp and repository match. Fresh merges also compare the reported source commit with the SHA pinned by the merge command. An explicit TASK reference can resolve its file in the linked checkout before the file reaches the local integration checkout.
- Cleanup uses the repository task lock and ordinary `git worktree remove`. It keeps protected worktrees and prints each path and reason. The activity check is bounded and keeps the worktree when `lsof` is unavailable or produces a diagnostic. Process visibility is limited to activity the operating system exposes at the time of the check.
- The ignored-aware status check runs immediately before removal, after the activity scan and registry recheck, to catch ignored files written during inspection.

## Test Result

- `pnpm lint` and `pnpm smoke` passed. All 230 tests passed, including 26 targeted cleanup cases using temporary Git worktrees and fake host and process-inspection commands.
- The cleanup tests cover GitHub squash and GitLab regular merge, retry, primary and invoking checkouts, locks, process activity and unavailable inspection, dirty and ignored files, private history and operation state, pinned HEAD mismatch, fork requests, refusal by Git, and dry-run or unmerged outcomes. The ignored-data race regression creates a file during the simulated activity scan and verifies that both the file and its contents survive. A separate local `lsof` probe detected a process with its working directory in a temporary directory and reported an empty selection after it exited.
