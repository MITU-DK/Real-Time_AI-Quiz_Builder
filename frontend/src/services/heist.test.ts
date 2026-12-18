import { describe, expect, it } from 'vitest';
import { haulLines, moveLine } from './heist';

const board = [{ playerId: 1, nickname: 'Ann', score: 0 }, { playerId: 2, nickname: 'Bob', score: 0 }, { playerId: 3, nickname: 'Cy', score: 0 }];

describe('heist in words', () => {
  it('says who took what', () => {
    expect(moveLine({ nickname: 'Ann', victim: 'Bob', amount: 500 })).toBe('Ann stole 500 from Bob');
    expect(moveLine({ nickname: 'Ann', victim: null, amount: 250 })).toBe('Ann found 250');
  });

  it('tells a player what they won and everyone who robbed them', () => {
    const moves = [{ playerId: 2, victimId: 1, amount: 500 }, { playerId: 1, victimId: 3, amount: 400 }, { playerId: 3, victimId: 1, amount: 100 }];
    expect(haulLines(moves, board, 1)).toEqual(['You stole 400 from Cy', 'Bob stole 500 from you', 'Cy stole 100 from you']);
    expect(haulLines(moves, board, 2)).toEqual(['You stole 500 from Ann']);
    expect(haulLines([{ playerId: 1, victimId: null, amount: 250 }], board, 1)).toEqual(['You found 250']);
    expect(haulLines([], board, 1)).toEqual([]);
  });
});
