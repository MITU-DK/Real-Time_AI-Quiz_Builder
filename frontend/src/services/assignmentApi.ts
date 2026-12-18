// Homework mode API calls and the attempt-token store. A student has no account: the server hands out an attempt
// token when they start, and this file keeps it in localStorage (one per assignment) so a refresh resumes.

import { answerPayload } from './answers';
import { ApiError, request } from './api';
import type {
  AssignmentInfo, AssignmentSubmissions, AssignmentSummary, AttemptAnswerResult, AttemptState, GameReport, PlayerAnswer,
} from '../types';

const tokenKey = (code: string) => `quizarena.attempt.${code.toUpperCase()}`;

export const saveAttemptToken = (code: string, token: string) => localStorage.setItem(tokenKey(code), token);
export const loadAttemptToken = (code: string) => localStorage.getItem(tokenKey(code));
export const clearAttemptToken = (code: string) => localStorage.removeItem(tokenKey(code));

export const joinErrorMessage = (error: unknown): string => {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'That name is already taken. Please pick another name.';
    if (error.status === 410) return 'This assignment is closed. The deadline has passed.';
    if (error.status === 404) return 'We could not find this assignment. Check the link.';
    if (error.message) return error.message;
  }
  return 'Could not start the assignment. Please try again.';
};

// "2026-12-20T09:05" in the viewer's own time zone, the format a datetime-local input uses.
export const toLocalInputValue = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

// Student side

const base = (code: string) => `/a/${encodeURIComponent(code)}`;
const withToken = (token: string) => ({ 'X-Attempt-Token': token });

export const getAssignmentInfo = (code: string, signal?: AbortSignal) => request<AssignmentInfo>(base(code), { signal });

export const startAttempt = (code: string, nickname: string) =>
  request<{ attemptToken: string; state: AttemptState }>(`${base(code)}/start`, { method: 'POST', body: { nickname } });

export const getAttempt = (code: string, token: string, signal?: AbortSignal) =>
  request<AttemptState>(`${base(code)}/attempt`, { headers: withToken(token), signal });

export const answerQuestion = (code: string, token: string, questionIndex: number, answer: PlayerAnswer) =>
  request<AttemptAnswerResult>(`${base(code)}/answer`, {
    method: 'POST', body: { questionIndex, ...answerPayload(answer) }, headers: withToken(token),
  });

// Host side (signed in)

export const createAssignment = (quizId: number, deadline: string) =>
  request<{ id: number; code: string; deadline: string }>('/assignments', { method: 'POST', body: { quizId, deadline } });

export const listAssignments = (signal?: AbortSignal) =>
  request<{ assignments: AssignmentSummary[] }>('/assignments', { signal });

export const getSubmissions = (id: number, signal?: AbortSignal) =>
  request<AssignmentSubmissions>(`/assignments/${id}/submissions`, { signal });

export const getAssignmentReport = (id: number, signal?: AbortSignal) =>
  request<GameReport>(`/assignments/${id}/report`, { signal });
