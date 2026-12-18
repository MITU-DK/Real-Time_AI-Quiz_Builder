# D4 Smart practice: implementation plan

**Goal:** questions a student got wrong come back after 1, 3 and 7 days.
**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (D4 decisions).

## Contract

Public routes. `day` is the student's date (`YYYY-MM-DD`). The list token goes in the `X-Practice-Token` header.

| Route | Body | Result |
|---|---|---|
| `POST /api/practice` | `{from: 'homework' or 'game', code, token, day}` | `{practiceToken, mistakes, added}`; token is null when there is nothing to practise; 404 when not finished or not theirs |
| `GET /api/practice?day=` | | state: `{due, learned, total, next: {day, count} or null, card or null}` |
| `POST /api/practice/answer` | `{cardId, day, selectedOptionIndex or answer}` | `{status: 'accepted' or 'not_due', correct, correctOptionIndex, correctAnswer, explanation, nextDay, state}` |
| `DELETE /api/practice` | | the list is gone |

## Tasks (each: failing test, code, suite green)

- [x] 1. The rule as a pure function, migration 010. Test: `practice.test.cjs`
- [x] 2. Collecting mistakes from homework and live games. Test: `practice.test.cjs`
- [x] 3. Answering, double taps, every question type, deleting. Test: `practice.test.cjs`
- [x] 4. Practice page, buttons after a game and after homework. Tests: `practice.test.ts`, `practice.spec.ts`
- [x] 5. OpenAPI, README, roadmap

## Review focus

- The right answer reaching the browser before the student answers
- Mistakes collected twice, or progress lost by pressing the button again
- Two taps moving a question two steps
- A quiz edited or archived after the game
- Dates around midnight and at the edges of the world's time zones
