import { beforeEach, describe, expect, it } from 'vitest';
import { clearDraft, generatorReducer, initialGenerator, loadDraft, saveDraft, type GeneratorState } from './generator';
import type { QuizDraft } from '../types';

const draft: QuizDraft = { quiz_title: 'Sorting', quiz_difficulty: 'easy', time_limit_seconds: 20, points: 100,
  questions: [{ question_text: 'Q?', options: ['a', 'b', 'c', 'd'], correct_option_index: 1 }] };
const withDraft = (over: Partial<GeneratorState> = {}): GeneratorState => ({ ...initialGenerator, open: true, topic: 'Sorting', draft, ...over });

describe('generatorReducer', () => {
  it('discarding a draft clears it and the stale error, keeps the form so the host can adjust and retry, and stays open', () => {
    const next = generatorReducer(withDraft({ error: 'Could not save the quiz.' }), { type: 'discard' });
    expect(next.draft).toBeNull();
    expect(next.error).toBe('');
    expect(next.status).toBe('idle');
    expect(next.topic).toBe('Sorting');
    expect(next.open).toBe(true);
  });

  it('closing keeps an unsaved draft so work is not lost, and reopening shows it', () => {
    const closed = generatorReducer(withDraft(), { type: 'close' });
    expect(closed.open).toBe(false);
    expect(closed.draft).toBe(draft);
    expect(generatorReducer(closed, { type: 'open' }).draft).toBe(draft);
  });

  it('opening or closing clears a leftover error and a failed status', () => {
    const stale = { ...initialGenerator, open: true, error: 'boom', status: 'failed' as const };
    expect(generatorReducer(stale, { type: 'close' })).toMatchObject({ error: '', status: 'idle' });
    expect(generatorReducer({ ...stale, open: false }, { type: 'open' })).toMatchObject({ error: '', status: 'idle', open: true });
  });

  it('cancelling a running generation returns to idle without an error', () => {
    const running = { ...initialGenerator, open: true, status: 'running' as const };
    expect(generatorReducer(running, { type: 'cancel' })).toMatchObject({ status: 'idle', error: '' });
  });

  it('a finished generation shows the draft; a failed one keeps the form and shows the message', () => {
    expect(generatorReducer({ ...initialGenerator, status: 'running' }, { type: 'generated', draft })).toMatchObject({ draft, status: 'idle' });
    expect(generatorReducer({ ...initialGenerator, status: 'running' }, { type: 'failed', message: 'x' })).toMatchObject({ status: 'failed', error: 'x', draft: null });
  });

  it('switching the source or editing an input clears a failed state', () => {
    const failed = { ...initialGenerator, open: true, status: 'failed' as const, error: 'x' };
    expect(generatorReducer(failed, { type: 'source', source: 'material' })).toMatchObject({ source: 'material', status: 'idle', error: '' });
    expect(generatorReducer(failed, { type: 'topic', topic: 'b' })).toMatchObject({ topic: 'b', status: 'idle', error: '' });
    expect(generatorReducer(failed, { type: 'text', text: 'abc' })).toMatchObject({ materialText: 'abc', status: 'idle', error: '' });
  });

  it('dismissing a failure clears its message and the Try again label, and leaves a running job alone', () => {
    const failed = { ...initialGenerator, open: true, status: 'failed' as const, error: 'That file is larger than 5 MB.' };
    expect(generatorReducer(failed, { type: 'dismiss' })).toMatchObject({ status: 'idle', error: '' });
    const running = { ...initialGenerator, status: 'running' as const };
    expect(generatorReducer(running, { type: 'dismiss' })).toBe(running);
  });

  it('keeps the host\'s edits to the draft, so closing and resuming does not bring back the AI\'s original text', () => {
    const edited = { ...draft, quiz_title: 'My own title' };
    const next = generatorReducer(withDraft({ open: true }), { type: 'edit', draft: edited });
    expect(next.draft).toBe(edited);
    expect(generatorReducer(generatorReducer(next, { type: 'close' }), { type: 'open' }).draft?.quiz_title).toBe('My own title');
    expect(generatorReducer(initialGenerator, { type: 'edit', draft: edited }).draft).toBeNull();   // no draft to edit
  });

  it('saving resets everything and closes the panel', () => {
    const next = generatorReducer(withDraft({ materialText: 'notes', source: 'material' }), { type: 'saved' });
    expect(next).toEqual(initialGenerator);
  });

  it('a generation that was cancelled cannot be revived by its late result', () => {
    const idle = generatorReducer({ ...initialGenerator, status: 'running' }, { type: 'cancel' });
    expect(generatorReducer(idle, { type: 'generated', draft, run: 1, currentRun: 2 })).toBe(idle);
  });
});

describe('draft storage', () => {
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };
  let s: ReturnType<typeof store>;
  beforeEach(() => { s = store(); });

  it('round-trips a draft for one user', () => {
    saveDraft(s, 7, { draft, topic: 'Sorting' });
    expect(loadDraft(s, 7)).toEqual({ draft, topic: 'Sorting' });
  });
  it('never shows one user the draft of another', () => {
    saveDraft(s, 7, { draft, topic: 'Sorting' });
    expect(loadDraft(s, 8)).toBeNull();
  });
  it('treats corrupt or malformed data as no draft', () => {
    s.setItem('quizarena:draft:7', '{nope');
    expect(loadDraft(s, 7)).toBeNull();
    s.setItem('quizarena:draft:7', JSON.stringify({ draft: { questions: 'x' }, topic: 1 }));
    expect(loadDraft(s, 7)).toBeNull();
  });
  it('clearDraft removes it, and a storage that throws never breaks the page', () => {
    saveDraft(s, 7, { draft, topic: '' }); clearDraft(s, 7);
    expect(loadDraft(s, 7)).toBeNull();
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('denied'); } };
    expect(() => { saveDraft(broken, 7, { draft, topic: '' }); clearDraft(broken, 7); }).not.toThrow();
    expect(loadDraft(broken, 7)).toBeNull();
  });
});
