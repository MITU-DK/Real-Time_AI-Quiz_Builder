# D3 Public library: implementation plan

**Goal:** teachers publish quizzes, anyone can search them, and a signed-in teacher copies one into their own account.
**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (D3 decisions).

## Contract

| Route | Who | Result |
|---|---|---|
| `PUT /api/quizzes/:id/publication` `{published}` | owner | `{published_at}`; repeating it changes nothing |
| `GET /api/library?q=&difficulty=&limit=&cursor=` | anyone | `{quizzes, nextCursor}` |
| `GET /api/library/:id` | anyone | the quiz without answers or explanations; 404 when not published |
| `POST /api/library/:id/copy` | signed-in teacher | `{quiz}`, a private, complete copy |

Pages: `/` landing, `/login`, `/library`, `/library/:id`.

## Tasks (each: failing test, code, suite green)

- [x] 1. Migration 009, publishing, listing, preview, copy. Test: `library.test.cjs`
- [x] 2. Search, index use, pages that stay stable while others publish. Test: `library.test.cjs`
- [x] 3. Pictures of a copied quiz. Test: `library.test.cjs`
- [x] 4. Library, preview, publish panel, landing page. Tests: `library.test.ts`, `library.spec.ts`
- [x] 5. OpenAPI, README, roadmap

## Review focus

- A private, archived or old version of a quiz reaching the library
- An answer, an explanation, an email address or an account id in a public response
- Search text acting as search syntax; words joined by punctuation; scripts other than Latin
- A quiz repeated or skipped between pages
- The address to return to after signing in pointing at another site
