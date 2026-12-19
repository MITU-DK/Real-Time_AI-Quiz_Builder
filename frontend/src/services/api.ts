// REST API Service 
// Thin fetch wrapper for all backend HTTP endpoints.
// Automatically attaches the JWT token from localStorage.

import type { JobView } from './generation';
import { libraryPath, type LibrarySearch } from './library';
import type {
  AuthResponse, GameReport, GameResultsResponse, HostGameResponse, LibraryPage, LibraryPreview, Quiz, QuestionInput, QuizPage, SessionPage, WeakSpotsSummary,
} from '../types';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

const getHeaders = (): HeadersInit => {
  const headers: HeadersInit = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem('token');
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
};

// Carries the HTTP status so callers can tell a rejected credential (401/403)
// from a transient failure (429, 5xx, network) without parsing messages.
export class ApiError extends Error {
  readonly status: number;
  readonly data: { jobId?: unknown } | null;
  constructor(message: string, status: number, data: { jobId?: unknown } | null = null) {
    super(message);
    this.data = data;
    this.name = 'ApiError';
    this.status = status;
  }
}

const FALLBACK_MESSAGES: Record<number, string> = {
  413: 'That request is too large.',
  429: 'Too many requests. Please wait a moment and try again.',
  502: 'The server is temporarily unavailable. Please try again.',
  503: 'The server is temporarily unavailable. Please try again.',
  504: 'The server took too long to respond. Please try again.',
};

// Proxies and body parsers can answer with HTML or plain text, so JSON is parsed defensively.
const handleResponse = async <T>(res: Response): Promise<T> => {
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
  if (!res.ok) {
    const message = (data as { error?: unknown } | null)?.error;
    throw new ApiError(
      typeof message === 'string' ? message : FALLBACK_MESSAGES[res.status] ?? `Request failed (${res.status}).`,
      res.status,
      data as { jobId?: unknown } | null,
    );
  }
  if (data === null) throw new ApiError('The server sent an unreadable response.', res.status);
  return data as T;
};

type RequestOptions = { method?: string; body?: unknown; signal?: AbortSignal; headers?: Record<string, string> };

export const request = <T>(path: string, { method = 'GET', body, signal, headers }: RequestOptions = {}): Promise<T> => {
  const allHeaders: Record<string, string> = { ...(getHeaders() as Record<string, string>), ...headers };
  // Form data (file uploads) carries its own content type with the multipart boundary; setting one here would break it.
  if (body instanceof FormData) delete allHeaders['Content-Type'];
  return fetch(`${API_BASE}${path}`, {
    method,
    headers: allHeaders,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    signal,
  }).then(res => handleResponse<T>(res));
};

export const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

// Auth

export const registerUser = (email: string, password: string, display_name: string) =>
  request<AuthResponse>('/auth/register', { method: 'POST', body: { email, password, display_name } });

export const loginUser = (email: string, password: string) =>
  request<AuthResponse>('/auth/login', { method: 'POST', body: { email, password } });

export const getMe = () => request<AuthResponse['user']>('/auth/me');

// Quizzes

export const getMyQuizzes = (cursor?: number | null) =>
  request<QuizPage>(`/quizzes?limit=24${cursor ? `&cursor=${cursor}` : ''}`);

// If this host already has a generation running the server answers 409 with that job's id, and we simply follow it
// instead of starting a second.
const followRunningJob = async (queue: () => Promise<{ jobId: string }>) => {
  try {
    return await queue();
  } catch (error) {
    const existing = error instanceof ApiError && error.status === 409 ? error.data?.jobId : undefined;
    if (typeof existing === 'string') return { jobId: existing };
    throw error;
  }
};

export const startGeneration = (topic: string, difficulty: string, numQuestions: number = 5) =>
  followRunningJob(() => request<{ jobId: string }>('/quizzes/generate', { method: 'POST', body: { topic, difficulty, numQuestions } }));

