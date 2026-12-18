// An explanation says why a question's answer is right. It is optional: older quizzes and empty fields have none, and
// then nothing is shown at all (never "null" or an empty box).
export const EXPLANATION_MAX = 500; // same limit as the server and the database

export const explanationText = (value: string | null | undefined): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;
