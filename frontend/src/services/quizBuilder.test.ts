import { describe, expect, it } from 'vitest';
import { blankQuiz, builderReducer, fromDraft, problemsOf, toDraft, type BuilderAction, type BuilderQuiz } from './quizBuilder';
import type { QuizDraft } from '../types';

const run = (quiz: BuilderQuiz, ...actions: BuilderAction[]) => actions.reduce(builderReducer, quiz);
const draft = (questions: QuizDraft['questions']): QuizDraft => ({ quiz_title: 'T', quiz_difficulty: 'easy', time_limit_seconds: 20, points: 500, questions });
const ab = (text: string) => ({ question_text: text, options: ['a', 'b'], correct_option_index: 0 });
const texts = (quiz: BuilderQuiz) => quiz.questions.map(q => q.question_text);

describe('editing the list of questions', () => {
  const quiz = fromDraft(draft([ab('1'), ab('2'), ab('3')]), 'Topic');
  const [one, two, three] = quiz.questions.map(q => q.key);

  it('adds, duplicates and moves questions, with a different key for each', () => {
    const next = run(quiz, { type: 'add', questionType: 'text' }, { type: 'duplicate', key: one }, { type: 'move', key: three, by: -1 });
    expect(texts(next)).toEqual(['1', '1', '3', '2', '']);
    expect(new Set(next.questions.map(q => q.key)).size).toBe(5);
    expect(texts(run(quiz, { type: 'move', key: one, by: -1 }))).toEqual(['1', '2', '3']);
    expect(texts(run(quiz, { type: 'move', key: three, by: 1 }))).toEqual(['1', '2', '3']);
  });

  it('a removed question can be brought back until something else is changed', () => {
    const removed = run(quiz, { type: 'remove', key: two });
    expect(texts(removed)).toEqual(['1', '3']);
    expect(removed.undo?.label).toBe('Question 2 was removed.');
    expect(texts(run(removed, { type: 'undo' }))).toEqual(['1', '2', '3']);
    const edited = run(removed, { type: 'patch', key: one, change: { question_text: 'x' } });
    expect(edited.undo).toBeNull();                       // an old snapshot would throw this edit away
    expect(texts(run(edited, { type: 'undo' }))).toEqual(['x', '3']);
  });

  it('stops at 20 questions', () => {
    const full = fromDraft(draft(Array.from({ length: 20 }, (_, i) => ab(String(i)))), '');
    expect(run(full, { type: 'add', questionType: 'single' }).questions).toHaveLength(20);
    expect(run(full, { type: 'duplicate', key: full.questions[0].key }).questions).toHaveLength(20);
  });

  it('a copy is a new question to the server', () => {
    const saved = fromDraft(draft([{ ...ab('1'), id: 7 }]), '');
    expect(toDraft(run(saved, { type: 'duplicate', key: saved.questions[0].key })).questions.map(q => q.id)).toEqual([7, undefined]);
  });
});

describe('marking answers', () => {
  const quiz = fromDraft(draft([{ question_text: 'Q', options: ['a', 'b', 'c', 'd'], correct_option_index: 3 }]), 'Topic');
  const key = quiz.questions[0].key;
  const correct = (q: BuilderQuiz) => q.questions[0].correct;

  it('one right option for multiple choice, several for choose-all', () => {
    expect(correct(run(quiz, { type: 'mark', key, option: 1 }))).toEqual([1]);
    const multi = run(quiz, { type: 'retype', key, questionType: 'multi' }, { type: 'mark', key, option: 1 });
    expect(correct(multi)).toEqual([1, 3]);
    expect(correct(run(multi, { type: 'mark', key, option: 3 }))).toEqual([1]);
    expect(correct(run(multi, { type: 'retype', key, questionType: 'single' }))).toEqual([1]);
  });

  it('removing an option keeps the mark on the same text', () => {
    expect(correct(run(quiz, { type: 'removeOption', key, option: 0 }))).toEqual([2]);
    expect(correct(run(quiz, { type: 'removeOption', key, option: 3 }))).toEqual([]);
  });

  it('switching the type away and back keeps what was typed', () => {
    const back = run(quiz, { type: 'retype', key, questionType: 'text' }, { type: 'retype', key, questionType: 'single' });
    expect(back.questions[0]).toMatchObject({ options: ['a', 'b', 'c', 'd'], correct: [3] });
  });

  it('true or false never starts with a mark on an option that does not exist', () => {
    const tf = run(quiz, { type: 'retype', key, questionType: 'true_false' });
    expect(problemsOf(tf).map(p => p.message)).toEqual(['Question 1: mark the right answer.']);
  });
});

