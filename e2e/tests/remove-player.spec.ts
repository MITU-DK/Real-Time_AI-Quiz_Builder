import { expect, test } from '@playwright/test';
import { answer, hostSignsUpWithQuiz, join } from './helpers';

// A host removes one player in the lobby and another during the game. Neither can come back; the game goes on without them.
test('the host removes players in the lobby and during the game, and they cannot come back', async ({ page, browser }) => {
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'Host a game of E2E Colours' }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}/);
  const pin = page.url().match(/\/host\/(\d{6})/)![1];

  const asha = await join(browser, pin, 'Asha');
  const rude = await join(browser, pin, 'Rude name');
  const ben = await join(browser, pin, 'Ben');
  await expect(page.getByRole('heading', { name: '3 players in' })).toBeVisible();

  // In the lobby one click is enough: nobody has played yet.
  await page.getByRole('button', { name: 'Remove Rude name' }).click();
  await expect(page.getByRole('heading', { name: '2 players in' })).toBeVisible();
  await expect(rude).toHaveURL(/\/play$/);
  await expect(rude.getByRole('alert')).toHaveText('The host removed you from this game.');
  await rude.getByLabel('Game PIN').fill(pin);
  await rude.getByLabel('Nickname').fill('Rude name');
  await rude.getByRole('button', { name: 'Join game' }).click();
  await expect(rude.getByRole('alert')).toHaveText('The host removed you from this game.');
  // A new tab of the same browser is refused too, even with another name.
  const newTab = await rude.context().newPage();
  await newTab.goto(`/play?pin=${pin}`);
  await newTab.getByLabel('Nickname').fill('Totally new');
  await newTab.getByRole('button', { name: 'Join game' }).click();
  await expect(newTab.getByRole('alert')).toHaveText('The host removed you from this game.');
  await newTab.close();

  // During the game the host opens the player list, and removing asks once.
  await page.getByRole('button', { name: 'Start game' }).click();
  await answer(asha, 'Blue sky');
  await page.getByRole('button', { name: 'Players (2)' }).click();
  await page.getByRole('button', { name: 'Remove Ben' }).click();
  await page.getByRole('button', { name: 'Yes, remove Ben' }).click();
  await expect(ben.getByRole('alert')).toHaveText('The host removed you from this game.');
  // Ben was the one everybody waited for, so the question closes at once.
  await expect(asha.getByText(/Correct/i).first()).toBeVisible({ timeout: 4000 });
  await expect(page.getByRole('button', { name: 'Players (1)' })).toBeVisible();

  // The projector shows no such controls.
  const screen = await page.context().newPage();
  await screen.goto(`/host/${pin}/screen`);
  await expect(screen.getByText(/Leaderboard|Correct answer|Colour of grass/).first()).toBeVisible();
  await expect(screen.getByRole('button', { name: /Players/ })).toHaveCount(0);
});

test('the dashboard says how many AI quizzes are left today, and the limit message is shown as it is', async ({ page }) => {
  await hostSignsUpWithQuiz(page); // generated one (mocked) quiz
  await page.route('**/api/usage', route => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
    body: JSON.stringify({ quiz: { used: 20, limit: 20 }, rewrite: { used: 0, limit: 40 }, summary: { used: 0, limit: 20 } }) }));
  await page.unroute('**/api/quizzes/generate');
  await page.route('**/api/quizzes/generate', route => route.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
    body: JSON.stringify({ error: 'You have used all 20 AI quizzes for today. You get more at midnight UTC.' }) }));
  await page.reload();
  await page.getByRole('button', { name: /Generate quiz with AI/ }).click();
  await expect(page.getByText('0 of 20 AI quizzes left today')).toBeVisible();
  await page.getByLabel('Topic').fill('Volcanoes');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('alert')).toContainText('You have used all 20 AI quizzes for today');
});

test('when the host cancels the lobby, the players are told instead of waiting', async ({ page, browser }) => {
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'Host a game of E2E Colours' }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}/);
  const pin = page.url().match(/\/host\/(\d{6})/)![1];
  const asha = await join(browser, pin, 'Asha');
  await expect(page.getByRole('heading', { name: '1 player in' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(asha).toHaveURL(/\/play$/);
  await expect(asha.getByRole('alert')).toHaveText('The host closed this game.');
});
