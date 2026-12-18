import { expect, test } from '@playwright/test';
import { CORS, DRAFT, hostSignsUpWithQuiz, mockGeneration, registerHost } from './helpers';

// The AI draft must never get stuck: it can be closed and resumed, discarded, survives a refresh, and a generation
// can be cancelled. These are the ways a teacher got trapped on the review screen before.
test('a draft can be closed, resumed, discarded and replaced, and survives a refresh', async ({ page }) => {
  await mockGeneration(page);
  await registerHost(page);

  await page.getByRole('button', { name: /Generate quiz with AI/ }).click();
  await page.getByLabel('Topic').fill('Colours');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('button', { name: 'Save reviewed quiz' })).toBeVisible();

  // Closing keeps the draft, says so, and never leaves the host stuck in the editable form.
  await page.getByRole('button', { name: 'Close generator' }).click();
  await expect(page.getByRole('button', { name: 'Save reviewed quiz' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'You have an unsaved draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume review' }).click();
  await expect(page.getByRole('button', { name: 'Save reviewed quiz' })).toBeVisible();

  // The host's own edits survive closing: coming back shows their wording, not the AI's.
  await page.getByLabel('Quiz title').fill('My own title');
  await page.getByRole('button', { name: 'Close generator' }).click();
  await page.getByRole('button', { name: 'Resume review' }).click();
  await expect(page.getByLabel('Quiz title')).toHaveValue('My own title');

  // Discard returns to the form, with the topic still there, so another try is one click.
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await expect(page.getByRole('button', { name: 'Save reviewed quiz' })).toHaveCount(0);
  await expect(page.getByLabel('Topic')).toHaveValue('Colours');
  await expect(page.getByRole('heading', { name: 'You have an unsaved draft' })).toHaveCount(0);
  await page.getByRole('button', { name: 'My material' }).click();           // other options are usable again
  await expect(page.getByLabel('…or paste your notes')).toBeVisible();
  await page.getByRole('button', { name: 'A topic' }).click();
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('button', { name: 'Save reviewed quiz' })).toBeVisible();

  // A refresh does not lose the draft, and discarding from the bar removes it for good.
  await page.getByRole('button', { name: 'Close generator' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'You have an unsaved draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await expect(page.getByRole('heading', { name: 'You have an unsaved draft' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your quizzes' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'You have an unsaved draft' })).toHaveCount(0);
});

test('a generation can be cancelled, and its late result does not come back', async ({ page }) => {
  let status: 'running' | 'done' = 'running';
  await page.route('**/api/quizzes/generate', route => route.fulfill({ status: 202, headers: CORS, body: JSON.stringify({ jobId: 'slow-job' }) }));
  await page.route('**/api/jobs/slow-job', route => route.fulfill({ status: 200, headers: CORS,
    body: JSON.stringify(status === 'done' ? { id: 'slow-job', status, draft: DRAFT } : { id: 'slow-job', status }) }));
  await registerHost(page);

  await page.getByRole('button', { name: /Generate quiz with AI/ }).click();
  await page.getByLabel('Topic').fill('Colours');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByText('The AI is writing your questions…')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await expect(page.getByRole('button', { name: 'Generate draft' })).toBeEnabled();
  status = 'done';                                      // the job finishes after the host gave up
  await page.waitForTimeout(3500);
  await expect(page.getByRole('button', { name: 'Save reviewed quiz' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'You have an unsaved draft' })).toHaveCount(0);
});

test('archiving a quiz asks first, and cancelling the editor asks when something changed', async ({ page }) => {
  await hostSignsUpWithQuiz(page);

  await page.getByRole('button', { name: 'Archive E2E Colours' }).click();
  await expect(page.getByText('Archive this quiz?')).toBeVisible();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('button', { name: 'Host a game of E2E Colours' })).toBeVisible();

  await page.getByRole('button', { name: 'View questions of E2E Colours' }).click();
  await page.getByRole('button', { name: 'Edit quiz' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();                // nothing changed: closes at once
  await expect(page.getByRole('button', { name: 'Edit quiz' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit quiz' }).click();
  await page.getByLabel('Quiz title').fill('Changed title');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Discard your changes?')).toBeVisible();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Quiz title')).toHaveValue('Changed title');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByRole('heading', { name: 'E2E Colours' })).toBeVisible();

  await page.getByRole('button', { name: 'Dashboard' }).click();
  await page.getByRole('button', { name: 'Archive E2E Colours' }).click();
  await page.getByRole('button', { name: 'Confirm archive E2E Colours' }).click();
  await expect(page.getByRole('button', { name: 'Host a game of E2E Colours' })).toHaveCount(0);
});
