import { expect, type Browser, type Page } from '@playwright/test';

// Shared by the end-to-end specs. Only the AI endpoints are faked, in the browser, so no provider key is needed.
const SITE = process.env.E2E_BASE_URL;
export const API = SITE ? `${SITE}/api` : `http://localhost:${process.env.E2E_API_PORT || '3001'}/api`;
export const WEB_ORIGIN = SITE ?? `http://localhost:${process.env.E2E_WEB_PORT || '5173'}`;

export const DRAFT = {
  quiz_title: 'E2E Colours',
  quiz_difficulty: 'easy',
  time_limit_seconds: 10,
  points: 100,
  questions: [
    { question_text: 'Colour of the sky?', options: ['Blue sky', 'Green sky', 'Red sky', 'Pink sky'], correct_option_index: 0,
      explanation: 'Air scatters blue sunlight the most.' },
    { question_text: 'Colour of grass?', options: ['Purple grass', 'Green grass', 'Black grass', 'White grass'], correct_option_index: 1 },
    { question_text: 'Colour of a ripe banana?', options: ['Blue banana', 'Red banana', 'Yellow banana', 'Grey banana'], correct_option_index: 2,
      explanation: 'Ripe bananas turn yellow as their green pigment breaks down.' },
  ],
};

export const CORS = { 'access-control-allow-origin': WEB_ORIGIN, 'content-type': 'application/json' };

export async function mockGeneration(page: Page) {
  await page.route('**/api/quizzes/generate', route =>
    route.fulfill({ status: 202, headers: CORS, body: JSON.stringify({ jobId: 'e2e-job' }) }));
  await page.route('**/api/jobs/e2e-job', route =>
    route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ id: 'e2e-job', status: 'done', draft: DRAFT }) }));
}

// A new teacher registers and lands on the dashboard.
export async function registerHost(page: Page) {
  const stamp = Date.now() + Math.floor(Math.random() * 1000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'Register' }).click();
  await page.getByLabel('Display Name').fill('E2E Host');
  await page.getByLabel('Email').fill(`e2e-${stamp}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill(`pw-${stamp}-e2e`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

// A new teacher registers, generates the (mocked) quiz, reviews and saves it. Ends on the dashboard.
export async function hostSignsUpWithQuiz(page: Page) {
  await mockGeneration(page);
  await registerHost(page);
  await page.getByRole('button', { name: /Generate quiz with AI/ }).click();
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
