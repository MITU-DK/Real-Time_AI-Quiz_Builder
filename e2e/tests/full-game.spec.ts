import { expect, test } from '@playwright/test';
import { API, answer, hostSignsUpWithQuiz, join } from './helpers';

// One host and two players play a complete three-question game in real browsers against the real backend and
// database. Only the AI endpoints are faked (in the browser), so the test needs no provider key.
test('a host runs a full game for two players and the standings match the stored results', async ({ page, browser }) => {
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'Host a game of E2E Colours' }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}/);
  const pin = page.url().match(/\/host\/(\d{6})/)![1];

  // Two players join from separate browser contexts.
  const ann = await join(browser, pin, 'Ann');
  const bob = await join(browser, pin, 'Bob');
  await expect(page.getByText('Ann')).toBeVisible();
  await expect(page.getByText('Bob')).toBeVisible();
  await page.getByRole('button', { name: /Start Game/ }).click();

  // Ann answers everything correctly; Bob gets the first one wrong.
  await Promise.all([answer(ann, 'Blue sky'), answer(bob, 'Red sky')]);
  await Promise.all([answer(ann, 'Green grass'), answer(bob, 'Green grass')]);
  await Promise.all([answer(ann, 'Yellow banana'), answer(bob, 'Yellow banana')]);

  await expect(ann.getByText('Game Over!')).toBeVisible({ timeout: 60_000 });
  await expect(bob.getByText('Game Over!')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Final standings', { exact: true })).toBeVisible();

  // What each player was shown must equal what the server stored.
  const token = await page.evaluate(() => localStorage.getItem('token'));
  const headers = { Authorization: `Bearer ${token}` };
  const results = await (await page.request.get(`${API}/game/${pin}/results`, { headers })).json();
  expect(results.players).toHaveLength(2);
  for (const [view, name] of [[ann, 'Ann'], [bob, 'Bob']] as const) {
    const stored = results.players.find((p: { nickname: string }) => p.nickname === name);
    await expect(view.getByText(`#${stored.finalRank}`, { exact: true })).toBeVisible();
    await expect(view.getByText(`${stored.score} pts`, { exact: true })).toBeVisible();
  }
  const [first, second] = results.players;
  expect([first.nickname, second.nickname]).toEqual(['Ann', 'Bob']);
  expect(first.score).toBeGreaterThan(second.score);

  // The report counts exactly what was played.
  const report = await (await page.request.get(`${API}/game/${pin}/report`, { headers })).json();
  expect(report.questions.map((q: { answered: number }) => q.answered)).toEqual([2, 2, 2]);
  expect(report.questions.map((q: { correctPercent: number }) => q.correctPercent)).toEqual([50, 100, 100]);
  expect(report.questions[0].optionCounts).toEqual([1, 0, 1, 0]);
  expect(report.questions[0].mostChosenWrongOption).toBe(2);
  expect(report.players.map((p: { nickname: string; correctAnswers: number }) => [p.nickname, p.correctAnswers]))
    .toEqual([['Ann', 3], ['Bob', 2]]);

  // And the host's results page shows the same report on its Questions tab.
  await page.goto(`/results/${pin}`);
  await page.getByRole('tab', { name: 'Questions' }).click();
  await expect(page.getByText('2 answered · 50% correct')).toBeVisible();
  await expect(page.getByText('Most chosen wrong answer: C')).toBeVisible();
});