// A quiz written from the teacher's own file or pasted text (sent as multipart form data).
export const startMaterialGeneration = (input: { file?: File; text?: string }, difficulty: string, numQuestions: number = 5) => {
  const form = new FormData();
  if (input.file) form.append('file', input.file);
  if (input.text !== undefined) form.append('text', input.text);
  form.append('difficulty', difficulty);
  form.append('numQuestions', String(numQuestions));
  return followRunningJob(() => request<{ jobId: string }>('/quizzes/generate-from-material', { method: 'POST', body: form }));
};

// How much of today's AI allowance this teacher has used.
export type AiUsage = Record<'quiz' | 'rewrite' | 'summary', { used: number; limit: number }>;
export const getUsage = () => request<AiUsage>('/usage');

export const getJob = (jobId: string) => request<JobView>(`/jobs/${encodeURIComponent(jobId)}`);

export type QuizInput = { title: string; topic: string; difficulty: string; questions: QuestionInput[] };

// The passage a question came from is for the host's eyes and is not part of the quiz.
const body = ({ questions, ...quiz }: QuizInput) => ({ ...quiz, questions: questions.map(q => ({ ...q, source_snippet: undefined })) });

export const saveQuiz = (quiz: QuizInput) => request<{ quiz: Quiz }>('/quizzes', { method: 'POST', body: body(quiz) });

export const duplicateQuiz = (id: number) => request<{ quiz: Quiz }>(`/quizzes/${id}/duplicate`, { method: 'POST' });

// The public library. Reading it needs no account.

export const getLibrary = (search: LibrarySearch, cursor?: string | null, signal?: AbortSignal) =>
  request<LibraryPage>(libraryPath(search, cursor), { signal });

export const getLibraryQuiz = (id: string, signal?: AbortSignal) => request<LibraryPreview>(`/library/${encodeURIComponent(id)}`, { signal });

export const copyFromLibrary = (id: number) => request<{ quiz: Quiz }>(`/library/${id}/copy`, { method: 'POST' });

export const setPublished = (id: number, published: boolean) =>
  request<{ published_at: string | null }>(`/quizzes/${id}/publication`, { method: 'PUT', body: { published } });

// Asks the AI for a replacement for one multiple choice question. `avoid` holds the quiz's other questions.
export const rewriteQuestion = (topic: string, difficulty: string, question: QuestionInput, avoid: string[]) =>
  request<{ question: { question_text: string; options: string[]; correct_option_index: number; explanation: string | null } }>(
    '/quizzes/regenerate-question', { method: 'POST', body: { topic, difficulty, question: { ...question, source_snippet: undefined }, avoid } });

export const imageUrl = (id: string) => `${API_BASE}/images/${id}`;

export const deleteQuiz = (id: number) => request<{ message: string }>(`/quizzes/${id}`, { method: 'DELETE' });

export const updateQuiz = (id: number, quiz: QuizInput) => request<Quiz>(`/quizzes/${id}`, { method: 'PUT', body: body(quiz) });

export const getQuizById = (id: number, signal?: AbortSignal) => request<Quiz>(`/quizzes/${id}`, { signal });

// Game

export const hostGame = (quizId: number) =>
  request<HostGameResponse>('/game/host', { method: 'POST', body: { quizId } });

export const listSessions = (cursor?: number | null) =>
  request<SessionPage>(`/game/sessions?limit=10${cursor ? `&cursor=${cursor}` : ''}`);

// Asks for the AI weak-spots summary of a finished game. The server returns the stored one unless `regenerate` is true.
export const summarise = (pin: string, regenerate = false) =>
  request<WeakSpotsSummary & { cached: boolean }>(`/game/${encodeURIComponent(pin)}/summary`, { method: 'POST', body: { regenerate } });

export const getGameReport = (pin: string, signal?: AbortSignal) =>
  request<GameReport>(`/game/${encodeURIComponent(pin)}/report`, { signal });

export const getGameResults = (pin: string, signal?: AbortSignal) =>
  request<GameResultsResponse>(`/game/${encodeURIComponent(pin)}/results`, { signal });
