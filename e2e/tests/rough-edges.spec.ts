import { expect, test, type Page } from '@playwright/test';
import { answer, hostSignsUpWithQuiz, join } from './helpers';

// What real people do to a game: press Back, mistype a name, play from far away, close the tab, lose the network.
async function hostGame(page: Page): Promise<string> {
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'Host a game of E2E Colours' }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}/);
  return page.url().match(/\/host\/(\d{6})/)![1];
}
async function joinAgain(player: Page, pin: string, nickname: string) {
  await player.goBack();
  await player.getByLabel('Game PIN').fill(pin);
  await player.getByLabel('Nickname').fill(nickname);
  await player.getByRole('button', { name: 'Join game' }).click();
  await expect(player).toHaveURL(new RegExp(`/play/${pin}`));
}

test('a player can go back and join again, with the same name or a corrected one, before and during the game', async ({ page, browser }) => {
  const pin = await hostGame(page);
  const asha = await join(browser, pin, 'Asha');
  await joinAgain(asha, pin, 'Asha');
  await joinAgain(asha, pin, 'Asha R');
  await expect(page.getByRole('heading', { name: '1 player in' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Asha' })).toHaveText('Asha R');

  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(asha.getByText('Colour of the sky?')).toBeVisible();
  await joinAgain(asha, pin, 'Asha R');
  await answer(asha, 'Blue sky');
});

test('one closed tab does not make the class wait for the full time', async ({ page, browser }) => {
  const pin = await hostGame(page);
  const asha = await join(browser, pin, 'Asha');
  const ben = await join(browser, pin, 'Ben');
  await ben.context().close();
  await expect(page.getByRole('heading', { name: '1 player in' })).toBeVisible();
  await page.waitForTimeout(10_000); // long enough to count as gone
  await page.getByRole('button', { name: 'Start game' }).click();
  await answer(asha, 'Blue sky');
  await expect(asha.getByText(/Correct/i).first()).toBeVisible({ timeout: 4000 }); // the question itself lasts ten seconds
});

test('the clock is measured once the connection is open, so a slow connection does not shorten the questions', async ({ page, browser }) => {
  const pin = await hostGame(page);
  const context = await browser.newContext();
  // Everything the server sends arrives a second late, and what the page sends is written down.
  await context.addInitScript(() => {
    const sent: { at: number; data: string }[] = [];
    (window as unknown as { sent: typeof sent }).sent = sent;
    const Real = window.WebSocket;
    window.WebSocket = class extends Real {
      set onmessage(handler: ((this: WebSocket, ev: MessageEvent) => unknown) | null) {
        super.onmessage = event => { setTimeout(() => handler?.call(this, event), 1000); };
      }
      send(data: string) { sent.push({ at: Date.now(), data: String(data) }); super.send(data); }
    };
  });
  const far = await context.newPage();
  await far.goto('/play');
  await far.getByLabel('Game PIN').fill(pin);
  await far.getByLabel('Nickname').fill('Far away');
  await far.getByRole('button', { name: 'Join game' }).click();
  await expect(far).toHaveURL(new RegExp(`/play/${pin}`), { timeout: 10_000 });
  const syncs = () => far.evaluate(() => (window as unknown as { sent: { at: number; data: string }[] }).sent
    .filter(frame => frame.data.includes('sync_time')).map(frame => frame.at - Number(/"t0":(\d+)/.exec(frame.data)![1])));
  await expect.poll(async () => (await syncs()).length).toBeGreaterThan(0);
  expect(Math.max(...await syncs())).toBeLessThan(200);
});

test('homework is not started over because the network failed once', async ({ page, browser }) => {
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'Assign E2E Colours as homework' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  const student = await (await browser.newContext()).newPage();
  await student.goto((await page.getByTestId('homework-link').textContent())!.trim());
  await student.getByLabel('Your name').fill('Asha');
  await student.getByRole('button', { name: 'Start' }).click();
  await expect(student.getByText('Question 1 of 3')).toBeVisible();

  await student.route('**/api/a/*/attempt', route => route.abort());
  await student.reload();
  await expect(student.getByRole('alert')).toContainText('Please refresh');
  await expect(student.getByLabel('Your name')).toHaveCount(0); // a second start would throw the first attempt away
  await student.unroute('**/api/a/*/attempt');
  await student.reload();
  await expect(student.getByText(/Question \d of 3/)).toBeVisible();
});
