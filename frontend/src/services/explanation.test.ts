import { describe, expect, it } from 'vitest';
import { EXPLANATION_MAX, explanationText } from './explanation';

describe('explanationText', () => {
  it('returns real text trimmed', () => {
    expect(explanationText('  Light bends in water.  ')).toBe('Light bends in water.');
  });
  it('returns null for nothing, so no empty box is drawn', () => {
    for (const none of [null, undefined, '', '   ', '\n\t']) expect(explanationText(none)).toBeNull();
  });
  it('allows 500 characters, as the server does', () => {
    expect(EXPLANATION_MAX).toBe(500);
  });
});
