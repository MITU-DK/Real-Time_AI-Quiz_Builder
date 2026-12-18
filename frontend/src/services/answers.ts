import type { AnswerKey, PlayerAnswer, QuestionType } from '../types';

export const LETTERS = ['A', 'B', 'C', 'D'];
export const isOneChoice = (type: QuestionType) => type === 'single' || type === 'true_false';

const names = (options: string[], picked: number[]) => picked.map(i => options[i] ?? '').join(', ');

// A player's answer in words, for the "answer locked" screen.
export function describeAnswer(type: QuestionType, options: string[], answer: PlayerAnswer): string {
  if (typeof answer === 'string') return answer;
  if (typeof answer === 'number') return options[answer] ?? '';
  return names(options, type === 'multi' ? [...answer].sort((a, b) => a - b) : answer);
}

// The right answer in words, or null while the round is still open and the server has not sent it.
export function describeKey(type: QuestionType, options: string[], correctOptionIndex: number | null, key: AnswerKey): string | null {
  if (correctOptionIndex !== null) return options[correctOptionIndex] ?? null;
  if (!key?.length) return null;
  return type === 'text' ? String(key[0]) : names(options, key as number[]);
}

// How an answer is sent. One option keeps its own field, which is all that multiple choice ever needed.
export const answerPayload = (answer: PlayerAnswer): { selectedOptionIndex: number } | { answer: number[] | string } =>
  typeof answer === 'number' ? { selectedOptionIndex: answer } : { answer };

export const HOW_TO_ANSWER: Record<QuestionType, string> = {
  single: '', true_false: '',
  multi: 'Pick every right answer',
  order: 'Put these in order',
  text: 'Type your answer',
};
