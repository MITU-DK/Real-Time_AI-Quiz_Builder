import { Request, Response } from 'express';
import { logger } from '../../services/logger';
import { takeAiWork } from '../../services/aiQuota';
import { rewriteQuestion } from '../../services/ai.service';
import { readQuestion, validDifficulty, validText } from '../../schemas/quizValidation';

// POST /api/quizzes/regenerate-question { topic, difficulty, question, avoid? }
// Writes a replacement for one multiple choice question. Nothing is stored: the host sees it in the editor and decides.
export const regenerateQuestion = async (req: Request, res: Response): Promise<void> => {
  const { topic, difficulty, question, avoid = [] } = req.body ?? {};
  const read = readQuestion(question);
  if (!validText(topic, 255) || !validDifficulty(difficulty) || read?.type !== 'single' ||
      !Array.isArray(avoid) || avoid.length > 20 || !avoid.every(text => validText(text, 1000))) {
    res.status(400).json({ error: 'Send a topic, a difficulty and one complete multiple choice question.' });
    return;
  }
  const allowance = await takeAiWork(req.user!.userId, 'rewrite');
  if (!allowance.ok) { res.status(429).json({ error: allowance.message }); return; }
  try {
    res.status(200).json({ question: await rewriteQuestion({ topic, difficulty, current: read.question_text, avoid }) });
  } catch (error) {
    // The provider's message stays in the log.
    logger.error('question_rewrite_failed', { err: error });
    await allowance.giveBack(); // nothing came of it, so it does not count
    res.status(502).json({ error: 'The AI could not write a new question. Please try again.' });
  }
};