describe('what is sent and what is shown', () => {
  it('shows an order question in its right order and sends it that way, for the server to mix', () => {
    const quiz = fromDraft(draft([{ type: 'order', question_text: 'Q', options: ['c', 'a', 'b'], correct_option_index: null, answer: [1, 2, 0] }]), '');
    expect(quiz.questions[0].options).toEqual(['a', 'b', 'c']);
    const [sent] = toDraft(quiz).questions;
    expect(sent).toMatchObject({ type: 'order', options: ['a', 'b', 'c'], correct_option_index: null });
    expect(sent.answer).toBeUndefined();
  });

  it('sends only the fields of the chosen type', () => {
    const quiz = fromDraft(draft([ab('q'), ab('q'), ab('q'), ab('q')]), '');
    const types = ['single', 'true_false', 'multi', 'text'] as const;
    let next = quiz;
    types.forEach((questionType, i) => { next = builderReducer(next, { type: 'retype', key: quiz.questions[i].key, questionType }); });
    next = run(next, { type: 'patch', key: quiz.questions[3].key, change: { accepted: [' Paris ', ''] } });
    expect(toDraft(next).questions.map(q => [q.options, q.correct_option_index, q.answer])).toEqual([
      [['a', 'b'], 0, undefined], [['True', 'False'], 0, undefined], [['a', 'b'], null, [0]], [[], null, ['Paris']]]);
  });

  it('survives being stored and read back, and takes time and points from the draft when a question has none', () => {
    const quiz = fromDraft(draft([{ ...ab('q'), source_snippet: 'from the book', image_id: 'img', explanation: 'why' }]), 'Topic');
    expect(quiz.questions[0]).toMatchObject({ time_limit_seconds: 20, points: 500, explanation: 'why' });
    const again = toDraft(fromDraft(JSON.parse(JSON.stringify(toDraft(quiz))), 'Topic'));
    expect(again).toEqual(toDraft(quiz));
    expect(again.questions[0]).toMatchObject({ source_snippet: 'from the book', image_id: 'img' });
  });
});

describe('problemsOf', () => {
  it('asks for different answers, because only one of two equal ones can be right', () => {
    const quiz = (options: string[]) => fromDraft(draft([{ question_text: 'Q', options, correct_option_index: 0 }]), 'Topic');
    expect(problemsOf(quiz(['Paris', 'Rome', ' Paris '])).map(p => p.message)).toEqual(['Question 1: two answers are the same.']);
    expect(problemsOf(quiz(['mA', 'MA']))).toEqual([]);
  });

  it('says what to fix, question by question', () => {
    const quiz = { ...blankQuiz(), questions: fromDraft(draft([
      { ...ab(' ') }, { ...ab('q'), options: ['a', ''] }, { ...ab('q'), correct_option_index: null },
      { type: 'order', question_text: 'q', options: ['a', 'b', ' A'], correct_option_index: null },
      { type: 'text', question_text: 'q', options: [], correct_option_index: null, answer: [] }, ab('fine'),
    ]), '').questions };
    expect(problemsOf(quiz).map(p => p.message)).toEqual([
      'Give the quiz a title.', 'Give the quiz a topic.', 'Question 1: write the question.', 'Question 2: fill in or remove the empty answers.',
      'Question 3: mark the right answer.', 'Question 4: two items are the same.', 'Question 5: add at least one accepted answer.']);
  });
  it('wants at least one question', () => {
    expect(problemsOf({ ...blankQuiz(), title: 'T', topic: 'x', questions: [] }).map(p => p.message)).toEqual(['Add at least one question.']);
  });
});
