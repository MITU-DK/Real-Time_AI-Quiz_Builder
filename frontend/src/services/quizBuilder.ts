import type { Quiz, QuestionType, QuizDraft } from '../types';

// The quiz editor as one pure state machine. It is used for a new quiz, for an AI draft and for a saved quiz, so all three
// have the same abilities.
export const MAX_QUESTIONS = 20;
export const MAX_OPTIONS = 4;
export const MAX_ACCEPTED = 5;
export const TRUE_FALSE = ['True', 'False'];

export const TYPE_NAMES: Record<QuestionType, string> = {
  single: 'Multiple choice', true_false: 'True or false', multi: 'Choose all that apply', order: 'Put in order', text: 'Type the answer',
};
export const fewestOptions = (type: QuestionType) => (type === 'order' ? 3 : 2);

export type BuilderQuestion = {
  key: string;                     // identifies the card on screen; the server never sees it
  id?: number;
  type: QuestionType;
  question_text: string;
  options: string[];               // shared by multiple choice, choose-all and order, so switching type keeps the text
  correct: number[];
  accepted: string[];              // "type the answer" only
  explanation: string;
  time_limit_seconds: number;
  points: number;
  image_id: string | null;
  source_snippet?: string | null;
};
export type BuilderQuiz = {
  title: string;
  topic: string;
  difficulty: Quiz['difficulty'];
  questions: BuilderQuestion[];
  undo: { label: string; questions: BuilderQuestion[] } | null;
};
export type BuilderAction =
  | { type: 'title'; value: string } | { type: 'topic'; value: string } | { type: 'difficulty'; value: Quiz['difficulty'] }
  | { type: 'add'; questionType: QuestionType } | { type: 'remove'; key: string } | { type: 'duplicate'; key: string }
  | { type: 'move'; key: string; by: 1 | -1 }
  | { type: 'retype'; key: string; questionType: QuestionType }
  | { type: 'patch'; key: string; change: Partial<Omit<BuilderQuestion, 'key' | 'id' | 'type'>> }
  | { type: 'rewrite'; key: string; change: Partial<Omit<BuilderQuestion, 'key' | 'id' | 'type'>> }
  | { type: 'mark'; key: string; option: number } | { type: 'removeOption'; key: string; option: number }
  | { type: 'undo' };

let lastKey = 0;
const newKey = () => `q${++lastKey}`;

const blankQuestion = (type: QuestionType): BuilderQuestion => ({
  key: newKey(), type, question_text: '', options: ['', '', '', ''], correct: [], accepted: [''], explanation: '',
  time_limit_seconds: 20, points: 200, image_id: null,
});
export const blankQuiz = (): BuilderQuiz => ({ title: '', topic: '', difficulty: 'easy', questions: [blankQuestion('single')], undo: null });

// The options that count for this type, and the marks that point at one of them.
export const optionsOf = (q: BuilderQuestion) => (q.type === 'true_false' ? TRUE_FALSE : q.type === 'text' ? [] : q.options);
export const marksOf = (q: BuilderQuestion) => {
  const marks = q.correct.filter(option => option < optionsOf(q).length);
  return q.type === 'multi' ? marks : marks.slice(0, 1);
};

export function builderReducer(quiz: BuilderQuiz, action: BuilderAction): BuilderQuiz {
  // Any change to the questions ends the chance to undo: the snapshot would silently throw the newer change away.
  const withQuestions = (questions: BuilderQuestion[], undo: BuilderQuiz['undo'] = null) => ({ ...quiz, questions, undo });
  const change = (key: string, edit: (q: BuilderQuestion) => BuilderQuestion) => withQuestions(quiz.questions.map(q => (q.key === key ? edit(q) : q)));
  const place = 'key' in action ? quiz.questions.findIndex(q => q.key === action.key) : -1;
  if ('key' in action && place === -1) return quiz;
  const full = quiz.questions.length >= MAX_QUESTIONS;

  switch (action.type) {
    case 'title': return { ...quiz, title: action.value };
    case 'topic': return { ...quiz, topic: action.value };
    case 'difficulty': return { ...quiz, difficulty: action.value };
    case 'add': return full ? quiz : withQuestions([...quiz.questions, blankQuestion(action.questionType)]);
    case 'duplicate': return full ? quiz
      : withQuestions(quiz.questions.flatMap((q, i) => (i === place ? [q, { ...q, key: newKey(), id: undefined }] : [q])));
    case 'remove': return withQuestions(quiz.questions.filter((_, i) => i !== place),
      { label: `Question ${place + 1} was removed.`, questions: quiz.questions });
    case 'rewrite': return { ...change(action.key, q => ({ ...q, ...action.change })),
      undo: { label: `Question ${place + 1} was rewritten by the AI.`, questions: quiz.questions } };
    case 'undo': return quiz.undo ? withQuestions(quiz.undo.questions) : quiz;
    case 'move': {
      const to = place + action.by;
      if (to < 0 || to >= quiz.questions.length) return quiz;
      const next = [...quiz.questions];
      [next[place], next[to]] = [next[to], next[place]];
      return withQuestions(next);
    }
    case 'retype': return change(action.key, q => ({
      ...q, type: action.questionType, correct: q.type === 'multi' && action.questionType === 'single' ? marksOf(q).slice(0, 1) : q.correct,
    }));
    case 'patch': return change(action.key, q => ({ ...q, ...action.change }));
    case 'mark': return change(action.key, q => {
      const marks = marksOf(q);
      const toggled = marks.includes(action.option) ? marks.filter(m => m !== action.option) : [...marks, action.option].sort((a, b) => a - b);
      return { ...q, correct: q.type === 'multi' ? toggled : [action.option] };
    });
    case 'removeOption': return change(action.key, q => ({
      ...q, options: q.options.filter((_, i) => i !== action.option),
      correct: q.correct.filter(c => c !== action.option).map(c => (c > action.option ? c - 1 : c)),
    }));
  }
}

