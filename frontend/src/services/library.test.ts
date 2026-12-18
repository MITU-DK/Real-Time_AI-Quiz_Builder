import { describe, expect, it } from 'vitest';
import { addPage, libraryPath, safeNext } from './library';
import type { LibraryQuiz } from '../types';

const quiz = (id: number) => ({ id, title: `Quiz ${id}` }) as LibraryQuiz;

describe('library', () => {
  it('builds the request from the search, leaving out what is not set', () => {
    expect(libraryPath({ q: '', difficulty: '' })).toBe('/library');
    expect(libraryPath({ q: '  a & b ', difficulty: 'easy' }, 'abc')).toBe('/library?q=a+%26+b&difficulty=easy&cursor=abc');
  });

  it('adds a page without showing a quiz twice', () => {
    const first = { quizzes: [quiz(3), quiz(2)], nextCursor: 'x' };
    expect(addPage(first, { quizzes: [quiz(2), quiz(1)], nextCursor: null })).toEqual({ quizzes: [quiz(3), quiz(2), quiz(1)], nextCursor: null });
  });

  it('only returns to a known page of this site after signing in', () => {
    expect(safeNext('/library/12')).toBe('/library/12');
    for (const bad of [null, '', 'https://evil.test', '//evil.test', '/\\evil.test', '/library/12/../../x', '/library/12?x', 'javascript:alert(1)']) {
      expect(safeNext(bad)).toBe('/dashboard');
    }
  });
});
