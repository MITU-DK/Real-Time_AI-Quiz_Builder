import { describe, expect, it } from 'vitest';
import { waitForDraft, type JobView } from './generation';

const DRAFT = { quiz_title: 'T' };
const script = (...views: JobView[]) => {
  let i = 0;
  return async () => views[Math.min(i++, views.length - 1)];
};
const start = async () => ({ jobId: 'j1' });
const fast = { intervalMs: 1, maxMs: 500 };

describe('waitForDraft', () => {
  it('reports each status in order and resolves with the draft', async () => {
    const seen: string[] = [];
    const draft = await waitForDraft(start, script(
      { id: 'j1', status: 'queued' }, { id: 'j1', status: 'running' }, { id: 'j1', status: 'done', draft: DRAFT },
    ), { ...fast, onStatus: s => { if (seen.at(-1) !== s) seen.push(s); } });
    expect(draft).toEqual(DRAFT);
    expect(seen).toEqual(['queued', 'running']);
  });

  it('throws the job error when the job fails', async () => {
    await expect(waitForDraft(start, script({ id: 'j1', status: 'failed', error: 'nope' }), fast)).rejects.toThrow('nope');
  });

  it('gives up when the job never finishes', async () => {
    await expect(waitForDraft(start, script({ id: 'j1', status: 'running' }), { intervalMs: 1, maxMs: 30 }))
      .rejects.toThrow(/too long/i);
  });

  it('stops polling when cancelled', async () => {
    const controller = new AbortController();
    let polls = 0;
    const getJob = async (): Promise<JobView> => { polls++; if (polls === 2) controller.abort(); return { id: 'j1', status: 'running' }; };
    await expect(waitForDraft(start, getJob, { ...fast, signal: controller.signal })).rejects.toThrow(/cancel/i);
    expect(polls).toBe(2);
  });
});
