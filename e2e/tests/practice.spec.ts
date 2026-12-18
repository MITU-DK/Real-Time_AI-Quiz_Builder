import { expect, test } from '@playwright/test';
import { hostSignsUpWithQuiz } from './helpers';

// A student misses questions in homework, and the next day they are back. The browser's clock is moved; the server is real.
test('mistakes from homework come back the next day, and the list opens on another device', async ({ page, browser }) => {
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'Assign E2E Colours as homework' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = (await page.getByTestId('homework-link').textContent())!.trim();

  const context = await browser.newContext({ timezoneId: 'UTC' }); // so that "tomorrow" is never two dates ahead of the server
  const asha = await context.newPage();
  await asha.goto(link);
  await asha.getByLabel('Your name').fill('Asha');
  await asha.getByRole('button', { name: 'Start' }).click();
  for (const [question, option] of [[1, 'Blue sky'], [2, 'Purple grass'], [3, 'Red banana']] as const) {
    await expect(asha.getByText(`Question ${question} of 3`)).toBeVisible();
    await asha.getByRole('button', { name: new RegExp(option) }).click();
  }
  await asha.getByRole('button', { name: 'Practise my mistakes' }).click();
  await expect(asha).toHaveURL(/\/practice$/);
  await expect(asha.getByRole('heading', { name: 'Nothing due today' })).toBeVisible();
  await expect(asha.getByText('2 questions come back tomorrow.')).toBeVisible();

  const tomorrow = await context.newPage();
  await tomorrow.clock.setFixedTime(Date.now() + 86_400_000);
  await tomorrow.goto('/practice');
  await expect(tomorrow.getByText('2 questions left today')).toBeVisible();
  await tomorrow.getByRole('button', { name: /Green grass/ }).click();
  await expect(tomorrow.getByRole('heading', { name: 'Right!' })).toBeVisible();
  await expect(tomorrow.getByText('It comes back in 3 days.')).toBeVisible();
  await tomorrow.getByRole('button', { name: 'Next question' }).click();
  await expect(tomorrow.getByText('1 question left today')).toBeVisible();
  await tomorrow.getByRole('button', { name: /Red banana/ }).click();
  await expect(tomorrow.getByRole('heading', { name: 'Not quite' })).toBeVisible();
  await expect(tomorrow.getByText('Yellow banana')).toBeVisible();
  await expect(tomorrow.getByText('It comes back tomorrow.')).toBeVisible();
  await tomorrow.getByRole('button', { name: 'Finish' }).click();
  await expect(tomorrow.getByText('1 question comes back tomorrow.')).toBeVisible();

  // The personal link opens the same list in another browser and does not stay in the address bar.
  const personal = await tomorrow.getByLabel('Your personal link').inputValue();
  const phone = await (await browser.newContext({ timezoneId: 'UTC' })).newPage();
  await phone.goto(personal);
  await expect(phone.getByText('of 2 questions learned')).toBeVisible();
  await expect(phone).toHaveURL(/\/practice$/);

  await phone.getByRole('button', { name: 'Delete my practice list' }).click();
  await phone.getByRole('button', { name: 'Delete list' }).click();
  await expect(phone.getByRole('heading', { name: 'Practise your mistakes' })).toBeVisible();
  await asha.reload();
  await expect(asha.getByRole('alert')).toContainText('does not exist any more');
});
