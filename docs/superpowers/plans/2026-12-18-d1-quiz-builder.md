# D1 Quiz builder: implementation plan

**Goal:** a teacher can write any quiz by hand, with five question types and images, and change a played quiz without changing its old reports.

**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md`, Phase D, D1.

## Shared contract

| type | options | key | a player sends |
|---|---|---|---|
| `single` | 2 to 4 | `correct_option_index` | `selectedOptionIndex` |
| `true_false` | `["True","False"]` | `correct_option_index` | `selectedOptionIndex` |
| `multi` | 2 to 4 | `answer: [0,2]` | `answer: [0,2]` in any order |
| `order` | 3 to 4, stored shuffled | `answer: [2,0,1]`, the right sequence | `answer: [2,0,1]` |
| `text` | `[]` | `answer: ["paris"]`, 1 to 5 accepted | `answer: "Paris"`; case, spacing and width are ignored |

## Tasks (each: failing test, code, suite green)

- [x] 1. Migration 007: types, keys, images, versions, `grade_answer`, constraints. Test: `grading.test.cjs`
- [x] 2. Save, edit with versions, duplicate. Test: `quiz-builder.test.cjs`
- [x] 3. Live game: submit, close, reconnect; no key leaks. Test: `question-types-live.test.cjs`
- [x] 4. Homework and reports for every type. Test: `question-types-homework.test.cjs`
- [x] 5. Images. Test: `images.test.cjs`
- [x] 6. AI rewrite of one question. Test: `regenerate.test.cjs`
- [x] 7. Frontend builder (pure reducer first). Test: `quizBuilder.test.ts`
- [x] 8. Player, host, homework and report screens. Test: `answers.test.ts`
- [x] 9. Browser test of the whole flow, `builder.spec.ts`; OpenAPI, README, roadmap

## Review focus

- A key visible in `question_start`, a mid-question reconnect, or a homework question
- An edit racing a game start; an edit of a quiz with an open lobby
- An answer whose shape does not fit the question type
- A saved quiz pointing at another host's image
- An old client that only knows `selectedOptionIndex`
