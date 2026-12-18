// Smart practice: the API calls, and the token that says whose list it is. A student has no account, so the token is kept
// in this browser and can be saved as a personal link.

import { answerPayload } from './answers';
import { request } from './api';
import type { PlayerAnswer, PracticeAdded, PracticeAnswerResult, PracticeSource, PracticeState } from '../types';

const KEY = 'quizarena.practice';
const DAY_MS = 86_400_000;

export const savePracticeToken = (token: string) => localStorage.setItem(KEY, token);
export const loadPracticeToken = () => localStorage.getItem(KEY);
export const clearPracticeToken = () => localStorage.removeItem(KEY);

// The token follows the #, the part of an address that browsers do not send to any server.
export const practiceLink = (origin: string, token: string) => `${origin}/practice#${token}`;
export const tokenInLink = (hash: string) => /^#([a-f0-9]{64})$/.exec(hash)?.[1] ?? null;

// "2026-12-18" where the student is.
export const localDay = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function whenText(day: string, today: string): string {
  const days = Math.round((Date.parse(day) - Date.parse(today)) / DAY_MS);
  return days <= 1 ? 'tomorrow' : `in ${days} days`;
}

const withToken = (token: string | null): Record<string, string> => (token ? { 'X-Practice-Token': token } : {});

export const collectMistakes = (source: PracticeSource) =>
  request<PracticeAdded>('/practice', { method: 'POST', body: { ...source, day: localDay() }, headers: withToken(loadPracticeToken()) });

export const getPractice = (token: string, signal?: AbortSignal) =>
  request<PracticeState>(`/practice?day=${localDay()}`, { headers: withToken(token), signal });

export const answerPractice = (token: string, cardId: number, answer: PlayerAnswer) =>
  request<PracticeAnswerResult>('/practice/answer', { method: 'POST', body: { cardId, day: localDay(), ...answerPayload(answer) }, headers: withToken(token) });

export const deletePractice = (token: string) => request<{ message: string }>('/practice', { method: 'DELETE', headers: withToken(token) });
