import { describe, expect, it } from 'vitest';
import { questionsCsv, standingsCsv } from './report';
import type { ReportQuestion } from '../types';

describe('standingsCsv', () => {
  it('writes a header and one row per player', () => {
    const csv = standingsCsv([
      { playerId: 1, nickname: 'Ann', score: 300, finalRank: 1, correctAnswers: 2, answered: 3 },
      { playerId: 2, nickname: 'Cy', score: 0, finalRank: null, correctAnswers: 0, answered: 0 },
    ]);
    expect(csv.split('\r\n')).toEqual(['Rank,Nickname,Score,Correct answers,Answered', '1,Ann,300,2,3', ',Cy,0,0,0']);
  });

  it('cannot turn a nickname into a spreadsheet formula', () => {
    for (const evil of ['=SUM(A1)', '+1', '-2', '@cmd', '\tx', '\rx']) {
      const row = standingsCsv([{ playerId: 1, nickname: evil, score: 1, finalRank: 1, correctAnswers: 0, answered: 0 }]).split('\r\n')[1];
      expect(row.startsWith(`1,"'${evil}"`) || row.startsWith(`1,'${evil}`)).toBe(true);
    }
  });

  it('quotes commas, quotes and line breaks', () => {
    const row = standingsCsv([{ playerId: 1, nickname: 'a,"b"\nc', score: 1, finalRank: 1, correctAnswers: 0, answered: 0 }]);
    expect(row).toContain('"a,""b""\nc"');
  });
});

describe('questionsCsv', () => {
  const q = (over: Partial<ReportQuestion>): ReportQuestion => ({
    questionId: 1, order: 0, type: 'single', answer: null, topAnswers: [], text: 'Q?', options: ['a', 'b', 'c', 'd'], correctOptionIndex: 0, answered: 2, correctPercent: 50,
    averageTimeMs: 2000, optionCounts: [1, 0, 1, 0], mostChosenWrongOption: 2, ...over,
  });

  it('writes counts per question and leaves blanks where there is nothing to report', () => {
    const lines = questionsCsv([q({}), q({ order: 1, answered: 0, correctPercent: 0, averageTimeMs: null, optionCounts: [0, 0, 0, 0], mostChosenWrongOption: null })]).split('\r\n');
    expect(lines[0]).toBe('Question,Text,Answered,Correct %,Average time (s),Option A,Option B,Option C,Option D,Correct option,Most chosen wrong option');
    expect(lines[1]).toBe('1,Q?,2,50,2.0,1,0,1,0,A,C');
    expect(lines[2]).toBe('2,Q?,0,0,,0,0,0,0,A,');
  });

  it('names the right answer of every question type and leaves the option columns of shorter questions blank', () => {
    const rows = questionsCsv([
      q({ type: 'true_false', options: ['True', 'False'], optionCounts: [2, 0], mostChosenWrongOption: null }),
      q({ type: 'multi', correctOptionIndex: null, answer: [0, 2], mostChosenWrongOption: null }),
      q({ type: 'order', correctOptionIndex: null, options: ['b', 'a', 'c'], answer: [1, 0, 2], optionCounts: [], mostChosenWrongOption: null }),
      q({ type: 'text', correctOptionIndex: null, options: [], answer: ['=Paris', 'Rome'], optionCounts: [], mostChosenWrongOption: null }),
    ]).split('\r\n').slice(1).map(row => row.split('2.0,')[1]);
    expect(rows).toEqual(['2,0,,,A,', '1,0,1,0,A and C,', ',,,,a > b > c,', ",,,,'=Paris / Rome,"]);
  });

  it('is just a header when there are no questions', () => {
    expect(questionsCsv([]).split('\r\n')).toHaveLength(1);
  });
});
