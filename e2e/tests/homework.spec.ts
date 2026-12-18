import { expect, test, type Page } from '@playwright/test';
import { hostSignsUpWithQuiz } from './helpers';

// A host assigns a quiz as homework; a student plays alone and refreshes mid-attempt; a second student who picks the
// same name is turned away; the host's pages show exactly what happened. Real browsers, backend and database.
const choose = async (page: Page, optionText: string) => {
  const option = page.getByRole('button', { name: new RegExp(optionText) });
  await expect(option).toBeVisible();
  await option.click();
};

test('a student does homework, resumes after a refresh, and the host sees the submission', async ({ page, browser }) => {
  await hostSignsUpWithQuiz(page);

  // The host creates the assignment and copies the link.
  await page.getByRole('button', { name: 'Assign E2E Colours as homework' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = (await page.getByTestId('homework-link').textContent())!.trim();
  expect(link).toMatch(/\/a\/[A-HJ-NP-Z2-9]{8}$/);

  // Student one starts, answers the first question correctly, then refreshes.
  const asha = await (await browser.newContext()).newPage();
  await asha.goto(link);
  await expect(asha.getByRole('heading', { name: 'E2E Colours' })).toBeVisible();
  await asha.getByLabel('Your name').fill('Asha');
  await asha.getByRole('button', { name: 'Start' }).click();
  await expect(asha.getByText('Question 1 of 3')).toBeVisible();
  await choose(asha, 'Blue sky');
  await expect(asha.getByText('Question 2 of 3')).toBeVisible();
  await expect(asha.getByText(/Correct! \+\d+ points/)).toBeVisible();
  await asha.reload();
  await expect(asha.getByText('Question 2 of 3')).toBeVisible();      // resumed: no name form, same question
  await expect(asha.getByLabel('Your name')).toHaveCount(0);

  // Student two tries the same name in another browser and must pick another one.
  const second = await (await browser.newContext()).newPage();
  await second.goto(link);
  await second.getByLabel('Your name').fill('asha');
  await second.getByRole('button', { name: 'Start' }).click();
  await expect(second.getByRole('alert')).toContainText('pick another name');
  await second.getByLabel('Your name').fill('Ben');
  await second.getByRole('button', { name: 'Start' }).click();
  await expect(second.getByText('Question 1 of 3')).toBeVisible();

  // Student one finishes: a wrong answer, then a right one.
  await choose(asha, 'Purple grass');
  await expect(asha.getByText('Question 3 of 3')).toBeVisible();
  await choose(asha, 'Yellow banana');
  await expect(asha.getByRole('heading', { name: 'All done, Asha!' })).toBeVisible();
  const shown = Number((await asha.getByText(/^\d+ pts$/).textContent())!.replace(' pts', ''));
  expect(shown).toBeGreaterThan(0);

  // The host's page shows the same score, Ben still in progress, and the question counts.
  await page.reload();
  await page.getByRole('button', { name: /View submissions of E2E Colours/ }).click();
  await expect(page).toHaveURL(/\/assignment\/\d+/);
  const rows = page.getByRole('row');
  await expect(rows.filter({ hasText: 'Asha' })).toContainText(`${shown}`);
  await expect(rows.filter({ hasText: 'Asha' })).toContainText('Submitted');
  await expect(rows.filter({ hasText: 'Asha' })).toContainText('3/3');
  await expect(rows.filter({ hasText: 'Ben' })).toContainText('In progress');
  await page.getByRole('tab', { name: 'Questions' }).click();
  await expect(page.getByText('1 answered · 100% correct').first()).toBeVisible();   // question 1
  await expect(page.getByText('1 answered · 0% correct')).toBeVisible();             // question 2 (Asha was wrong)
});
