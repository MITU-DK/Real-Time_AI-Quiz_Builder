import { expect, test } from '@playwright/test';
import { API, hostSignsUpWithQuiz } from './helpers';

// A teacher adds an explanation to a saved quiz in the editor, sees it again when reopening, and clears one.
test('explanations can be added, kept and cleared in the quiz editor', async ({ page }) => {
  await hostSignsUpWithQuiz(page);          // saved with explanations on questions 1 and 3 (from the review screen)
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const stored = async () => {
    const list = await (await page.request.get(`${API}/quizzes`, { headers: { Authorization: `Bearer ${token}` } })).json();
    const quiz = await (await page.request.get(`${API}/quizzes/${list.quizzes[0].id}`, { headers: { Authorization: `Bearer ${token}` } })).json();
    return quiz.questions.map((q: { explanation: string | null }) => q.explanation);
  };
  expect(await stored()).toEqual(['Air scatters blue sunlight the most.', null, 'Ripe bananas turn yellow as their green pigment breaks down.']);

  await page.getByRole('button', { name: 'View questions of E2E Colours' }).click();
  await page.getByRole('button', { name: 'Edit quiz' }).click();
  await expect(page.getByLabel('Question 1 explanation')).toHaveValue('Air scatters blue sunlight the most.');
  await expect(page.getByLabel('Question 2 explanation')).toHaveValue('');
  await page.getByLabel('Question 2 explanation').fill('Grass looks green because of chlorophyll.');
  await page.getByLabel('Question 3 explanation').fill('');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Edit quiz' })).toBeVisible();

  expect(await stored()).toEqual(['Air scatters blue sunlight the most.', 'Grass looks green because of chlorophyll.', null]);
});
