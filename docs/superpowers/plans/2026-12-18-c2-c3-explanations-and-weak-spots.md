# C2 + C3: Answer Explanations and the Class Weak-Spots Summary — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** Every question can carry a short explanation (written by the AI with the quiz, editable by the teacher) that players see on their results screen; and a finished game's report can write a three-bullet summary of what the class struggled with, from counts only.

**Architecture:** Migration 006 adds `questions.explanation` and a cached `game_sessions.weak_spots_summary`. The explanation flows with the question: generation prompts, draft review, quiz editor, create/update endpoints, and the `question_end` payload (and the reconnect snapshot). The summary is one small synchronous AI call behind its own rate limit and a short Redis lock, cached on the game and regenerated only on request.

**Tech Stack:** Express, PostgreSQL, Redis, Groq, Socket.IO, React, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (C2, C3).

## Global Constraints

- C2: new `explanation` column, **at most 500 characters**, optional (NULL when empty). Generated with the questions (no AI call during a live game), editable in draft review and in the quiz editor, shown to players on the results screen after each question. Nothing is generated during a live game.
- C3: on the B1 report a button "Summarise for me". The AI receives **only per-question counts and question text, no names** (no nicknames, no ids, no player data). Three short bullet points. Cached per game, regenerated only on request.
- A model reply with a bad explanation (not text, too long) never rejects the draft: it is shortened or dropped.
- Existing suites keep passing (backend 124, frontend 43, e2e 4). Plain counts only; no new analytics maths.
- The owner commits; nothing is committed here. C1 (Batch 6) is still uncommitted and shares files with this batch.

## Review Focus

1. A question with no explanation (old quizzes, empty field) shows nothing, never "null" or an empty box (Tasks 2, 4).
2. An explanation reveals the answer: it must not reach players before the round closes (Task 2).
3. A player who reconnects during the results phase still sees the explanation (Task 2).
4. The summary prompt contains no nicknames or ids, and a game nobody answered gets a clear refusal instead of an invented summary (Task 3).
5. Two clicks on "Summarise" do not run two AI calls; a failed call keeps the previous cached summary (Task 3).

### Task 1: Explanations in storage, validation and generation
**Files:** Create `backend/src/db/migrations/006_explanations_and_summaries.sql`, `backend/tests/explanations.test.cjs`; Modify `backend/src/schemas/quizValidation.ts`, `controllers/quiz/createQuiz.ts`, `controllers/quiz/updateQuiz.ts`, `services/ai.service.ts`, `types/db.types.ts`, `types/api.types.ts`, `tests/migrations.test.cjs`, `backend/openapi.yaml`.
**Interfaces:** Produces column `questions.explanation TEXT NULL`; `cleanExplanation(value: unknown): string | null` (trims, empty → null, cuts at 500); `validQuestion` accepts `explanation` undefined, null or a string up to 500; `validateDraft` returns every question with `explanation: string | null`; `generateQuiz` and `generateQuizFromMaterial` ask for it.
- [ ] Failing tests: migration adds the column and the summary columns, and runs twice; create and update store and return explanations (empty string stored as NULL); over 500 characters → 400; `validateDraft` turns a numeric/oversized/missing explanation into a clean value without rejecting the draft; both generators' prompts ask for an explanation and their results carry it.
### Task 2: Explanations reach the players
**Files:** Modify `backend/src/socket/handlers/endQuestion.ts`, `services/gameSnapshot.ts`, `types/socket.types.ts`; Test `backend/tests/explanations-live.test.cjs`.
**Interfaces:** Produces `question_end.explanation: string | null` and `reconciled.explanation: string | null` (results phase only, `null` in every other phase).
- [ ] Failing tests (existing game harness): `question_end` carries the closed question's own explanation; a question without one gives `null`; `question_start` never contains it; a player reconnecting in the results phase gets it, and in the question phase gets `null`.
### Task 3: Weak-spots summary (backend)
**Files:** Create `backend/src/services/weakSpots.ts`, `backend/src/controllers/game/summary.ts`, `backend/tests/weak-spots.test.cjs`; Modify `routes/gameRoutes.ts`, `middleware/rateLimiter.ts`, `controllers/game/report.ts`, `backend/openapi.yaml`, `tests/openapi.test.cjs` only if needed.
**Interfaces:** Produces `buildSummaryInput(questions): { questions: { number: number; text: string; answered: number; correct: number; optionCounts: number[]; correctOption: string }[] }`; `summariseWeakSpots(input): Promise<string[]>` (exactly three strings, each at most 250 characters); `POST /api/game/:pin/summary` body `{ regenerate?: boolean }` → `200 { bullets: string[]; generatedAt: string; cached: boolean }`; `GET /api/game/:pin/report` gains `summary: { bullets: string[]; generatedAt: string } | null`.
- [ ] Failing tests: the input holds question text and counts and nothing from `participants` (no nicknames or ids anywhere in the prompt); owner only, finished game only; nobody answered → 422; first call generates and stores, second returns the cache without calling the model; `regenerate` calls again and replaces it; a failed call keeps the earlier summary; a malformed model reply (not three bullets) fails cleanly; two simultaneous requests → one model call and one `409`; the report returns the cached summary.
### Task 4: Frontend C2
**Files:** Modify `frontend/src/types/index.ts`, `types/socket.ts`, `store/useGameStore.ts`, `hooks/useGameSocket.ts`, `pages/usePlayerGame.ts`, `pages/PlayerGamePage.tsx`, `components/player/ResultView.tsx`, `components/host/DraftReview.tsx`, `components/host/QuizEditor.tsx`; Create `frontend/src/services/explanation.ts` and test.
**Interfaces:** Produces `explanationText(value: string | null | undefined): string | null` (null for empty/blank), `EXPLANATION_MAX = 500`.
- [ ] Failing Vitest tests for `explanationText`; then explanation field in draft review and the editor (counter, 500 max), "Why:" block on the player result screen only when present.
### Task 5: Frontend C3
**Files:** Modify `frontend/src/services/api.ts`, `types/index.ts`, `pages/PastResultsPage.tsx`; Create `frontend/src/services/summary.ts` and test.
**Interfaces:** Produces `summarise(pin, regenerate): Promise<{bullets, generatedAt, cached}>` and `summaryNotice(error): string`.
- [ ] Failing tests for the API call and message mapping; then the "Summarise for me" button on the report with the three bullets, "Regenerate", a line saying no names are sent, and clear errors.
### Task 6: End-to-end and docs
**Files:** Modify `e2e/tests/helpers.ts`, `e2e/tests/full-game.spec.ts`; Create `e2e/tests/summary.spec.ts` if the full game spec cannot hold it; README, OpenAPI, roadmap status.
- [ ] A game whose quiz has explanations shows them to players after each question (and none for a question without one); the report's summarise button shows three bullets from a faked summary response, then Regenerate calls again. Full suites, builds, docs.
