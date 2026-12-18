# B2: Homework Mode (self-paced assignments) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** A host assigns a quiz with a deadline and gets a link; students open it, enter a name and play alone, one server-timed question at a time; the host sees submissions, a leaderboard and the B1 report.

**Architecture:** Plain REST (no sockets). New tables `assignments`, `assignment_attempts`, `attempt_answers` (migration 004). The server owns each attempt's clock: it stamps the moment a question is first served, rejects answers after the limit, and scores with the same formula as live games. Students are identified only by an attempt token (stored hashed) sent in `X-Attempt-Token`; hosts use the existing JWT.

**Tech Stack:** Express, PostgreSQL, React 19, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (B2).

## Global Constraints

- Scoring identical to live games: correct answer earns `FLOOR(points * (1 - elapsed / (2000.0 * time_limit_seconds)))`, wrong or missed earns 0.
- Schema only through migration `004_homework.sql` (repeatable, `IF NOT EXISTS`).
- Share code: 8 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, unique. Link `/a/<code>`.
- A name is unique per assignment, case-insensitively (`Rahul` and `rahul` collide); a second one gets `409` "pick another name". After the deadline new attempts get `410`; attempts already started may finish.
- The correct answer is never sent before the student has answered that question.
- Student routes are public and live under `/api/a/:code`; they are exempt from the global per-IP limiter (a class shares one address) and instead limited per attempt token (120 requests/minute) and per IP for starting attempts (300 per 15 minutes).
- Editing a quiz is refused (`409`) while one of its assignments is still open.
- Every route goes into `backend/openapi.yaml`. Existing tests keep passing (backend 55, frontend 20). Owner commits at the end.

## Review Focus

1. Refresh mid-question must not reset or extend the timer (Task 1 test).
2. An answer after the limit is rejected and the question counts as missed; the attempt still advances (Task 1).
3. Two names differing only by case collide (Task 1).
4. Another host's assignment is `404` for submissions/report (Task 2).
5. A classroom of 30 on one IP is not blocked by rate limits (Task 2 test).

### Task 1: Schema and student flow
**Files:** Create `backend/src/db/migrations/004_homework.sql`, `backend/src/controllers/assignment/studentFlow.ts`, `backend/src/routes/studentAssignmentRoutes.ts`, `backend/tests/homework-student.test.cjs`; Modify `backend/src/app.ts`, `backend/tests/migrations.test.cjs` (new tables exist).
**Interfaces:** Produces
- `GET /api/a/:code` → `{ title, deadline, open, questionCount }` (404 unknown).
- `POST /api/a/:code/start {nickname}` → `201 { attemptToken, state }`; `409` taken, `410` closed, `400` bad name.
- `GET /api/a/:code/attempt` (header `X-Attempt-Token`) → `state`.
- `POST /api/a/:code/answer {questionIndex, selectedOptionIndex}` → `{ status: 'accepted'|'late'|'duplicate'|'wrong_question', correct?, correctOptionIndex?, pointsAwarded?, state }`.
- `state = { nickname, score, answered, total, phase: 'question'|'finished', question?: { index, text, options, timeLimitSeconds, msLeft } }`.
- [ ] Failing integration tests (real schema): start/duplicate/case-insensitive duplicate/closed deadline/bad name; state serves question 0 with `msLeft` ≤ limit and a second fetch does not restart it (stamp unchanged); answer accepted scores per formula and reveals the correct option; second answer for the same question is `duplicate`; an answer after the limit (move the stamp back in the DB) is `late`, scores 0 and the next question is served; wrong `questionIndex` is `wrong_question`; missing/wrong token is 401; finishing all questions gives `phase: 'finished'` and the final score; a refresh (fresh `GET attempt`) mid-attempt returns the same question; the token is stored only as a hash.
- [ ] Implement: each operation in one transaction with `SELECT … FOR UPDATE` on the attempt row; lazily time out an expired question on any read/answer.
### Task 2: Host endpoints, limits, quiz-edit guard
**Files:** Create `backend/src/controllers/assignment/hostAssignments.ts`, `backend/src/routes/assignmentRoutes.ts`, `backend/tests/homework-host.test.cjs`; Modify `backend/src/controllers/game/report.ts` (share the report builder), `backend/src/controllers/quiz/updateQuiz.ts`, `backend/src/middleware/rateLimiter.ts`, `backend/src/app.ts`, `backend/openapi.yaml`.
**Interfaces:** Produces (JWT) `POST /api/assignments {quizId, deadline}` → `201 {id, code, deadline}` (deadline must be in the future and within 90 days); `GET /api/assignments` → `{ assignments: [{id, code, quizTitle, deadline, open, attempts, finished}] }`; `GET /api/assignments/:id/submissions` → `{ assignment, submissions: [{nickname, score, answered, total, status, rank}] }` ranked by score then earlier finish; `GET /api/assignments/:id/report` → same JSON as the game report (`pin` replaced by `code`).
- [ ] Failing tests: create (past deadline 400, someone else's quiz 404, archived quiz 404); list/submissions/report counts on a seeded assignment including an unfinished attempt and a student who answered nothing; another host 404; quiz edit 409 while open and allowed after the deadline; 30 attempts from one IP all start and play without a 429 while the per-token limit still applies.
- [ ] Implement, add OpenAPI entries (the coverage test enforces them).
### Task 3: Student page
**Files:** Create `frontend/src/pages/AssignmentPlayPage.tsx`, `frontend/src/pages/useAssignmentPlay.ts`, `frontend/src/services/assignmentApi.ts`, `frontend/src/services/assignmentApi.test.ts`; Modify `frontend/src/App.tsx`, `frontend/src/types/index.ts`.
- [ ] Failing Vitest tests for the token store (per-code localStorage keys, clearing) and for mapping API errors to the messages "pick another name" / "closed".
- [ ] Page: closed notice, name form, question with a countdown from `msLeft`, answer feedback then next, finished screen; resumes from the stored token on refresh; `role="status"` announcements; lint/test/build.
### Task 4: Host UI
**Files:** Create `frontend/src/pages/AssignmentPage.tsx`; Modify `frontend/src/pages/DashboardPage.tsx`, `frontend/src/pages/useDashboard.ts`, `frontend/src/services/api.ts`, `frontend/src/App.tsx`.
- [ ] Per quiz an "Assign as homework" action with a date/time field; a Homework section listing assignments with link, deadline, submitted count; `/assignment/:id` shows the leaderboard and a Questions tab (reusing `QuestionBars` and the CSV builders).
### Task 5: E2E
**Files:** Modify `e2e/tests/` (new `homework.spec.ts`).
- [ ] Host assigns (AI mocked), a student plays in another context, refreshes mid-attempt and continues, a second student reusing the name is told to pick another, the host's page shows both submissions matching the API; run locally.
### Task 6: Docs
- [ ] README (feature, API table, data model note), roadmap B2 done, final full checks.
