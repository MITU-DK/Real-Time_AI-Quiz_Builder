import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localDay, practiceLink, savePracticeToken, loadPracticeToken, clearPracticeToken, tokenInLink, whenText } from './practice';

const TOKEN = 'ab'.repeat(32);

describe('practice', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
  });

  it("uses the student's own date, also late at night", () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDay(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
  });

  it('says when a question comes back', () => {
    expect(whenText('2026-12-19', '2026-12-18')).toBe('tomorrow');
    expect(whenText('2027-01-01', '2026-12-29')).toBe('in 3 days');
    expect(whenText('2026-03-30', '2026-03-28')).toBe('in 2 days');       // across a clock change
  });

  it('keeps the token on this device and reads one from a personal link', () => {
    expect(loadPracticeToken()).toBeNull();
    savePracticeToken(TOKEN);
    expect(loadPracticeToken()).toBe(TOKEN);
    clearPracticeToken();
    expect(loadPracticeToken()).toBeNull();
    expect(tokenInLink(new URL(practiceLink('https://quiz.test', TOKEN)).hash)).toBe(TOKEN);
    for (const bad of ['', '#', '#abc', `#${TOKEN}x`]) expect(tokenInLink(bad)).toBeNull();
  });
});
