# B1 + B5: Post-game Report and End-to-End Tests — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** A host can open a finished game's report (per-question counts, per-player totals), see it as bars, and download CSV; a Playwright test plays a whole game through the real UI in CI.

**Architecture:** One SQL-backed endpoint `GET /api/game/:pin/report` computes plain counts from `responses`; the results page gets Standings/Questions tabs and CSV download built client-side from the same JSON; Playwright drives a host and two players against a real backend, with only the AI endpoints mocked in the browser.

**Tech Stack:** Express, PostgreSQL, React 19, Vitest, `@playwright/test`, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (B1, B5).

## Global Constraints

- Plain counts only: answered, % correct, average answer time, per-option counts, most chosen wrong option, per-player correct count and score. No other statistics.
- Owner only: another host's PIN is `404`; a game that has not finished is `409` (same rules as `/results`).
- Every route is added to `backend/openapi.yaml` (the route-coverage test enforces it).
- Existing: backend 54 tests, frontend 15 tests keep passing. Owner commits at the end.
- Playwright mocks only `POST /api/quizzes/generate` and `GET /api/jobs/:id` in the browser; everything else is real.

## Review Focus

1. A question nobody answered shows 0 answered, 0%, no average, no wrong option, not a divide-by-zero (Task 1 test).
2. A player who answered nothing appears with 0 correct (Task 1 test).
3. Nicknames starting with `=`, `+`, `-`, `@` or containing commas/quotes/newlines cannot become spreadsheet formulas or break CSV (Task 2 test).
4. Another host cannot read a report (Task 1 test).
5. Two players with different timing finish with standings equal to the stored results (Task 3).

### Task 1: Report endpoint
**Files:** Create `backend/src/controllers/game/report.ts`, `backend/tests/game-report.test.cjs`; Modify `backend/src/routes/gameRoutes.ts`, `backend/openapi.yaml`.
**Interfaces:** Produces `GET /api/game/:pin/report` → `{ pin, questions: [{ questionId, order, text, options: string[], correctOptionIndex, answered, correctPercent (integer 0–100), averageTimeMs (integer or null), optionCounts: number[4], mostChosenWrongOption: number|null }], players: [{ playerId, nickname, score, finalRank, correctAnswers, answered }] }`. `players` ordered by rank; "most chosen wrong option" is the wrong option with the highest count (lowest index on a tie), null when no wrong answers.
- [ ] Failing integration test on a real schema: seeded game with 3 questions and 3 players (one answers nothing; question 3 unanswered) checking every number above, plus 404 for another host, 409 for an unfinished game, 400 for a bad PIN.
- [ ] Implement with one query for questions (LEFT JOIN responses, GROUP BY) and one for players; add route + OpenAPI entry.
- [ ] Gate: full backend suite.

### Task 2: Results page tabs and CSV
**Files:** Create `frontend/src/services/report.ts`, `frontend/src/services/report.test.ts`, `frontend/src/components/host/QuestionBars.tsx`; Modify `frontend/src/services/api.ts`, `frontend/src/types/index.ts`, `frontend/src/pages/PastResultsPage.tsx`.
**Interfaces:** Produces `standingsCsv(players)`, `questionsCsv(questions)` returning CSV text; cells that begin with `= + - @` (or tab/CR) are prefixed with `'`, and cells with comma, quote or newline are quoted with doubled quotes.
- [ ] Failing Vitest tests for both CSV builders (including the formula and quote cases, empty questions).
- [ ] Implement; add `getGameReport` to the API client; tabs "Standings" / "Questions" (`role="tablist"`), bars per option with the correct option marked, "Download CSV" buttons using a Blob.
- [ ] Gate: `npm run lint && npm test && npm run build`.

### Task 3: Playwright E2E in CI
**Files:** Create `e2e/package.json`, `e2e/playwright.config.ts`, `e2e/tests/full-game.spec.ts`, `e2e/README.md`; Modify `.github/workflows/ci.yml`, `.gitignore`.
- [ ] Config starts nothing itself: it expects backend on 3001 and the Vite dev server (or built preview) on 5173; a script `e2e/run-local.sh` starts both against the disposable services for local runs.
- [ ] Test: register via UI, mock generation (202 then job `done` with a 3-question draft), save, host, two player contexts join at `/play`, host starts, players answer every question (one right, one wrong on question 1), both see the podium, the stored results API equals both players' final standings, and the report endpoint's counts match what was played.
- [ ] CI job `e2e`: services Postgres+Redis, build, migrate, run, upload the Playwright report on failure.
- [ ] Verify locally; record a deliberate failure to prove the test can fail.

### Task 4: Docs and roadmap
- [ ] README (report endpoint, tabs, CSV, E2E), OpenAPI already done, roadmap statuses B1 and B5 done, final full checks, notification.
