import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { clearAttemptToken, joinErrorMessage, loadAttemptToken, saveAttemptToken, toLocalInputValue } from './assignmentApi';

describe('attempt token store', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
  });

  it('keeps one token per assignment code, ignoring letter case', () => {
    saveAttemptToken('abcd2345', 'token-one');
    saveAttemptToken('WXYZ2345', 'token-two');
    expect(loadAttemptToken('ABCD2345')).toBe('token-one');
    expect(loadAttemptToken('wxyz2345')).toBe('token-two');
    expect(loadAttemptToken('NONE2345')).toBeNull();
  });

  it('forgets a token when cleared, leaving the others', () => {
    saveAttemptToken('ABCD2345', 'a');
    saveAttemptToken('WXYZ2345', 'b');
    clearAttemptToken('abcd2345');
    expect(loadAttemptToken('ABCD2345')).toBeNull();
    expect(loadAttemptToken('WXYZ2345')).toBe('b');
  });
});

describe('joinErrorMessage', () => {
  it('asks for another name when it is taken', () => {
    expect(joinErrorMessage(new ApiError('x', 409))).toBe('That name is already taken. Please pick another name.');
  });
  it('says the assignment is closed after the deadline', () => {
    expect(joinErrorMessage(new ApiError('x', 410))).toBe('This assignment is closed. The deadline has passed.');
  });
  it('says the assignment was not found', () => {
    expect(joinErrorMessage(new ApiError('x', 404))).toBe('We could not find this assignment. Check the link.');
  });
  it('passes other server messages through and has a fallback', () => {
    expect(joinErrorMessage(new ApiError('Enter a name of 1–50 characters.', 400))).toBe('Enter a name of 1–50 characters.');
    expect(joinErrorMessage('boom')).toBe('Could not start the assignment. Please try again.');
  });
});

describe('toLocalInputValue', () => {
  it('formats a date as the local value a datetime-local input expects', () => {
    expect(toLocalInputValue(new Date(2026, 11, 20, 9, 5))).toBe('2026-12-20T09:05');
  });
});
