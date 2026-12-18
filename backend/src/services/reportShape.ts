// Turns per-question counts into the report JSON shared by live games and homework assignments. Only counts and a
// simple average, nothing estimated.
export type QuestionCountRow = {
  id: number; question_order: number; question_text: string; options: string[]; correct_option_index: number;
  answered: number; correct: number; average_time_ms: number | null; c0: number; c1: number; c2: number; c3: number;
};

export type PlayerCountRow = { id: number; nickname: string; score: number; final_rank: number | null; answered: number; correct: number };

export const shapeQuestions = (rows: QuestionCountRow[]) => rows.map(row => {
  const optionCounts: number[] = [row.c0, row.c1, row.c2, row.c3];
  // The wrong option chosen most often; on a tie the lower option number. Null when nobody picked a wrong one.
  const wrong = optionCounts.map((count, option) => ({ count, option }))
    .filter(({ count, option }) => option !== row.correct_option_index && count > 0)
    .sort((a, b) => b.count - a.count || a.option - b.option);
  return {
    questionId: row.id,
    order: row.question_order,
    text: row.question_text,
    options: row.options,
    correctOptionIndex: row.correct_option_index,
    answered: row.answered,
    correctPercent: row.answered === 0 ? 0 : Math.round((row.correct * 100) / row.answered),
    averageTimeMs: row.average_time_ms,
    optionCounts,
    mostChosenWrongOption: wrong.length ? wrong[0].option : null,
  };
});

export const shapePlayers = (rows: PlayerCountRow[]) => rows.map(row => ({
  playerId: row.id, nickname: row.nickname, score: row.score, finalRank: row.final_rank,
  correctAnswers: row.correct, answered: row.answered,
}));
