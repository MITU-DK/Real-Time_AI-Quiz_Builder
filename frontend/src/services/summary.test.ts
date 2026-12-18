import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { summaryNotice } from './summary';

describe('summaryNotice', () => {
  it('shows the server explanation for a game nobody answered, a summary in progress and a provider failure', () => {
    expect(summaryNotice(new ApiError('Nobody answered any question, so there is nothing to summarise.', 422)))
      .toBe('Nobody answered any question, so there is nothing to summarise.');
    expect(summaryNotice(new ApiError('A summary is already being written. Wait a moment.', 409))).toMatch(/already being written/);
    expect(summaryNotice(new ApiError('The summary could not be written. Please try again.', 502))).toMatch(/could not be written/);
  });
  it('explains the rate limit in its own words', () => {
    expect(summaryNotice(new ApiError('Too many requests', 429))).toMatch(/few minutes/i);
  });
  it('falls back to a plain sentence for anything else', () => {
    expect(summaryNotice(new Error('boom'))).toBe('The summary could not be written. Please try again.');
    expect(summaryNotice('weird')).toBe('The summary could not be written. Please try again.');
  });
});

describe('summarise (API call)', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.set('token', 'abc');
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: () => undefined, removeItem: () => undefined });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('posts the regenerate flag to the game summary endpoint', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ bullets: ['a', 'b', 'c'], generatedAt: 't', cached: false }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { summarise } = await import('./api');
    expect(await summarise('123456', true)).toEqual({ bullets: ['a', 'b', 'c'], generatedAt: 't', cached: false });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/game\/123456\/summary$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ regenerate: true });
    await summarise('123456');
    expect(JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)).toEqual({ regenerate: false });
  });
});
