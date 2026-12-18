import { expect, test } from '@playwright/test';
import { API, CORS, answer, hostSignsUpWithQuiz, join } from './helpers';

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
  await page.getByRole('button', { name: /Start game/i }).click();

  // Ann answers everything correctly; Bob gets the first one wrong. Questions 1 and 3 have an explanation, question 2
  // has none: players see "Why: ..." after the round for the first, and nothing at all for the second.
  await Promise.all([answer(ann, 'Blue sky'), answer(bob, 'Red sky')]);
  for (const view of [ann, bob]) await expect(view.getByTestId('explanation')).toContainText('Air scatters blue sunlight the most.');
  await Promise.all([answer(ann, 'Green grass'), answer(bob, 'Green grass')]);
  await expect(ann.getByRole('heading', { name: 'Correct!' })).toBeVisible();
  await expect(ann.getByTestId('explanation')).toHaveCount(0);
  await expect(ann.getByText('null')).toHaveCount(0);
  await Promise.all([answer(ann, 'Yellow banana'), answer(bob, 'Yellow banana')]);
  await expect(ann.getByTestId('explanation')).toContainText('Ripe bananas turn yellow');

  await expect(ann.getByText('Game over!')).toBeVisible({ timeout: 60_000 });
  await expect(bob.getByText('Game over!')).toBeVisible({ timeout: 60_000 });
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

  // Bob's one mistake goes on his practice list; Ann has nothing to practise.
  await ann.getByRole('button', { name: 'Practise my mistakes' }).click();
  await expect(ann.getByText('You got every question right. There is nothing to practise.')).toBeVisible();
  await bob.getByRole('button', { name: 'Practise my mistakes' }).click();
  await expect(bob.getByText('1 question comes back tomorrow.')).toBeVisible();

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

  // "Summarise for me": the AI call is faked in the browser. No summary exists yet, one click writes it, and
  // Regenerate asks again for a new one.
  let asked: boolean[] = [];
  await page.route('**/api/game/*/summary', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    asked.push(JSON.parse(route.request().postData() ?? '{}').regenerate);
    await route.fulfill({ status: 200, headers: CORS,
      body: JSON.stringify({ bullets: [`Summary ${asked.length}: Q1 was missed by half the class.`, 'Q2 and Q3 went well.', 'Revisit why the sky looks blue.'], generatedAt: new Date().toISOString(), cached: false }) });
  });
  await expect(page.getByTestId('weak-spots')).toHaveCount(0);
  await page.getByRole('button', { name: 'Summarise for me' }).click();
  await expect(page.getByTestId('weak-spots').getByRole('listitem')).toHaveCount(3);
  await expect(page.getByTestId('weak-spots')).toContainText('Summary 1: Q1 was missed by half the class.');
  await expect(page.getByText('No names are sent')).toBeVisible();
  await page.getByRole('button', { name: 'Regenerate' }).click();
  await expect(page.getByTestId('weak-spots')).toContainText('Summary 2');
  expect(asked).toEqual([false, true]);
});
