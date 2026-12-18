import type { LibraryPage } from '../types';

export type LibrarySearch = { q: string; difficulty: string };

export function libraryPath({ q, difficulty }: LibrarySearch, cursor?: string | null): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (difficulty) params.set('difficulty', difficulty);
  if (cursor) params.set('cursor', cursor);
  return `/library${params.size ? `?${params}` : ''}`;
}

// A quiz retitled between two pages can come back on the second one; it is kept where it was first seen.
export function addPage(before: LibraryPage, next: LibraryPage): LibraryPage {
  const seen = new Set(before.quizzes.map(quiz => quiz.id));
  return { quizzes: [...before.quizzes, ...next.quizzes.filter(quiz => !seen.has(quiz.id))], nextCursor: next.nextCursor };
}

// Where to go after signing in. The address comes from the URL, so only a library quiz of this site is accepted.
export const safeNext = (next: string | null): string => (next && /^\/library\/\d+$/.test(next) ? next : '/dashboard');
