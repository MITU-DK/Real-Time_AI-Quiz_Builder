export const validText = (s: unknown, max: number): s is string =>
  typeof s === 'string' && s.trim().length > 0 && s.length <= max;
export const validDifficulty = (d: unknown) => d === 'easy' || d === 'medium' || d === 'hard';
export const validCount = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 20;
const timers = [10, 20, 30];
const points = [100, 200, 500, 1000];

export function validQuestion(q: Record<string, unknown> | null) {
  return !!q && validText(q.question_text, 1000) && Array.isArray(q.options) && q.options.length === 4 &&
    q.options.every(option => validText(option, 500)) && typeof q.correct_option_index === 'number' && [0, 1, 2, 3].includes(q.correct_option_index) &&
    (q.time_limit_seconds === undefined || timers.includes(q.time_limit_seconds as number)) &&
    (q.points === undefined || points.includes(q.points as number));
}

export function validateDraft(raw: string, count: number, difficulty: string) {
  const draft = JSON.parse(raw);
  if (!validText(draft?.quiz_title, 255) || draft.quiz_difficulty !== difficulty ||
      !timers.includes(draft.time_limit_seconds) || !points.includes(draft.points) ||
      !Array.isArray(draft.questions) || draft.questions.length !== count || !draft.questions.every(validQuestion)) {
    throw new Error('Invalid generated quiz');
  }
  return draft;
}
