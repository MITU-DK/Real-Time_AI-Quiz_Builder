import multer from 'multer';
import { NextFunction, Request, Response } from 'express';
import { validDifficulty } from '../../schemas/quizValidation';
import { enqueueGeneration, sameRunningJob } from '../../config/generationQueue';
import { increment } from '../../services/metrics';
import { takeAiWork } from '../../services/aiQuota';
import { checkMaterial, extractText, MAX_FILE_BYTES, MaterialError } from '../../services/material';

// Uploads stay in memory for the length of the request and are never written to disk. The text field is allowed a few
// more bytes than the character limit because one character can take up to four bytes.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 4, parts: 6, fieldSize: 450_000 },
}).single('file');

// Reads the multipart body and turns the library's limit errors into the API's own messages.
export const receiveMaterial = (req: Request, res: Response, next: NextFunction): void => {
  if (!req.is('multipart/form-data')) {
    res.status(400).json({ error: 'Send the material as multipart/form-data with a "file" or a "text" field.' });
    return;
  }
  upload(req, res, (error?: unknown) => {
    if (!error) { next(); return; }
    if (error instanceof multer.MulterError) {
      const tooBig = error.code === 'LIMIT_FILE_SIZE' || error.code === 'LIMIT_FIELD_VALUE';
      res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'The material is too large. Files can be at most 5 MB.' : 'Send one file in the "file" field, or text in the "text" field.' });
      return;
    }
    next(error);
  });
};

// POST /api/quizzes/generate-from-material
// A quiz written from the teacher's own file or pasted text. The text is extracted and checked here, so a scanned PDF
// or an oversized document is refused straight away; only valid material reaches the queue.
export const generateFromMaterialController = async (req: Request, res: Response): Promise<void> => {
  const { difficulty, numQuestions: rawCount = '5', text } = req.body ?? {};
  const file = req.file;

  const count = typeof rawCount === 'string' && /^\d{1,2}$/.test(rawCount) ? Number(rawCount) : NaN;
  if (!validDifficulty(difficulty) || !(count >= 1 && count <= 20)) {
    res.status(400).json({ error: 'Use a valid difficulty and 1–20 questions.' });
    return;
  }
  if ((file && text !== undefined) || (!file && typeof text !== 'string')) {
    res.status(400).json({ error: 'Send either a file or pasted text, not both and not neither.' });
    return;
  }

  let material: string;
  try {
    material = checkMaterial(file ? await extractText(file) : text);
  } catch (error) {
    if (error instanceof MaterialError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    throw error;
  }

  const request = { hostId: req.user!.userId, topic: '', difficulty, numQuestions: count, material };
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
