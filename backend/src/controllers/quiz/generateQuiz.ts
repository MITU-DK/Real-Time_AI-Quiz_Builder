import { validText, validCount, validDifficulty } from '../../schemas/quizValidation';
import { Request, Response } from 'express';
import { enqueueGeneration, sameRunningJob } from '../../config/generationQueue';
import { increment } from '../../services/metrics';
import { takeAiWork } from '../../services/aiQuota';

// POST /api/quizzes/generate
// Validates the request and queues a generation job. The draft is fetched later from GET /api/jobs/:id,
// so a slow or failing AI provider never holds this request open.
export const generateQuizController = async (req: Request, res: Response): Promise<void> => {
  const { topic, difficulty, numQuestions = 5 } = req.body ?? {};

  if (!validText(topic, 255) || !validDifficulty(difficulty) || !validCount(numQuestions)) {
    res.status(400).json({ error: 'Use a topic of up to 255 characters, a valid difficulty and 1–20 questions.' });
    return;
  }

  const request = { hostId: req.user!.userId, topic, difficulty, numQuestions };
  const allowance = await takeAiWork(req.user!.userId, 'quiz');
  if (!allowance.ok) {
    const running = await sameRunningJob(request);
    if (running) res.status(409).json({ error: 'A quiz is already being generated. Wait for it to finish.', jobId: running });
    else res.status(429).json({ error: allowance.message });
    return;
  }
  const queued = await enqueueGeneration(request)
    .catch(async (error: unknown) => { await allowance.giveBack(); throw error; });
  if ('busy' in queued) {
    await allowance.giveBack(); // the same quiz again: no new work
    res.status(409).json({ error: 'A quiz is already being generated. Wait for it to finish.', jobId: queued.jobId });
    return;
  }
  increment('generation.enqueued');
  res.status(202).json({ jobId: queued.jobId });
};
