# TASK-075: Release 3.7.0

## Status

In Progress

## Goal

Prepare VibeOps 3.7.0 on `develop`. Use a minor version because TASK-074 adds automatic cleanup of eligible local TASK worktrees after a verified merge.

## Scope

- Bump `package.json` from 3.6.1 to 3.7.0.
- Move the CHANGELOG Unreleased entries to `## 3.7.0 - 2026-11-29`.
- Update `05-current-state.md` for the 3.7.0 package, release notes, installation example, and handoff. Record publication only after the registry confirms it.

## Out of Scope

- CLI code changes and publication. The documented `vibeops task release --tag` flow starts after this TASK merges.

## Acceptance Criteria

1. Package metadata and release docs agree on 3.7.0, and the changelog describes the worktree cleanup.
2. The built CLI reports 3.7.0, lint and smoke pass, and PR CI is green.
3. Result and Test Result are filled before `vibeops task ship`.

## Test Plan

<!-- Tests run in CI and locally only, never on production/staging hosts; host-control code is faked (AGENTS.md "Testing and host safety"). -->

- `pnpm lint`, `pnpm smoke`, and `node dist/cli.js --version` → 3.7.0.

## Git Context

- Base Branch: `develop`
- Base Commit: `e8df76d101e4807c659fc0a17a67702ccdc8494c`
- Task Branch: `task/075-release-3-7-0`
- Started At: `2026-11-28T21:36:20.108Z`

## Result

- Set `package.json` to 3.7.0 and moved the TASK-074 worktree cleanup entry into the 3.7.0 CHANGELOG section. Updated current state with the new version, installation example and release handoff.

## Test Result

- `pnpm lint` and `pnpm smoke` passed. All 230 tests passed and the CLI smoke checks completed.
- `node dist/cli.js --version` reported 3.7.0. Before publication, `npm view @goodtek/vibeops dist-tags --prefer-online` reported `latest: 3.6.1`.
- PR CI runs when the release-prep PR opens.
