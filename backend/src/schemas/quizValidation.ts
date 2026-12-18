export const validText = (s: unknown, max: number): s is string =>
  typeof s === 'string' && s.trim().length > 0 && s.length <= max;
export const validDifficulty = (d: unknown) => d === 'easy' || d === 'medium' || d === 'hard';
export const validCount = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 20;
export const EXPLANATION_MAX = 500;

// Trims an explanation and turns anything unusable (empty, not text) into null; text over the limit is cut.
export const cleanExplanation = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, EXPLANATION_MAX).trim() : null;

const timers = [10, 20, 30];
const points = [100, 200, 500, 1000];

export function validQuestion(q: Record<string, unknown> | null) {
  return !!q && validText(q.question_text, 1000) && Array.isArray(q.options) && q.options.length === 4 &&
    q.options.every(option => validText(option, 500)) && typeof q.correct_option_index === 'number' && [0, 1, 2, 3].includes(q.correct_option_index) &&
    (q.time_limit_seconds === undefined || timers.includes(q.time_limit_seconds as number)) &&
    (q.points === undefined || points.includes(q.points as number)) &&
    (q.explanation === undefined || q.explanation === null || (typeof q.explanation === 'string' && q.explanation.length <= EXPLANATION_MAX));
}

export function validateDraft(raw: string, count: number, difficulty: string) {
  const draft = JSON.parse(raw);
  // A model's explanation is a nicety: a bad one is repaired here and never costs the teacher the whole draft.
  if (Array.isArray(draft?.questions)) {
    for (const q of draft.questions) if (q && typeof q === 'object') q.explanation = cleanExplanation(q.explanation);
  }
  if (!validText(draft?.quiz_title, 255) || draft.quiz_difficulty !== difficulty ||
      !timers.includes(draft.time_limit_seconds) || !points.includes(draft.points) ||
      !Array.isArray(draft.questions) || draft.questions.length !== count || !draft.questions.every(validQuestion)) {
    throw new Error('Invalid generated quiz');
  }
  return draft;
}
