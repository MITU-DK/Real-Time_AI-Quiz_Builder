import { Request, Response } from 'express';
import { getJobForHost } from '../../config/generationQueue';

const JOB_ID = /^[0-9a-f-]{36}$/;

// GET /api/jobs/:id — status of one of the signed-in host's generation jobs.
export const getJob = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  const job = JOB_ID.test(id) ? await getJobForHost(id, req.user!.userId) : null;
  if (!job) { res.status(404).json({ error: 'Job not found.' }); return; }
  res.status(200).json(job);
};
