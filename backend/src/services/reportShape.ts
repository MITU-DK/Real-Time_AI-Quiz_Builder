import type { QuestionType } from '../schemas/quizValidation';

// Turns per-question counts into the report JSON shared by live games and homework assignments. Only counts and a
// simple average, nothing estimated.
export type QuestionCountRow = {
  id: number; question_order: number; type: QuestionType; question_text: string; options: string[];
  correct_option_index: number | null; answer: (number | string)[] | null; top_answers: { text: string; count: number; correct: boolean }[] | null;
  answered: number; correct: number; average_time_ms: number | null; c0: number; c1: number; c2: number; c3: number;
};

export type PlayerCountRow = { id: number; nickname: string; score: number; final_rank: number | null; answered: number; correct: number };

export const shapeQuestions = (rows: QuestionCountRow[]) => rows.map(row => {
  const oneChoice = row.type === 'single' || row.type === 'true_false';
  // How often each option was chosen. An "order" answer uses every item and a typed one has none, so those have no counts.
  const optionCounts = oneChoice || row.type === 'multi' ? [row.c0, row.c1, row.c2, row.c3].slice(0, row.options.length) : [];
  // The wrong option chosen most often; on a tie the lower option number. Null when nobody picked a wrong one.
  const wrong = !oneChoice ? [] : optionCounts.map((count, option) => ({ count, option }))
    .filter(({ count, option }) => option !== row.correct_option_index && count > 0)
    .sort((a, b) => b.count - a.count || a.option - b.option);
  return {
    questionId: row.id,
    order: row.question_order,
    type: row.type,
    text: row.question_text,
    options: row.options,
    correctOptionIndex: row.correct_option_index,
    answer: row.answer,
    answered: row.answered,
    correctPercent: row.answered === 0 ? 0 : Math.round((row.correct * 100) / row.answered),
    averageTimeMs: row.average_time_ms,
    optionCounts,
    topAnswers: row.top_answers ?? [], // typed answers only: the five most common
    mostChosenWrongOption: wrong.length ? wrong[0].option : null,
  };
});

export const shapePlayers = (rows: PlayerCountRow[]) => rows.map(row => ({
  playerId: row.id, nickname: row.nickname, score: row.score, finalRank: row.final_rank,
  correctAnswers: row.correct, answered: row.answered,
}));
