import { expect, test, type Page } from '@playwright/test';
import { API, answer, hostSignsUpWithQuiz, join } from './helpers';

// Which chest holds what is random, so the test plays whatever it gets. Over nine chests a game without a single theft is
// rare (about 1 in 40); every other step is checked each time.
type Haul = { found: number; stole: number; from: string | null };

async function playChest(player: Page, refreshWhileChoosing: boolean): Promise<Haul> {
  await player.getByRole('button', { name: 'Open chest 2' }).click();
  const outcome = player.getByRole('heading', { name: /^(You found|You stole|Steal up to)/ });
  await expect(outcome).toBeVisible();
  if ((await outcome.textContent())!.startsWith('Steal up to')) {
    if (refreshWhileChoosing) {
      await player.reload();
      await expect(player.getByRole('heading', { name: /^Steal up to/ })).toBeVisible();   // still the same open chest
    }
    await player.getByRole('button', { name: /^Rob / }).first().click();
  }
  const text = (await player.getByRole('heading', { name: /^You (found|stole)/ }).textContent())!;
  const theft = text.match(/^You stole (\d+) from (\w+)/);
  return theft ? { found: 0, stole: Number(theft[1]), from: theft[2] } : { found: Number(text.match(/\d+/)![0]), stole: 0, from: null };
}

test('a heist: right answers open chests, thefts move points, and the totals add up', async ({ page, browser }) => {
  test.setTimeout(150_000);
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'Host a game of E2E Colours' }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}/);
  const pin = page.url().match(/\d{6}/)![0];
  const game = page.getByRole('group', { name: 'Game' });
  await expect(game.getByRole('button', { name: 'Classic' })).toHaveAttribute('aria-pressed', 'true');
  const ann = await join(browser, pin, 'Ann');
  await game.getByRole('button', { name: 'Heist' }).click();
  await expect(ann.getByText(/This is a heist/)).toBeVisible();            // already in the lobby
  const bob = await join(browser, pin, 'Bob');
  await expect(bob.getByText(/This is a heist/)).toBeVisible();            // joined afterwards
  const cy = await join(browser, pin, 'Cy');
  await expect(page.getByText('3 players in')).toBeVisible();
  await page.getByRole('button', { name: /Start game/i }).click();

  const players = { Ann: ann, Bob: bob, Cy: cy };
  let found = 0, thefts = 0;
  const rights = ['Blue sky', 'Green grass', 'Yellow banana'], wrongs = ['Pink sky', 'Black grass', 'Grey banana'];
  for (let q = 0; q < 3; q++) {
    // Cy is wrong the first time and gets no chest.
    for (const [name, player] of Object.entries(players)) await answer(player, q === 0 && name === 'Cy' ? wrongs[q] : rights[q]);
    await expect(page.getByRole('heading', { name: 'Heist', exact: true })).toBeVisible({ timeout: 20_000 });
    if (q === 0) await expect(cy.getByRole('heading', { name: 'No chest this time' })).toBeVisible();
    for (const [name, player] of Object.entries(players)) {
      if (q === 0 && name === 'Cy') continue;
      const haul = await playChest(player, name === 'Ann');
      found += haul.found;
      if (haul.stole) thefts++;
      if (haul.from) expect(haul.from).not.toBe(name);
    }
    // Everyone has finished, so the leaderboard comes without waiting for the clock.
    await expect(page.getByRole('heading', { name: 'Leaderboard' })).toBeVisible({ timeout: 5_000 });
    await expect(ann.getByRole('list', { name: 'Your heist' })).toContainText(/You (found|stole) \d+/);
  }
  await expect(page.getByText('Final standings', { exact: true })).toBeVisible({ timeout: 20_000 });

  // Thefts only move points: all final scores together are what was earned by answering plus what was found in chests.
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const results = await (await page.request.get(`${API}/game/${pin}/results`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const total = results.players.reduce((sum: number, p: { score: number }) => sum + p.score, 0);
  const earned = total - found;
  // Eight right answers of up to 100 points, at least half of it each, and streak bonuses of 50 and 100 (Ann, Bob) and 50 (Cy).
  expect(earned).toBeGreaterThanOrEqual(8 * 50 + 350);
  expect(earned).toBeLessThanOrEqual(8 * 100 + 350);
  expect(results.players.every((p: { score: number }) => p.score >= 0)).toBe(true);
  test.info().annotations.push({ type: 'thefts', description: String(thefts) });
});
