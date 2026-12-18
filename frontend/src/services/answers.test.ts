import { describe, expect, it } from 'vitest';
import { answerPayload, describeAnswer, describeKey } from './answers';

const options = ['red', 'blue', 'green'];

describe('answers as text', () => {
  it('describes what a player sent', () => {
    expect(describeAnswer('single', options, 1)).toBe('blue');
    expect(describeAnswer('multi', options, [2, 0])).toBe('red, green');       // in the order shown, not the order tapped
    expect(describeAnswer('order', options, [2, 0, 1])).toBe('green, red, blue');
    expect(describeAnswer('text', [], 'Paris')).toBe('Paris');
    expect(describeAnswer('single', options, 9)).toBe('');
  });
  it('describes the key, and says nothing when there is none yet', () => {
    expect(describeKey('single', options, 0, null)).toBe('red');
    expect(describeKey('multi', options, null, [0, 1])).toBe('red, blue');
    expect(describeKey('order', options, null, [1, 0, 2])).toBe('blue, red, green');
    expect(describeKey('text', [], null, ['Paris', 'City of Paris'])).toBe('Paris');
    expect(describeKey('multi', options, null, null)).toBeNull();
  });
  it('sends one option the way every server version understands', () => {
    expect(answerPayload(2)).toEqual({ selectedOptionIndex: 2 });
    expect(answerPayload([0, 2])).toEqual({ answer: [0, 2] });
    expect(answerPayload('x')).toEqual({ answer: 'x' });
  });
});
