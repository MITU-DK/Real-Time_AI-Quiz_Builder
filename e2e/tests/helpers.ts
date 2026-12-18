import { expect, type Browser, type Page } from '@playwright/test';

// Shared by the end-to-end specs. Only the AI endpoints are faked, in the browser, so no provider key is needed.
export const API = 'http://localhost:3001/api';

export const DRAFT = {
  quiz_title: 'E2E Colours',
  quiz_difficulty: 'easy',
  time_limit_seconds: 10,
  points: 100,
  questions: [
    { question_text: 'Colour of the sky?', options: ['Blue sky', 'Green sky', 'Red sky', 'Pink sky'], correct_option_index: 0 },
    { question_text: 'Colour of grass?', options: ['Purple grass', 'Green grass', 'Black grass', 'White grass'], correct_option_index: 1 },
    { question_text: 'Colour of a ripe banana?', options: ['Blue banana', 'Red banana', 'Yellow banana', 'Grey banana'], correct_option_index: 2 },
  ],
};

const CORS = { 'access-control-allow-origin': 'http://localhost:5173', 'content-type': 'application/json' };

export async function mockGeneration(page: Page) {
  await page.route('**/api/quizzes/generate', route =>
    route.fulfill({ status: 202, headers: CORS, body: JSON.stringify({ jobId: 'e2e-job' }) }));
  await page.route('**/api/jobs/e2e-job', route =>
    route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ id: 'e2e-job', status: 'done', draft: DRAFT }) }));
}

// A new teacher registers, generates the (mocked) quiz, reviews and saves it. Ends on the dashboard.
export async function hostSignsUpWithQuiz(page: Page) {
  const stamp = Date.now();
  await mockGeneration(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Register' }).click();
  await page.getByLabel('Display Name').fill('E2E Host');
  await page.getByLabel('Email').fill(`e2e-${stamp}@example.test`);
  await page.getByLabel('Secret Key').fill(`pw-${stamp}-e2e`);
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.getByRole('button', { name: /Generate Quiz with AI/ }).click();
  await page.getByLabel('Topic').fill('Colours');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await page.getByRole('button', { name: 'Save reviewed quiz' }).click();
  await expect(page.getByRole('button', { name: 'Host a game of E2E Colours' })).toBeVisible();
}

// A player in a fresh browser context joins the game by PIN and lands on the game screen.
export async function join(browser: Browser, pin: string, nickname: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/play');
  await page.getByLabel('Game PIN').fill(pin);
  await page.getByLabel('Nickname').fill(nickname);
  await page.getByRole('button', { name: 'Join game' }).click();
  await expect(page).toHaveURL(new RegExp(`/play/${pin}`));
  return page;
}

// Waits for the question to appear on the player's screen, then taps the option with this text.
export const answer = async (page: Page, optionText: string) => {
  const option = page.getByRole('button', { name: new RegExp(optionText) });
  await expect(option).toBeVisible();
  await option.click();
};
