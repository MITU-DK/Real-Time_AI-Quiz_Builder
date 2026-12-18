import { expect, test } from '@playwright/test';
import { hostSignsUpWithQuiz } from './helpers';

// A teacher publishes a quiz; a visitor finds it, opens an account to copy it, and gets an independent quiz with its answers.
test('a quiz is published, found, copied by a new teacher, and made private again', async ({ page, browser }) => {
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'View questions of E2E Colours' }).click();
  await expect(page.getByText('Only you can see this quiz')).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/library?q=colours');
  await expect(visitor.getByRole('heading', { name: 'No quiz matches that' })).toBeVisible();

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText(/see your name, E2E Host/)).toBeVisible();
  await page.getByRole('button', { name: 'Publish quiz' }).click();
  await expect(page.getByText('In the public library')).toBeVisible();

  await visitor.goto('/');
  await visitor.getByRole('button', { name: /Venus/ }).click();
  await expect(visitor.getByText(/Right\./)).toBeVisible();
  await visitor.getByRole('link', { name: 'Browse all quizzes' }).click();
  await visitor.getByLabel('Search the library').fill('e2e col');
  await expect(visitor).toHaveURL(/q=e2e/);
  await visitor.getByRole('link', { name: 'E2E Colours' }).click();
  await expect(visitor.getByRole('heading', { name: 'E2E Colours' })).toBeVisible();
  await expect(visitor.getByRole('listitem').first()).toBeVisible();
  await expect(visitor.getByText('Correct', { exact: true })).toHaveCount(0);

  await visitor.getByRole('link', { name: 'Sign in to copy' }).click();
  await visitor.getByRole('button', { name: 'Register' }).click();
  await visitor.getByLabel('Display Name').fill('Second Teacher');
  await visitor.getByLabel('Email').fill(`e2e-copy-${Date.now()}@example.test`);
  await visitor.getByLabel('Password', { exact: true }).fill(`pw-${Date.now()}-e2e`);
  await visitor.getByRole('button', { name: 'Create account' }).click();
  await visitor.getByRole('button', { name: 'Copy to my quizzes' }).click();
  await expect(visitor).toHaveURL(/\/quiz\/\d+/);
  await expect(visitor.getByText('Only you can see this quiz')).toBeVisible();
  await expect(visitor.getByText('Correct', { exact: true }).first()).toBeVisible();

  await page.getByRole('link', { name: 'See it in the library' }).click();
  await expect(page.getByText('Copied by 1 teacher')).toBeVisible();
  const address = page.url();
  await page.goBack();
  await page.getByRole('button', { name: 'Make private' }).click();
  await expect(page.getByText('Only you can see this quiz')).toBeVisible();
  await page.goto(address);
  await expect(page.getByRole('alert')).toContainText('not in the library');
  await visitor.reload();
  await expect(visitor.getByRole('heading', { name: 'E2E Colours' })).toBeVisible();
});
