# C1: Quiz from the Teacher's Own Material — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** A host uploads a PDF or text file (or pastes text); the AI writes a quiz from that material through the existing queue, and every question carries a verified source snippet the host sees while reviewing the draft.

**Architecture:** `services/material.ts` turns an upload or pasted text into clean text (limits enforced, PDFs read with `pdf-parse`), splits it into chunks and verifies snippets. A new endpoint validates and queues a job whose data carries the text; the worker calls a material-aware generator and strips the text from the job when it ends. The raw file lives only in memory for the request.

**Tech Stack:** Express, multer (memory storage), pdf-parse 2, BullMQ, Groq, React, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (C1).

## Global Constraints

- Upload: PDF or plain text (`.txt`, `.md`), **at most 5 MB and 30 pages**; or pasted text. One file per request.
- Material after extraction: at most **100 000 characters** (ruling: keeps a JSON paste inside the 256 kB body limit and the prompt inside budget; 30 normal pages are about 90 000) and at least **100 non-space characters**, otherwise a clear error.
- File type is decided by content, not by the name or MIME type the browser sent: PDFs start with `%PDF-`; text must be valid UTF-8 with no NUL bytes.
- Raw uploads are never written to disk and never kept; the extracted text is removed from the queue job when the job ends (success or final failure).
- Snippets: the model must copy a short passage (at most 200 characters) from the material; the server keeps a snippet only if it really appears in the source (ignoring case and whitespace differences) and stores the source's own wording; otherwise the question's snippet is `null` and the review screen says so. Snippets are shown in the draft review only and are not stored with the saved quiz.
- Same queue rules as A2: one job per host, the generation rate limit (5 per 5 minutes), failures retried 3 times, generic failure message.
- HTTP errors: `400` bad request fields, `413` file over 5 MB, `422` material problems (no text, scanned PDF, too many pages, too long, unreadable, unsupported type).
- Existing suites keep passing (backend 89, frontend 35, e2e 3). The owner commits at the end.

## Review Focus

1. A scanned/image-only PDF and an empty file give a clear message, not a model call (Task 1/2).
2. A file named `.pdf` that is not a PDF, and a binary file named `.txt`, are refused (Task 1).
3. A 31-page PDF and a file just over 5 MB are refused before any AI call (Task 1/2).
4. A made-up snippet never reaches the teacher as if it were real (Task 3).
5. Text inside the material that tries to give the model instructions cannot change the output shape, and the material is not left in Redis afterwards (Task 2/3).

### Task 1: Material pipeline
**Files:** Create `backend/src/services/material.ts`, `backend/tests/material.test.cjs`, `backend/tests/pdfFixtures.cjs`; Modify `backend/package.json`.
**Interfaces:** Produces `MaterialError { code: 'no_text'|'too_many_pages'|'too_long'|'unreadable'|'unsupported'; status: 422 }`, `extractText(file: { buffer: Buffer; originalname: string }): Promise<string>`, `cleanText(raw: string): string`, `checkMaterial(text: string): string` (cleans and enforces the length rules), `chunkText(text: string, size?: number): string[]`, `selectChunks(chunks: string[], budgetChars: number): string[]`, `findSnippet(source: string, snippet: string): string | null`; constants `MAX_FILE_BYTES`, `MAX_PAGES`, `MAX_MATERIAL_CHARS`.
- [ ] Failing tests: a real one-page PDF and a 3-page PDF give their text; a plain-text and a Markdown file; a PDF with no text (scanned) → `no_text`; an empty text file → `no_text`; 31 pages → `too_many_pages`; a `.pdf` that is not a PDF and a binary `.txt` → `unsupported`; garbage that starts with `%PDF-` → `unreadable`; text over 100 000 chars → `too_long`; chunking splits at paragraph boundaries, never loses text and `selectChunks` spreads evenly and stays within budget; `findSnippet` matches across case and whitespace changes and returns the source's own wording, and returns `null` for an invented one.
### Task 2: Endpoint and queue
**Files:** Create `backend/src/controllers/quiz/generateFromMaterial.ts`, `backend/tests/material-generation.test.cjs`; Modify `backend/src/routes/quizRoutes.ts`, `backend/src/config/generationQueue.ts`, `backend/src/services/generationWorker.ts`, `backend/src/middleware/errorHandler` (only if needed), `backend/openapi.yaml`, `backend/tests/openapi.test.cjs`.
**Interfaces:** Produces `POST /api/quizzes/generate-from-material` (multipart `file`, or JSON `{ text }`; plus `difficulty`, `numQuestions`) → `202 { jobId }`; `GenerationJobData` gains optional `material`; worker passes it to `generateQuizFromMaterial(material, difficulty, numQuestions)` and removes it from the job when the job ends.
- [ ] Failing tests (real app, real Redis queue, generator faked): text upload and pasted text queue a job and the generator receives the cleaned text; a PDF upload; a file just over 5 MB → 413 and nothing queued; a scanned PDF → 422 with a message naming scanned PDFs; empty paste, bad difficulty, missing material → 400/422; two requests from one host → 409; unauthenticated → 401; the job data no longer contains the text after completion and after final failure; the response never echoes the material.
### Task 3: Material-aware generation with verified snippets
**Files:** Modify `backend/src/services/ai.service.ts`; Create `backend/tests/material-ai.test.cjs`.
**Interfaces:** Produces `generateQuizFromMaterial(material: string, difficulty: string, numQuestions: number): Promise<Draft>` where each question has `source_snippet: string | null`.
- [ ] Failing tests with a fake Groq client: the prompt contains the material chunks and the instruction to treat them as data; a snippet that appears (even with different case or spacing) is returned in the source's wording; an invented snippet becomes `null`; a snippet over 200 characters is shortened or nulled; a reply with the wrong question count is rejected; long material is sampled within the prompt budget; the model cannot add other fields to the saved shape.
### Task 4: Frontend
**Files:** Create `frontend/src/services/material.ts`, `frontend/src/services/material.test.ts`; Modify `frontend/src/services/api.ts`, `frontend/src/types/index.ts`, `frontend/src/pages/useDashboard.ts`, `frontend/src/pages/DashboardPage.tsx`, `frontend/src/components/host/DraftReview.tsx`.
**Interfaces:** Produces `checkMaterialInput(input: { file?: { name: string; size: number }; text?: string }): string | null` (client-side message for no input, over 5 MB, wrong type, too short, over 100 000 characters) and `snippetLabel(snippet: string | null | undefined): { kind: 'found' | 'missing'; text: string }`; `startMaterialGeneration(input, difficulty, numQuestions)`.
- [ ] Failing Vitest tests for both helpers; then a "My material" tab in the generator (file picker plus paste box, the same queued/generating/failed states) and the snippet shown next to each question in the review, with a clear warning when there is none.
### Task 5: End-to-end
**Files:** Create `e2e/tests/material.spec.ts`; Modify `e2e/README.md`.
- [ ] Against the real backend: a file over 5 MB and a text-less PDF show their messages and queue nothing; a pasted-text generation (AI faked in the browser) shows the draft with snippets and a warning on a question without one; the quiz saves.
### Task 6: Docs
- [ ] README (feature, limits, API row), OpenAPI, roadmap status, final full checks.
