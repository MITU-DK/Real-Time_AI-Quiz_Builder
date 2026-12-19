import type { QuizDraft } from '../types';

// Quiz generation is a background job: start it, then poll until it is done, has failed, or took too long.
export type JobStatus = 'queued' | 'running' | 'done' | 'failed';
export type JobView = { id: string; status: JobStatus; draft?: unknown; error?: string };

type Options = {
  intervalMs?: number;
  maxMs?: number;
  onStatus?: (status: 'queued' | 'running') => void;
  signal?: AbortSignal;
};

// A lost request, a busy server or a restart says nothing about the job: it keeps running, so keep asking. Any other answer
// (signed out, no such job) is final.
const isPassing = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status !== 'number' || status === 408 || status === 429 || status >= 500;
};

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function waitForDraft(
  start: () => Promise<{ jobId: string }>,
  getJob: (jobId: string) => Promise<JobView>,
  { intervalMs = 1500, maxMs = 180_000, onStatus, signal }: Options = {},
): Promise<QuizDraft> {
  const { jobId } = await start();
  const deadline = Date.now() + maxMs;
  for (;;) {
    if (signal?.aborted) throw new Error('Generation was cancelled.');
    const job = await getJob(jobId).catch((error: unknown) => {
      if (!isPassing(error)) throw error;
      return null;
    });
    if (job?.status === 'done') return job.draft as QuizDraft;
    if (job?.status === 'failed') throw new Error(job.error || 'The quiz could not be generated. Please try again.');
    if (job) onStatus?.(job.status);
    if (signal?.aborted) throw new Error('Generation was cancelled.');
    if (Date.now() + intervalMs > deadline) throw new Error('Generating the quiz is taking too long. Please try again.');
    await wait(intervalMs);
  }
}
