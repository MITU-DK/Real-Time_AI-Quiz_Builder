import { expect, test, type Page } from '@playwright/test';
import { CORS, hostSignsUpWithQuiz, join, registerHost } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const send = (page: Page) => page.getByRole('button', { name: 'Send answer' }).click();
const tap = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).click();

// A teacher writes a quiz with every question type, two players play it, and the teacher then changes the played quiz.
test('a quiz with every question type is written by hand, played, and changed afterwards', async ({ page, browser }) => {
  test.setTimeout(150_000);
  await registerHost(page);
  await page.getByRole('button', { name: 'Write a quiz' }).click();

  // Saving too early says what is missing.
  await page.getByRole('button', { name: 'Save quiz' }).click();
  await expect(page.getByRole('button', { name: 'Give the quiz a title.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Question 1: write the question.' })).toBeVisible();

  // Changing one's mind about discarding must not save or lose anything.
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByRole('heading', { name: 'Write a quiz' })).toBeVisible();

  await page.getByLabel('Quiz title').fill('Mixed bag');
  await page.getByLabel('Topic').fill('Everything');
  await page.getByLabel('Question 1 text').fill('Which is a fruit?');
  for (const [letter, text] of [['A', 'Apple'], ['B', 'Chair'], ['C', 'Spoon']]) await page.getByLabel(`Question 1 answer ${letter}`).fill(text);
  await page.getByRole('button', { name: 'Remove answer D of question 1' }).click();
  await page.getByLabel('Option A is the correct answer').press(' ');
  await page.getByLabel('Picture for question 1').setInputFiles({ name: 'apple.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByAltText('Picture for this question')).toBeVisible();

  const add = page.getByRole('group', { name: 'Add a question' });
  await add.getByRole('button', { name: 'True or false' }).click();
  await page.getByLabel('Question 2 text').fill('Fire is cold');
  await page.locator('[data-question]').nth(1).getByLabel('Option B is the correct answer').press(' ');
  await add.getByRole('button', { name: 'Choose all that apply' }).click();
  await page.getByLabel('Question 3 text').fill('Which are even?');
  for (const [letter, text] of [['A', 'Two'], ['B', 'Three'], ['C', 'Four'], ['D', 'Five']]) await page.getByLabel(`Question 3 answer ${letter}`).fill(text);
  await page.getByLabel('Option A is a correct answer').press(' ');
  await page.getByLabel('Option C is a correct answer').press(' ');
  await add.getByRole('button', { name: 'Put in order' }).click();
  await page.getByLabel('Question 4 text').fill('Smallest first');
  for (const [letter, text] of [['A', 'Ant'], ['B', 'Cat'], ['C', 'Horse'], ['D', 'Whale']]) await page.getByLabel(`Question 4 answer ${letter}`).fill(text);
  await add.getByRole('button', { name: 'Type the answer' }).click();
  await page.getByLabel('Question 5 text').fill('Capital of France?');
  await page.getByLabel('Question 5 accepted answer 1').fill('Paris');

  // A refresh keeps everything, and a removed question can be brought back.
  await page.reload();
  await expect(page.getByLabel('Question 5 accepted answer 1')).toHaveValue('Paris');
  await page.getByRole('button', { name: 'Remove question 2' }).click();
  await expect(page.getByLabel('Question 2 text')).toHaveValue('Which are even?');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Question 2 text')).toHaveValue('Fire is cold');

  await page.getByRole('button', { name: 'Save quiz' }).click();
  await expect(page.getByRole('heading', { name: 'Mixed bag' })).toBeVisible();
  await page.getByRole('button', { name: 'Dashboard' }).click();
  await expect(page.getByRole('button', { name: 'Write a quiz' })).toBeVisible();     // nothing left unfinished

  // Ann is always right, Bob always wrong.
  await page.getByRole('button', { name: 'Host a game of Mixed bag' }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}/);
  const pin = page.url().match(/\d{6}/)![0];
  const ann = await join(browser, pin, 'Ann');
  const bob = await join(browser, pin, 'Bob');
  await expect(page.getByText('Bob')).toBeVisible();
  await page.getByRole('button', { name: /Start game/i }).click();
  const question = async (text: string) => { for (const p of [page, ann, bob]) await expect(p.getByRole('heading', { name: text })).toBeVisible({ timeout: 20_000 }); };
  const verdicts = async () => {
    await expect(ann.getByRole('heading', { name: 'Correct!' })).toBeVisible();
    await expect(bob.getByRole('heading', { name: 'Wrong!' })).toBeVisible();
  };

  await question('Which is a fruit?');
  await expect(ann.getByAltText('Picture for this question')).toBeVisible();
  await tap(ann, /Apple/); await tap(bob, /Chair/);
  await verdicts();
  await question('Fire is cold');
  await tap(ann, /False/); await tap(bob, /True/);
  await verdicts();
  await question('Which are even?');
  await tap(ann, /Four/); await tap(ann, /Two/); await send(ann);
  await expect(ann.getByText('Two, Four')).toBeVisible();
  await tap(bob, /Two/); await send(bob);
  await verdicts();
  await question('Smallest first');
  for (const animal of [/Ant/, /Cat/, /Horse/, /Whale/]) await tap(ann, animal);
  await send(ann);
  for (const animal of [/Whale/, /Horse/, /Cat/, /Ant/]) await tap(bob, animal);
  await send(bob);
  await verdicts();
  await expect(page.getByRole('list', { name: 'The right order' }).getByRole('listitem')).toHaveText([/Ant/, /Cat/, /Horse/, /Whale/]);
  await question('Capital of France?');
  await ann.getByLabel('Your answer').fill('  pARIS '); await ann.keyboard.press('Enter');
  await bob.getByLabel('Your answer').fill('Rome'); await send(bob);
  await verdicts();
  await expect(bob.getByText('Paris')).toBeVisible();
  await expect(page.getByText('Game over!')).toBeVisible({ timeout: 20_000 });

  // Changing the played quiz does not change the report of the game.
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'View questions of Mixed bag' }).click();
  await page.getByRole('button', { name: 'Edit quiz' }).click();
  await page.getByRole('button', { name: 'Remove question 1' }).click();
  await page.getByRole('button', { name: 'Move question 4 up' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Edit quiz' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Fire is cold', 'Which are even?', 'Capital of France?', 'Smallest first']);
  await page.goto(`/results/${pin}`);
  await page.getByRole('tab', { name: 'Questions' }).or(page.getByRole('button', { name: 'Questions' })).click();
  await expect(page.getByRole('heading', { name: 'Which is a fruit?' })).toBeVisible();
  await expect(page.getByText('rome')).toBeVisible();                                 // the most common typed answers

  // The same question types as homework, now in the edited order.
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Assign Mixed bag as homework' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = (await page.getByTestId('homework-link').textContent())!.trim();
  const cy = await (await browser.newContext()).newPage();
  await cy.goto(link);
  await cy.getByLabel('Your name').fill('Cy');
  await cy.getByRole('button', { name: 'Start' }).click();
  await tap(cy, /False/);
  await expect(cy.getByText(/Correct! \+\d+ points/)).toBeVisible();
  await expect(cy.getByText('Question 2 of 4')).toBeVisible();
  await tap(cy, /Three/); await send(cy);
  await expect(cy.getByText('The answer was Two, Four.')).toBeVisible();
  await cy.getByLabel('Your answer').fill('paris'); await send(cy);
  await expect(cy.getByText('Question 4 of 4')).toBeVisible();
  await expect(cy.getByText(/Correct! \+\d+ points/)).toBeVisible();
  await tap(cy, /Whale/); await tap(cy, 'Start over');
  for (const animal of [/Ant/, /Cat/, /Horse/, /Whale/]) await tap(cy, animal);
  await send(cy);
  await expect(cy.getByRole('heading', { name: 'All done, Cy!' })).toBeVisible();
});

test('a quiz can be duplicated, one question rewritten by the AI, and leaving with changes asks first', async ({ page }) => {
  await page.route('**/api/quizzes/regenerate-question', route => route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({
    question: { question_text: 'Colour of snow?', options: ['White', 'Black', 'Red', 'Blue'], correct_option_index: 0, explanation: null } }) }));
  await hostSignsUpWithQuiz(page);
  await page.getByRole('button', { name: 'Duplicate E2E Colours' }).click();
  await expect(page.getByRole('heading', { name: 'Copy of E2E Colours' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit quiz' }).click();
  await page.locator('[data-question]').first().getByRole('button', { name: 'Rewrite with AI' }).click();
  await expect(page.getByLabel('Question 1 text')).toHaveValue('Colour of snow?');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Question 1 text')).toHaveValue('Colour of the sky?');

  await page.getByLabel('Question 1 text').fill('Changed');
  await page.getByRole('button', { name: 'Dashboard' }).click();
  await expect(page.getByText('Discard your changes?')).toBeVisible();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByRole('button', { name: 'Host a game of Copy of E2E Colours' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Host a game of E2E Colours' })).toBeVisible();
});
