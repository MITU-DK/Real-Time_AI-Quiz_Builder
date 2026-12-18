import { expect, test } from '@playwright/test';
import { API, CORS, hostSignsUpWithQuiz } from './helpers';
import { makePdf } from './pdf';

// A teacher builds a quiz from their own notes. The refusals run against the real backend (a real 422 for a scanned
// PDF, a real 413 for a big file); only the AI call that writes the questions is faked in the browser.
const NOTES = 'Photosynthesis happens in the chloroplast of plant cells. It turns light into chemical energy, stored as glucose. ' +
  'The mitochondria is the organelle that produces most of the cell energy as ATP.';
const MATERIAL_DRAFT = {
  quiz_title: 'Cells from notes', quiz_difficulty: 'easy', time_limit_seconds: 20, points: 100,
  questions: [
    { question_text: 'Where does photosynthesis happen?', options: ['Chloroplast', 'Nucleus', 'Ribosome', 'Membrane'], correct_option_index: 0,
      source_snippet: 'Photosynthesis happens in the chloroplast of plant cells.' },
    { question_text: 'What makes most of the cell energy?', options: ['Golgi', 'Mitochondria', 'Vacuole', 'Wall'], correct_option_index: 1,
      source_snippet: 'The mitochondria is the organelle that produces most of the cell energy as ATP.' },
    { question_text: 'Which organelle stores water?', options: ['Vacuole', 'Nucleus', 'Ribosome', 'Wall'], correct_option_index: 0, source_snippet: null },
  ],
};

test('a teacher makes a quiz from their own notes and checks each question against its source', async ({ page }) => {
  await hostSignsUpWithQuiz(page);
  const token = await page.evaluate(() => localStorage.getItem('token'));
  await page.getByRole('button', { name: /Generate quiz with AI/ }).click();
  await page.getByRole('button', { name: 'My material' }).click();

  let uploads = 0;
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/generate-from-material')) uploads++; });

  // Too big: stopped in the browser with a clear message, nothing is uploaded.
  await page.setInputFiles('#gen-file', { name: 'huge.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
  await page.getByRole('button', { name: /Generate draft|Try again/ }).click();
  await expect(page.getByText('That file is larger than 5 MB.')).toBeVisible();
  expect(uploads).toBe(0);
  await page.getByRole('button', { name: 'Remove' }).click();          // changing the input clears the old message
  await expect(page.getByRole('button', { name: 'Dismiss error' })).toHaveCount(0);

  // A scanned PDF (no text) goes to the real server, which explains why it cannot be used.
  await page.setInputFiles('#gen-file', { name: 'scan.pdf', mimeType: 'application/pdf', buffer: makePdf([[], []]) });
  await page.getByRole('button', { name: /Generate draft|Try again/ }).click();
  await expect(page.getByText(/scanned PDF/)).toBeVisible();
  expect(uploads).toBe(1);
  await page.getByRole('button', { name: 'Dismiss error' }).click();    // dismissing works on its own too
  await expect(page.getByText(/scanned PDF/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove' }).click();

  // The same refusals straight from the API, so the server limits are proven independently of the page.
  const api = (file: { name: string; mimeType: string; buffer: Buffer }) => page.request.post(`${API}/quizzes/generate-from-material`,
    { headers: { Authorization: `Bearer ${token}` }, multipart: { difficulty: 'easy', numQuestions: '3', file } });
  const big = await api({ name: 'big.txt', mimeType: 'text/plain', buffer: Buffer.alloc(5 * 1024 * 1024 + 4096, 'a') });
  expect(big.status()).toBe(413);
  const fake = await api({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('this is plain text, not a PDF') });
  expect(fake.status()).toBe(422);

  // Pasted notes: the question-writing job is faked; the request must carry the notes as form data.
  let sentBody = '';
  await page.route('**/api/quizzes/generate-from-material', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    sentBody = route.request().postData() ?? '';
    await route.fulfill({ status: 202, headers: CORS, body: JSON.stringify({ jobId: 'e2e-material-job' }) });
  });
  await page.route('**/api/jobs/e2e-material-job', route =>
    route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ id: 'e2e-material-job', status: 'done', draft: MATERIAL_DRAFT }) }));
  await page.getByLabel('…or paste your notes').fill(NOTES);
  await page.getByRole('button', { name: /Generate draft|Try again/ }).click();

  // The review screen shows where each question came from, and warns about the one with no source.
  await expect(page.getByLabel('Quiz title')).toHaveValue('Cells from notes');
  expect(sentBody).toContain('chloroplast of plant cells');
  expect(sentBody).toContain('name="difficulty"');
  const found = page.getByTestId('source-snippet');
  await expect(found).toHaveCount(2);
  await expect(found.first()).toContainText('Photosynthesis happens in the chloroplast of plant cells.');
  await expect(found.nth(1)).toContainText('produces most of the cell energy as ATP');
  await expect(page.getByTestId('source-snippet-missing')).toHaveCount(1);
  await expect(page.getByTestId('source-snippet-missing')).toContainText('Check this question carefully');

  // It saves like any other quiz, with the title standing in for the missing topic.
  await page.getByRole('button', { name: 'Save reviewed quiz' }).click();
  await expect(page.getByRole('button', { name: 'Host a game of Cells from notes' })).toBeVisible();
});
