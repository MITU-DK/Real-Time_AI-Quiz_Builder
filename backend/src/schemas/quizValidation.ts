import { randomInt } from 'node:crypto';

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

export const QUESTION_TYPES = ['single', 'true_false', 'multi', 'order', 'text'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const TYPED_ANSWER_MAX = 100;

// A question ready to be stored. See the table in docs/superpowers/plans/2026-12-18-d1-quiz-builder.md.
export type StoredQuestion = {
  type: QuestionType;
  question_text: string;
  options: string[];
  correct_option_index: number | null;
  answer: (number | string)[] | null;
  time_limit_seconds: number;
  points: number;
  explanation: string | null;
  image_id: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isImageId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

// Different whole numbers, each naming one of `size` options.
export const optionNumbers = (value: unknown, size: number): value is number[] =>
  Array.isArray(value) && value.length > 0 && new Set(value).size === value.length &&
  value.every(n => Number.isInteger(n) && n >= 0 && n < size);

// One option number in `selectedOptionIndex`, or in `answer` a list of option numbers or a typed text. Whether it suits the
// question that is open is decided when it is graded.
export const fitsAnAnswer = ({ selectedOptionIndex: one, answer }: { selectedOptionIndex?: unknown; answer?: unknown }) =>
  answer === undefined ? [0, 1, 2, 3].includes(one as number) :
  one === undefined && (typeof answer === 'string' ? validText(answer, TYPED_ANSWER_MAX) : optionNumbers(answer, 4));

const plain = (text: string) => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
// The same comparison as plain_answer() in migration 007.
export const sameText = (a: string, b: string) => plain(a) === plain(b);

// Two answers that read the same cannot both be graded fairly. Capitals count: "mA" and "MA" are different answers.
const allDifferent = (options: string[]) => new Set(options.map(o => o.normalize('NFC').trim().replace(/\s+/g, ' '))).size === options.length;

// Stores the options in a mixed order, with the right sequence as the key. A browser is only ever sent the options, so
// the order they arrive in must not be the answer.
function shuffled(inOrder: string[]): { options: string[]; answer: number[] } {
  const places = inOrder.map((_, i) => i);
  do {
    for (let i = places.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [places[i], places[j]] = [places[j], places[i]];
    }
  } while (places.every((place, i) => place === i));
  return { options: places.map(place => inOrder[place]), answer: inOrder.map((_, i) => places.indexOf(i)) };
}

// Checks one question from a request and returns it in stored form, or null when it could not be played or graded.
// A missing type means a plain multiple choice question, which is all older clients know.
export function readQuestion(raw: unknown): StoredQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const q = raw as Record<string, unknown>;
  const type = (q.type ?? 'single') as QuestionType;
  const time = q.time_limit_seconds ?? 10, worth = q.points ?? 200, image = q.image_id ?? null;
  if (!QUESTION_TYPES.includes(type) || !validText(q.question_text, 1000) || !timers.includes(time as number) || !points.includes(worth as number) ||
      (image !== null && !isImageId(image)) ||
      (q.explanation !== undefined && q.explanation !== null && (typeof q.explanation !== 'string' || q.explanation.length > EXPLANATION_MAX))) return null;
  const base = {
    type, question_text: q.question_text, time_limit_seconds: time as number, points: worth as number,
    explanation: cleanExplanation(q.explanation), image_id: (image as string | null)?.toLowerCase() ?? null,
  };

  if (type === 'text') {
    const accepted = q.answer;
    if (!Array.isArray(accepted) || accepted.length < 1 || accepted.length > 5 || !accepted.every(a => validText(a, TYPED_ANSWER_MAX))) return null;
    return { ...base, options: [], correct_option_index: null, answer: accepted.map(a => a.trim()) };
  }

  const options = q.options;
  const [fewest, most] = type === 'true_false' ? [2, 2] : type === 'order' ? [3, 4] : [2, 4];
  if (!Array.isArray(options) || options.length < fewest || options.length > most || !options.every(o => validText(o, 500)) || !allDifferent(options)) return null;

  if (type === 'multi') {
    if (!optionNumbers(q.answer, options.length)) return null;
    return { ...base, options, correct_option_index: null, answer: [...q.answer].sort((a, b) => a - b) };
  }
  if (type === 'order') {
    if (new Set(options.map(plain)).size !== options.length) return null; // two equal items have no right order
    const key = q.answer ?? options.map((_, i) => i);
    if (!optionNumbers(key, options.length) || key.length !== options.length) return null;
    const alreadyMixed = key.some((place, i) => place !== i);
    return { ...base, correct_option_index: null, ...(alreadyMixed ? { options, answer: key } : shuffled(options)) };
  }
  const correct = q.correct_option_index;
  if (!Number.isInteger(correct) || (correct as number) < 0 || (correct as number) >= options.length) return null;
  return { ...base, options, correct_option_index: correct as number, answer: null };
}

// An option or explanation that names another option by its letter or position, and options that talk about the others
// ("all of the above"), only make sense in the order they were written.
const NAMES_A_PLACE = /\b([Oo]ption|[Aa]nswer|[Cc]hoice)s?\s+\(?[A-D1-4]\b|\b[A-D]\s*(and|or|&)\s*[A-D]\b|\b([Ff]irst|[Ss]econd|[Tt]hird|[Ff]ourth|[Ll]ast) (option|answer|choice)\b/;
const SPEAKS_OF_OTHERS = /\b(above|below)\b|\b(all|none|both|neither|either) of (these|them|the)\b|उपरोक्त|उपर्युक्त/i;

// Language models put the right answer first far too often, which players notice. This gives it a random place.
export function mixOptions<Q extends { options: string[]; correct_option_index: number; explanation?: string | null }>(q: Q): Q {
  if ([...q.options, q.explanation ?? ''].some(text => NAMES_A_PLACE.test(text)) || q.options.some(o => SPEAKS_OF_OTHERS.test(o))) return q;
  const places = q.options.map((_, i) => i);
  for (let i = places.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [places[i], places[j]] = [places[j], places[i]];
  }
  return { ...q, options: places.map(place => q.options[place]), correct_option_index: places.indexOf(q.correct_option_index) };
}

// What the AI must return: a multiple choice question with exactly four options.
export const validAiQuestion = (q: unknown): boolean => {
  const read = readQuestion(q);
  return read?.type === 'single' && read.options.length === 4;
};

export function validateDraft(raw: string, count: number, difficulty: string) {
  const draft = JSON.parse(raw);
  // A model's explanation is a nicety: a bad one is repaired here and never costs the teacher the whole draft.
  if (Array.isArray(draft?.questions)) {
    for (const q of draft.questions) if (q && typeof q === 'object') q.explanation = cleanExplanation(q.explanation);
  }
  if (!validText(draft?.quiz_title, 255) || draft.quiz_difficulty !== difficulty ||
      !timers.includes(draft.time_limit_seconds) || !points.includes(draft.points) ||
      !Array.isArray(draft.questions) || draft.questions.length !== count || !draft.questions.every(validAiQuestion)) {
    throw new Error('Invalid generated quiz');
  }
  return draft;
}
