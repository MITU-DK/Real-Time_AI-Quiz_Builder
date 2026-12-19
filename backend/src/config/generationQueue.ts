import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { redis } from './redis';

// Quiz generation runs as a background job instead of inside the HTTP request, so a slow or failing AI provider
// cannot tie up the API and every failure is retried. The queue lives in the same Redis as everything else.
export const QUEUE_NAME = 'quiz-generation';
export const ATTEMPTS = 3;
const RESULT_KEPT_SECONDS = 60 * 60;
const ACTIVE_LOCK_SECONDS = 5 * 60; // safety net only: the lock is released as soon as the job ends

// `material` is the teacher's own text for a quiz made from their material. It exists only while the job is queued
// or running; the worker removes it when the job ends.
export type GenerationJobData = { hostId: number; topic: string; difficulty: string; numQuestions: number; material?: string };
export type JobView = { id: string; status: 'queued' | 'running' | 'done' | 'failed'; draft?: unknown; error?: string };

const prefix = () => process.env.GENERATION_QUEUE_PREFIX || 'bull';
const backoffMs = () => Number(process.env.GENERATION_BACKOFF_MS) || 1000;

// BullMQ opens its own connections from these options. Workers must not give up on blocking commands
// (maxRetriesPerRequest: null); the API side fails fast so a Redis outage becomes an error, not a hung request.
const connection = (forWorker: boolean) => ({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  password: process.env.REDIS_PASSWORD,
  maxRetriesPerRequest: forWorker ? null : 2,
});
export const workerConnection = () => connection(true);
export const queuePrefix = prefix;

let queue: Queue<GenerationJobData> | undefined;
export const generationQueue = (): Queue<GenerationJobData> =>
  (queue ??= new Queue<GenerationJobData>(QUEUE_NAME, { connection: connection(false), prefix: prefix() }));

const lockKey = (hostId: number) => `gen:active:${hostId}`;

const sameRequest = (a: GenerationJobData, b: GenerationJobData) =>
  a.topic === b.topic && a.difficulty === b.difficulty && a.numQuestions === b.numQuestions && a.material === b.material;

// A host has one current generation. Asking for the same quiz again (a double click, a refresh) gets the existing job.
// Asking for a different one replaces it: the page only stops waiting on "Cancel", and must never be handed the old topic's quiz.
export async function enqueueGeneration(data: GenerationJobData): Promise<{ jobId: string } | { busy: true; jobId: string }> {
  const jobId = randomUUID();
  for (let tries = 0; tries < 3; tries++) {
    if (await redis.set(lockKey(data.hostId), jobId, 'EX', ACTIVE_LOCK_SECONDS, 'NX')) {
      try {
        await generationQueue().add('generate', data, {
          jobId,
          attempts: ATTEMPTS,
          backoff: { type: 'exponential', delay: backoffMs() },
          removeOnComplete: { age: RESULT_KEPT_SECONDS },
          removeOnFail: { age: RESULT_KEPT_SECONDS },
        });
      } catch (error) {
        await releaseGenerationLock(data.hostId, jobId);
        throw error;
      }
      return { jobId };
    }
    const existing = await redis.get(lockKey(data.hostId));
    if (!existing) continue;
    const job = await generationQueue().getJob(existing);
    // The lock is taken a moment before the job is stored, so a missing job can be one that is just being added.
    if (!job || sameRequest(job.data, data)) return { busy: true, jobId: existing };
    await job.remove().catch(() => undefined); // one that is already running cannot be removed; it finishes unseen
    await releaseGenerationLock(data.hostId, existing);
  }
  throw new Error('Could not reserve a generation slot.');
}

// The host's current job when it is this same request (a refresh or a double click), so it can be followed for free.
export async function sameRunningJob(data: GenerationJobData): Promise<string | null> {
  const existing = await redis.get(lockKey(data.hostId));
  const job = existing ? await generationQueue().getJob(existing) : undefined;
  return job && sameRequest(job.data, data) ? existing : null;
}

// Only the job that took the lock may release it.
const RELEASE = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
export const releaseGenerationLock = (hostId: number, jobId: string) => redis.eval(RELEASE, 1, lockKey(hostId), jobId);

export const FAILURE_MESSAGE = 'The provider could not produce a valid quiz. Please try again.';

// Jobs are owner-scoped: someone else's job looks exactly like a job that does not exist.
export async function getJobForHost(jobId: string, hostId: number): Promise<JobView | null> {
  const job = await generationQueue().getJob(jobId);
  if (!job || job.data.hostId !== hostId) return null;
  const state = await job.getState();
  if (state === 'completed') {
    // The job may have finished between loading it and asking for its state, so read the result again.
    const finished = await generationQueue().getJob(jobId);
    if (finished?.returnvalue == null) return { id: jobId, status: 'running' };
    return { id: jobId, status: 'done', draft: finished.returnvalue };
  }
  if (state === 'failed') return { id: jobId, status: 'failed', error: FAILURE_MESSAGE };
  return { id: jobId, status: state === 'active' ? 'running' : 'queued' };
}

const workers = new Set<{ close: () => Promise<void> }>();
export const trackWorker = (worker: { close: () => Promise<void> }) => { workers.add(worker); };

export async function closeGeneration(): Promise<void> {
  await Promise.all([...workers].map(worker => worker.close().catch(() => undefined)));
  workers.clear();
  if (queue) { await queue.close().catch(() => undefined); queue = undefined; }
}
