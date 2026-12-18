# Draft-state bugs and UI redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** Fix the AI-draft state bugs (no way to discard, stale draft on reopen, lost on refresh, uncancellable, stale errors,
one-click archive, editor cancel losing edits) and redesign the frontend (see `docs/design/ui-direction.md`).

**Architecture:** Generator transitions become a pure reducer (`services/generator.ts`) used by `useDashboard`; the draft is
kept in sessionStorage per user. The redesign replaces the Tailwind theme tokens and restyles every screen without changing
behaviour; existing selectors stay (labels, test ids).

**Spec:** `docs/design/ui-direction.md`, `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md`

## Global Constraints
- Backend 145, frontend 50, E2E 5 stay green. No emoji as icons. Sentence case. Visible focus, reduced motion respected.
- No commit unless the user asks.

## Review Focus
- Discard while a generation is running must not let its late result reappear.
- Corrupt or foreign data in sessionStorage must not crash the dashboard.
- Two users on one browser must not see each other's draft.

### Task 1: Generator reducer and draft storage (TDD)
### Task 2: Wire into useDashboard and the dashboard UI (discard, cancel, resume bar, archive confirm, editor cancel guard)
### Task 3: Design system (tokens, fonts, shared UI classes)
### Task 4: Teacher screens (login, dashboard, quiz detail, results, homework)
### Task 5: Live screens (lobby, host game, projector, player screens)
### Task 6: Verify (unit, lint, tsc, build, E2E, screenshots before/after)
