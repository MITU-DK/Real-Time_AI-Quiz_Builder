import { LETTERS } from './answers';
import type { ReportPlayer, ReportQuestion } from '../types';

// The right answer as one cell: a letter, letters, a sequence, or the accepted answers.
const rightAnswer = (q: ReportQuestion): string =>
  q.correctOptionIndex !== null ? LETTERS[q.correctOptionIndex] :
  q.type === 'multi' ? (q.answer ?? []).map(i => LETTERS[Number(i)]).join(' and ') :
  q.type === 'order' ? (q.answer ?? []).map(i => q.options[Number(i)]).join(' > ') : (q.answer ?? []).join(' / ');

// A text cell that starts with = + - @ (or a tab or carriage return) would be run as a formula by Excel or Sheets,
// and nicknames are typed by players. A leading apostrophe makes it plain text.
const FORMULA_START = /^[=+\-@\t\r]/;

const text = (value: string): string => {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

const line = (cells: (string | number | null)[]): string =>
  cells.map(cell => (cell === null ? '' : typeof cell === 'number' ? String(cell) : text(cell))).join(',');

export const standingsCsv = (players: ReportPlayer[]): string =>
  [line(['Rank', 'Nickname', 'Score', 'Correct answers', 'Answered']),
    ...players.map(p => line([p.finalRank, p.nickname, p.score, p.correctAnswers, p.answered]))].join('\r\n');

export const questionsCsv = (questions: ReportQuestion[]): string =>
  [line(['Question', 'Text', 'Answered', 'Correct %', 'Average time (s)', 'Option A', 'Option B', 'Option C', 'Option D',
    'Correct option', 'Most chosen wrong option']),
  ...questions.map(q => line([
    q.order + 1, q.text, q.answered, q.correctPercent,
    q.averageTimeMs === null ? null : (q.averageTimeMs / 1000).toFixed(1),
    ...LETTERS.map((_, i) => q.optionCounts[i] ?? null), rightAnswer(q),
    q.mostChosenWrongOption === null ? null : LETTERS[q.mostChosenWrongOption],
  ]))].join('\r\n');

// Hands the text to the browser as a file download.
export const downloadCsv = (filename: string, csv: string): void => {
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};
