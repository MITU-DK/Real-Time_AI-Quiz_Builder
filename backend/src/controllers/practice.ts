import { Request, Response } from 'express';
import { inTransaction } from '../db/inTransaction';
import { isPin } from '../schemas/params';
import { fitsAnAnswer } from '../schemas/quizValidation';
import { answerCard, collectMistakes, isToken, openList, practiceState, readDay } from '../services/practice';
import { CODE_PATTERN } from './assignment/studentFlow';

const listToken = (req: Request) => req.header('x-practice-token');
const badDay = (res: Response) => res.status(400).json({ error: 'Check the date on this device.' });
const noList = (res: Response) => res.status(404).json({ error: 'This practice list does not exist any more.' });

// POST /api/practice { from, code, token, day } — put the mistakes of a finished game or homework on the list
export const addMistakes = async (req: Request, res: Response): Promise<void> => {
  const { from, code: rawCode, token, day: rawDay } = req.body ?? {};
  const code = typeof rawCode === 'string' ? rawCode.toUpperCase() : '';
  const known = from === 'homework' ? CODE_PATTERN.test(code) : from === 'game' && isPin(code);
  if ((from !== 'homework' && from !== 'game') || typeof rawCode !== 'string' || !isToken(token)) {
    res.status(400).json({ error: 'Send where the mistakes come from: from, code and token.' });
    return;
  }
  const day = readDay(rawDay);
  if (!day) { badDay(res); return; }
  const result = known ? await inTransaction(client => collectMistakes(client, from, code, token, listToken(req), day)) : null;
  if (!result) { res.status(404).json({ error: 'You can practise once the quiz is finished.' }); return; }
  res.status(result.added ? 201 : 200).json(result);
};

// GET /api/practice?day=
export const getPractice = async (req: Request, res: Response): Promise<void> => {
  const day = readDay(req.query.day);
  if (!day) { badDay(res); return; }
  const state = await inTransaction(async client => {
    const listId = await openList(client, listToken(req));
    return listId === null ? null : practiceState(client, listId, day);
  });
  if (!state) { noList(res); return; }
  res.json(state);
};

// POST /api/practice/answer { cardId, day, selectedOptionIndex } or { cardId, day, answer }
export const answerPractice = async (req: Request, res: Response): Promise<void> => {
  const { cardId, selectedOptionIndex, answer, day: rawDay } = req.body ?? {};
  const day = readDay(rawDay);
  if (!day) { badDay(res); return; }
  if (!Number.isSafeInteger(cardId) || cardId < 1 || cardId > 2147483647 || !fitsAnAnswer({ selectedOptionIndex, answer })) {
    res.status(400).json({ error: 'Send cardId and either a selectedOptionIndex from 0 to 3 or an answer.' });
    return;
  }
  const result = await inTransaction(async client => {
    const listId = await openList(client, listToken(req));
    return listId === null ? null : answerCard(client, listId, cardId, JSON.stringify(answer ?? selectedOptionIndex), day);
  });
  if (!result) { noList(res); return; }
  if ('refused' in result) {
    res.status(result.refused!).json({ error: result.refused === 404 ? 'This question is not on your list.' : 'That answer does not fit this question.' });
    return;
  }
  res.json(result);
};

// DELETE /api/practice
export const deletePractice = async (req: Request, res: Response): Promise<void> => {
  const deleted = await inTransaction(async client => {
    const listId = await openList(client, listToken(req));
    if (listId !== null) await client.query('DELETE FROM practice_lists WHERE id = $1', [listId]);
    return listId !== null;
  });
  if (!deleted) { noList(res); return; }
  res.json({ message: 'Practice list deleted.' });
};
