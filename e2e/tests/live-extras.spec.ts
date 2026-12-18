import { expect, test } from '@playwright/test';
import { API, answer, hostSignsUpWithQuiz, join } from './helpers';

// Teams, the streak bonus, reactions and the projector view in one real game: a host and three players in two teams
// (two and one), with a second host window on the read-only projector screen.
test('teams, streak bonus, reactions and the projector view work in a live game', async ({ page, browser }) => {
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'Host a game of E2E Colours' }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}/);
  const pin = page.url().match(/\/host\/(\d{6})/)![1];
  await expect(page.getByRole('link', { name: /Open projector view/ })).toHaveAttribute('href', `/host/${pin}/screen`);

  // Teams on, then three players join and are placed on teams.
  await page.getByRole('button', { name: '2', exact: true }).click();
  await expect(page.getByRole('button', { name: '2', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const ann = await join(browser, pin, 'Ann');
  const bo = await join(browser, pin, 'Bo');
  const cy = await join(browser, pin, 'Cy');
  for (const player of [ann, bo, cy]) await expect(player.getByText(/You're on Team \d/)).toBeVisible();

  // The host decides the split: Ann and Bo on Team 1, Cy alone on Team 2 (an uneven 2 and 1).
  await page.getByLabel('Move Ann to another team').selectOption('0');
  await page.getByLabel('Move Bo to another team').selectOption('0');
  await page.getByLabel('Move Cy to another team').selectOption('1');
  await expect(page.getByRole('region', { name: 'Team 1' })).toContainText('Team 1 (2)');
  await expect(page.getByRole('region', { name: 'Team 2' })).toContainText('Team 2 (1)');
  await expect(cy.getByText("You're on Team 2")).toBeVisible();

  // The projector view shows the same lobby with no controls.
  const screen = await page.context().newPage();
  await screen.goto(`/host/${pin}/screen`);
  await expect(screen.getByText(pin)).toBeVisible();
  await expect(screen.getByRole('region', { name: 'Team 1' })).toContainText('Team 1 (2)');
  await expect(screen.getByRole('button', { name: /Start game/i })).toHaveCount(0);
  await expect(screen.getByRole('group', { name: 'Teams' })).toHaveCount(0);

  // A reaction from a player floats on both host screens.
  await ann.getByRole('button', { name: 'Send 🔥 reaction' }).click();
  await expect(page.getByTestId('reaction').first()).toContainText('🔥');
  await expect(screen.getByTestId('reaction').first()).toContainText('Ann');

  await page.getByRole('button', { name: /Start game/i }).click();

  // Question 1: Ann and Cy right, Bo wrong. Question 2: all right. Question 3: Ann and Bo right, Cy wrong.
  await expect(screen.getByText('Colour of the sky?')).toBeVisible();
  await Promise.all([answer(ann, 'Blue sky'), answer(bo, 'Red sky'), answer(cy, 'Blue sky')]);
  await Promise.all([answer(ann, 'Green grass'), answer(bo, 'Green grass'), answer(cy, 'Green grass')]);
  // Ann has now answered two in a row correctly: +50, shown after the round closes.
  await expect(ann.getByText('🔥 2 in a row · +50 bonus')).toBeVisible();
  await expect(bo.getByText(/in a row/)).toHaveCount(0);    // Bo's run was broken on question 1 and restarts at 1
  await Promise.all([answer(ann, 'Yellow banana'), answer(bo, 'Yellow banana'), answer(cy, 'Blue banana')]);

  await expect(page.getByText('Final standings', { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(screen.getByText('Final standings', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Team standings' })).toBeVisible();

  // The stored results agree with an independent calculation of team averages from the players' scores.
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const results = await (await page.request.get(`${API}/game/${pin}/results`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const scoreOf = (name: string) => results.players.find((p: { nickname: string }) => p.nickname === name).score as number;
  const expected = [
    { name: 'Team 1', average: Math.round(((scoreOf('Ann') + scoreOf('Bo')) / 2) * 10) / 10, members: 2 },
    { name: 'Team 2', average: scoreOf('Cy'), members: 1 },
  ].sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
  expect(results.teams.map((t: { name: string; average: number; members: number }) => ({ name: t.name, average: t.average, members: t.members }))).toEqual(expected);
  expect(scoreOf('Ann')).toBeGreaterThan(scoreOf('Bo'));      // Ann earned the streak bonus on top of the same answers

  // Host, projector and a player all show the same winning team and average.
  const winner = expected[0];
  const standings = (view: typeof page) => view.getByRole('region', { name: 'Team standings' }).getByRole('listitem').first();
  await expect(standings(page)).toContainText(`1. ${winner.name}`);
  await expect(standings(page)).toContainText(`${winner.average} avg`);
  await expect(standings(screen)).toContainText(`${winner.average} avg`);
  await expect(standings(ann)).toContainText(`${winner.average} avg`);
  await expect(ann.getByText('(your team)')).toBeVisible();
});
