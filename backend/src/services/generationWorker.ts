import { Worker } from 'bullmq';
import { logger } from './logger';
import { increment } from './metrics';
import { generateQuiz } from './ai.service';
import { ATTEMPTS, GenerationJobData, QUEUE_NAME, queuePrefix, releaseGenerationLock, trackWorker, workerConnection } from '../config/generationQueue';

type Generate = (topic: string, difficulty: string, numQuestions: number) => Promise<unknown>;
export type WorkerOptions = { timeoutMs?: number; concurrency?: number };

const withTimeout = <T,>(work: Promise<T>, ms: number): Promise<T> => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('generation attempt timed out')), ms);
  work.then(
    value => { clearTimeout(timer); resolve(value); },
    error => { clearTimeout(timer); reject(error); });
});

// Runs generation jobs: each attempt is time-limited, failures retry with exponential backoff (set when the job is
// queued), and the host's slot is freed once the job has finished for good. Runs inside the API by default;
// `npm run worker` starts it alone so generation can scale separately from the web tier.
export function startGenerationWorker(generate: Generate = generateQuiz, options: WorkerOptions = {}): Worker<GenerationJobData> {
  const timeoutMs = options.timeoutMs ?? (Number(process.env.GENERATION_TIMEOUT_MS) || 45_000);
  const worker = new Worker<GenerationJobData>(QUEUE_NAME,
    async job => withTimeout(generate(job.data.topic, job.data.difficulty, job.data.numQuestions), timeoutMs),
    { connection: workerConnection(), prefix: queuePrefix(), concurrency: options.concurrency ?? 4 });

  worker.on('completed', job => {
    increment('generation.completed');
    void releaseGenerationLock(job.data.hostId, job.id!).catch(() => undefined);
  });
  worker.on('failed', (job, error) => {
    if (!job) return;
    const final = job.attemptsMade >= (job.opts.attempts ?? ATTEMPTS);
    increment(final ? 'generation.failed' : 'generation.retried');
    // Topic and owner are left out of the log on purpose; the job id is enough to correlate.
    logger.warn(final ? 'generation_failed' : 'generation_retry', { jobId: job.id, attempt: job.attemptsMade, err: error });
    if (final) void releaseGenerationLock(job.data.hostId, job.id!).catch(() => undefined);
  });
  worker.on('error', error => logger.error('generation_worker_error', { err: error }));
  trackWorker(worker);
  return worker;
}