// ── To and from the shape the API and the saved draft use ──

export function fromDraft(draft: QuizDraft, topic: string): BuilderQuiz {
  return {
    title: draft.quiz_title, topic, difficulty: draft.quiz_difficulty, undo: null,
    questions: draft.questions.map(q => {
      const type = q.type ?? 'single';
      const key = q.answer ?? [];
      // The server stores an "order" question mixed, with the right sequence as its key. The editor shows the right sequence.
      const options = type === 'order' && key.length ? (key as number[]).map(at => q.options[at]) : q.options;
      return {
        key: newKey(), id: q.id, type, question_text: q.question_text,
        options: options.length && type !== 'true_false' ? options : ['', '', '', ''],
        correct: type === 'multi' ? (key as number[]) : q.correct_option_index === null ? [] : [q.correct_option_index],
        accepted: type === 'text' && key.length ? key.map(String) : [''],
        explanation: q.explanation ?? '', time_limit_seconds: q.time_limit_seconds ?? draft.time_limit_seconds, points: q.points ?? draft.points,
        image_id: q.image_id ?? null, ...(q.source_snippet === undefined ? {} : { source_snippet: q.source_snippet }),
      };
    }),
  };
}

export const fromQuiz = (quiz: Quiz): BuilderQuiz => fromDraft({
  quiz_title: quiz.title, quiz_difficulty: quiz.difficulty, questions: quiz.questions ?? [], time_limit_seconds: 20, points: 200,
}, quiz.topic);

export function toDraft(quiz: BuilderQuiz): QuizDraft {
  return {
    quiz_title: quiz.title.trim(), quiz_difficulty: quiz.difficulty, time_limit_seconds: 20, points: 200,
    questions: quiz.questions.map(q => {
      const marks = marksOf(q);
      return {
        ...(q.id === undefined ? {} : { id: q.id }),
        type: q.type, question_text: q.question_text.trim(), options: optionsOf(q).map(o => o.trim()),
        correct_option_index: q.type === 'single' || q.type === 'true_false' ? marks[0] ?? null : null,
        ...(q.type === 'multi' ? { answer: marks } : q.type === 'text' ? { answer: q.accepted.map(a => a.trim()).filter(Boolean) } : {}),
        explanation: q.explanation.trim() || null, time_limit_seconds: q.time_limit_seconds, points: q.points, image_id: q.image_id,
        ...(q.source_snippet === undefined ? {} : { source_snippet: q.source_snippet }),
      };
    }),
  };
}

// What still has to be fixed before the quiz can be saved. `key` names the question the host should look at.
export type Problem = { key: string | null; message: string };
export function problemsOf(quiz: BuilderQuiz): Problem[] {
  const problems: Problem[] = [];
  if (!quiz.title.trim()) problems.push({ key: null, message: 'Give the quiz a title.' });
  if (!quiz.topic.trim()) problems.push({ key: null, message: 'Give the quiz a topic.' });
  if (!quiz.questions.length) problems.push({ key: null, message: 'Add at least one question.' });
  quiz.questions.forEach((q, i) => {
    const options = optionsOf(q).map(o => o.trim());
    const same = new Set(options.map(o => o.toLowerCase().replace(/\s+/g, ' '))).size !== options.length;
    const repeated = new Set(options.map(o => o.replace(/\s+/g, ' '))).size !== options.length; // capitals may be the point
    const problem =
      !q.question_text.trim() ? 'write the question.' :
      options.some(o => !o) ? 'fill in or remove the empty answers.' :
      q.type === 'text' ? (q.accepted.some(a => a.trim()) ? null : 'add at least one accepted answer.') :
      q.type === 'order' ? (same ? 'two items are the same.' : options.length < 3 ? 'add at least three items.' : null) :
      repeated ? 'two answers are the same.' :
      marksOf(q).length ? null : 'mark the right answer.';
    if (problem) problems.push({ key: q.key, message: `Question ${i + 1}: ${problem}` });
  });
  return problems;
}
