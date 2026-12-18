import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
const respond = (status: number, body: string) => vi.fn(async () => new Response(body, { status }));

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('api client', () => {
  it('returns parsed JSON and sends the stored token', async () => {
    store.set('token', 'abc');
    const fetchMock = respond(200, JSON.stringify({ quizzes: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const { getMyQuizzes } = await import('./api');
    expect(await getMyQuizzes()).toEqual({ quizzes: [] });
    const init = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init[1].headers as Record<string, string>).Authorization).toBe('Bearer abc');
  });

  it('surfaces the server message and status', async () => {
    vi.stubGlobal('fetch', respond(409, JSON.stringify({ error: 'An account with this email already exists.' })));
    const { registerUser, ApiError } = await import('./api');
    const error = await registerUser('a@b.co', 'password1', 'A').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as InstanceType<typeof ApiError>).status).toBe(409);
    expect((error as Error).message).toBe('An account with this email already exists.');
  });

  it('gives an actionable message when a proxy answers with HTML', async () => {
    vi.stubGlobal('fetch', respond(502, '<html>Bad gateway</html>'));
    const { getMyQuizzes } = await import('./api');
    await expect(getMyQuizzes()).rejects.toThrow(/temporarily unavailable/);
  });

  it('explains oversized bodies and rate limits', async () => {
    const { saveQuiz } = await import('./api');
    vi.stubGlobal('fetch', respond(413, 'Payload Too Large'));
    await expect(saveQuiz({ title: 't', topic: 't', difficulty: 'easy', questions: [] })).rejects.toThrow(/too large/);
    vi.stubGlobal('fetch', respond(429, ''));
    await expect(saveQuiz({ title: 't', topic: 't', difficulty: 'easy', questions: [] })).rejects.toThrow(/Too many requests/);
  });

  it('rejects an empty success body instead of returning null', async () => {
    vi.stubGlobal('fetch', respond(200, ''));
    const { getMyQuizzes } = await import('./api');
    await expect(getMyQuizzes()).rejects.toThrow(/unreadable/);
  });
});

describe('session hydration', () => {
  const hydrateWith = async (fetchImpl: typeof fetch) => {
    store.set('token', 'abc');
    vi.stubGlobal('fetch', fetchImpl);
    vi.resetModules();
    const { useAuthStore } = await import('../store/useAuthStore');
    await useAuthStore.getState().hydrate();
    return useAuthStore.getState();
  };

  it('keeps the session through an offline refresh and a rate limit', async () => {
    const offline = await hydrateWith(vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(offline.isAuthenticated).toBe(true);
    expect(store.get('token')).toBe('abc');
    const limited = await hydrateWith(respond(429, JSON.stringify({ error: 'Too many requests.' })));
    expect(limited.isAuthenticated).toBe(true);
    expect(store.get('token')).toBe('abc');
  });

  it('ends the session only when the credential is rejected', async () => {
    const state = await hydrateWith(respond(403, JSON.stringify({ error: 'Invalid or expired token.' })));
    expect(state.isAuthenticated).toBe(false);
    expect(store.has('token')).toBe(false);
  });

  it('sends form data as it is, without a JSON content type, and follows a running job on 409', async () => {
    store.set('token', 'abc');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'busy', jobId: 'j9' }), { status: 409 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobId: 'j1' }), { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    const { startMaterialGeneration } = await import('./api');
    expect(await startMaterialGeneration({ text: 'pasted' }, 'easy', 3)).toEqual({ jobId: 'j9' });
    expect(await startMaterialGeneration({ file: new File(['x'], 'a.txt') }, 'hard', 7)).toEqual({ jobId: 'j1' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/quizzes\/generate-from-material$/);
    expect(init.body).toBeInstanceOf(FormData);
    const form = init.body as FormData;
    expect([form.get('text'), form.get('difficulty'), form.get('numQuestions')]).toEqual(['pasted', 'easy', '3']);
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBeUndefined();
    expect(headers.Authorization).toBe('Bearer abc');
    expect(((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as FormData).get('file')).toBeInstanceOf(File);
  });
});
