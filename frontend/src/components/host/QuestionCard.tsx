import { useRef, useState, type Dispatch } from 'react';
import { ArrowDown, ArrowUp, Check, Copy, ImagePlus, Plus, Trash2, WandSparkles, X } from 'lucide-react';
import { errorMessage, rewriteQuestion } from '../../services/api';
import { EXPLANATION_MAX } from '../../services/explanation';
import { uploadImage } from '../../services/image';
import { LETTERS } from '../../services/answers';
import { snippetLabel } from '../../services/material';
import {
  fewestOptions, marksOf, MAX_ACCEPTED, MAX_OPTIONS, optionsOf, toDraft, TYPE_NAMES,
  type BuilderAction, type BuilderQuestion, type BuilderQuiz,
} from '../../services/quizBuilder';
import type { QuestionType } from '../../types';
import QuestionImage from '../shared/QuestionImage';

const KEY_ON = ['bg-answer-red text-white', 'bg-answer-blue text-white', 'bg-answer-yellow text-ink', 'bg-answer-green text-white'];
const HELP: Record<QuestionType, string> = {
  single: 'Tap a letter to mark the right answer.',
  true_false: 'Tap the one that is right.',
  multi: 'Tap every letter that is right. Players must find them all.',
  order: 'Write the items in the right order. Players see them mixed up.',
  text: 'Players type one of these. Capital letters and extra spaces do not matter.',
};

type Props = { quiz: BuilderQuiz; question: BuilderQuestion; index: number; dispatch: Dispatch<BuilderAction>; locked: boolean };

// One question in the editor: its type, text, picture, answers and settings, and what can be done with the card itself.
export default function QuestionCard({ quiz, question: q, index: i, dispatch, locked }: Props) {
  const [busy, setBusy] = useState<'' | 'picture' | 'rewrite'>('');
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const n = i + 1;
  const patch = (change: Partial<BuilderQuestion>) => dispatch({ type: 'patch', key: q.key, change });
  const marks = marksOf(q), options = optionsOf(q);
  const snippet = snippetLabel(q.source_snippet);
  const filled = !!q.question_text.trim() && options.every(o => o.trim()) && marks.length === 1;

  const attempt = async (kind: 'picture' | 'rewrite', work: () => Promise<void>, fallback: string) => {
    setBusy(kind);
    setError('');
    try { await work(); } catch (err) { setError(errorMessage(err, fallback)); } finally { setBusy(''); }
  };
  const addPicture = (picked: File) => attempt('picture', async () => patch({ image_id: await uploadImage(picked) }), 'Could not upload the picture.');
  const rewrite = () => attempt('rewrite', async () => {
    const others = quiz.questions.filter(other => other.key !== q.key && other.question_text.trim()).map(other => other.question_text.trim());
    const sent = toDraft({ ...quiz, questions: [q] }).questions[0];
    const { question } = await rewriteQuestion((quiz.topic || quiz.title).trim(), quiz.difficulty, sent, others);
    // The passage belonged to the old question, so it goes with it.
    dispatch({ type: 'rewrite', key: q.key, change: {
      question_text: question.question_text, options: question.options, correct: [question.correct_option_index], explanation: question.explanation ?? '',
      source_snippet: undefined,
    } });
  }, 'The AI could not write a new question.');

  return (
    <fieldset disabled={locked || busy !== ''} data-question={q.key} tabIndex={-1} className="panel-flat scroll-mt-6 p-5 sm:p-6">
      <legend className="sr-only">Question {n}</legend>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span aria-hidden="true" className="grid h-9 w-9 flex-none place-items-center rounded-full bg-ink font-display text-lg font-extrabold text-white">{n}</span>
        <select aria-label={`Question ${n} type`} value={q.type} onChange={e => dispatch({ type: 'retype', key: q.key, questionType: e.target.value as QuestionType })}
          className="field w-auto py-2 font-bold">
          {Object.entries(TYPE_NAMES).map(([type, name]) => <option key={type} value={type}>{name}</option>)}
        </select>
        <div className="ml-auto flex gap-1">
          <IconButton label={`Move question ${n} up`} disabled={i === 0} onClick={() => dispatch({ type: 'move', key: q.key, by: -1 })}><ArrowUp size={18} aria-hidden="true" /></IconButton>
          <IconButton label={`Move question ${n} down`} disabled={i === quiz.questions.length - 1} onClick={() => dispatch({ type: 'move', key: q.key, by: 1 })}><ArrowDown size={18} aria-hidden="true" /></IconButton>
          <IconButton label={`Duplicate question ${n}`} onClick={() => dispatch({ type: 'duplicate', key: q.key })}><Copy size={18} aria-hidden="true" /></IconButton>
          <IconButton label={`Remove question ${n}`} onClick={() => dispatch({ type: 'remove', key: q.key })}><Trash2 size={18} aria-hidden="true" /></IconButton>
        </div>
      </div>

      <textarea aria-label={`Question ${n} text`} className="field min-h-[3.5rem] text-lg font-semibold" rows={3} value={q.question_text} maxLength={1000}
        placeholder="What do you want to ask?" onChange={e => patch({ question_text: e.target.value })} />

      {snippet && (snippet.kind === 'found'
        ? <blockquote data-testid="source-snippet" className="mt-3 rounded-xl border-2 border-good/40 bg-[#e3f6ee] px-4 py-3 text-[0.95rem]"><span className="font-bold">From your material: </span>“{snippet.text}”</blockquote>
        : <p data-testid="source-snippet-missing" role="note" className="mt-3 rounded-xl border-2 border-answer-yellow bg-[#fff4d6] px-4 py-3 text-[0.95rem]">{snippet.text}</p>)}

      {q.image_id && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <QuestionImage id={q.image_id} className="!mx-0 max-h-48" />
          <button type="button" onClick={() => patch({ image_id: null })} className="btn btn-quiet"><X size={16} aria-hidden="true" />Remove picture</button>
        </div>
      )}

      {q.type === 'text' ? (
        <TextList values={q.accepted} label={at => `Question ${n} accepted answer ${at + 1}`} max={100} most={MAX_ACCEPTED} fewest={1} add="Accept another spelling"
          onChange={accepted => patch({ accepted })} />
      ) : (<>
        <div className={`mt-4 grid gap-3 ${q.type === 'order' ? '' : 'sm:grid-cols-2'}`}>
          {options.map((option, j) => (
            <div key={j} className="flex items-center gap-2.5">
              {q.type === 'order' ? (
                <span aria-hidden="true" className="grid h-11 w-11 flex-none place-items-center rounded-xl border-2 border-ink bg-brand-50 font-display text-lg font-extrabold">{j + 1}</span>
              ) : (
                <label className="relative flex-none cursor-pointer">
                  <input type={q.type === 'multi' ? 'checkbox' : 'radio'} name={`correct-${q.key}`} checked={marks.includes(j)} onChange={() => dispatch({ type: 'mark', key: q.key, option: j })}
                    aria-label={`Option ${LETTERS[j]} is ${q.type === 'multi' ? 'a' : 'the'} correct answer`} className="peer sr-only" />
                  <span aria-hidden="true" className={`grid h-11 w-11 place-items-center rounded-xl border-2 border-ink font-display text-lg font-extrabold transition peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 ${marks.includes(j) ? KEY_ON[j] : 'bg-white'}`}>{LETTERS[j]}</span>
                  {marks.includes(j) && <Check aria-hidden="true" strokeWidth={4} className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full border-2 border-ink bg-sun p-0.5 text-ink" />}
                </label>
              )}
              {q.type === 'true_false' ? <span className="text-lg font-bold">{option}</span> : (
                <input aria-label={`Question ${n} answer ${LETTERS[j]}`} className="field" value={option} maxLength={500}
                  onChange={e => patch({ options: q.options.map((o, at) => (at === j ? e.target.value : o)) })} />
              )}
              {q.type !== 'true_false' && options.length > fewestOptions(q.type) && (
                <IconButton label={`Remove answer ${LETTERS[j]} of question ${n}`} onClick={() => dispatch({ type: 'removeOption', key: q.key, option: j })}><X size={16} aria-hidden="true" /></IconButton>
              )}
            </div>
          ))}
        </div>
        {q.type !== 'true_false' && options.length < MAX_OPTIONS && (
          <button type="button" onClick={() => patch({ options: [...q.options, ''] })} className="btn btn-quiet mt-3"><Plus size={16} aria-hidden="true" />{q.type === 'order' ? 'Add an item' : 'Add an answer'}</button>
        )}
      </>)}
      <p className="hint mt-2">{HELP[q.type]}</p>

      <label className="mt-4 block">
        <span className="label">Why that answer is right <span className="hint font-normal">(optional, players see it after the round)</span></span>
        <textarea aria-label={`Question ${n} explanation`} className="field" rows={2} value={q.explanation} maxLength={EXPLANATION_MAX} onChange={e => patch({ explanation: e.target.value })} />
      </label>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label><span className="label">Time</span>
          <select aria-label={`Question ${n} time`} value={q.time_limit_seconds} onChange={e => patch({ time_limit_seconds: Number(e.target.value) })} className="field w-auto">
            {[10, 20, 30].map(s => <option key={s} value={s}>{s} seconds</option>)}
          </select></label>
        <label><span className="label">Points</span>
          <select aria-label={`Question ${n} points`} value={q.points} onChange={e => patch({ points: Number(e.target.value) })} className="field w-auto">
            {[100, 200, 500, 1000].map(p => <option key={p} value={p}>{p}</option>)}
          </select></label>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {!q.image_id && <button type="button" onClick={() => file.current?.click()} className="btn btn-quiet"><ImagePlus size={17} aria-hidden="true" />{busy === 'picture' ? 'Uploading…' : 'Add picture'}</button>}
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" aria-label={`Picture for question ${n}`} className="sr-only" tabIndex={-1}
            onChange={e => { const picked = e.target.files?.[0]; e.target.value = ''; if (picked) void addPicture(picked); }} />
          {q.type === 'single' && <button type="button" onClick={rewrite} disabled={!filled || !(quiz.topic || quiz.title).trim()}
            title={filled ? undefined : 'Complete the question first'} className="btn btn-quiet"><WandSparkles size={17} aria-hidden="true" />{busy === 'rewrite' ? 'Writing…' : 'Rewrite with AI'}</button>}
        </div>
      </div>
      {error && <p role="alert" className="mt-3 font-semibold text-bad">{error}</p>}
    </fieldset>
  );
}

function IconButton({ label, children, ...props }: { label: string; children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return <button type="button" aria-label={label} title={label} {...props} className="grid h-10 w-10 flex-none place-items-center rounded-xl transition hover:bg-brand-50 disabled:opacity-30">{children}</button>;
}

// A short list of one-line texts that can grow and shrink.
function TextList({ values, label, max, most, fewest, add, onChange }: {
  values: string[]; label: (index: number) => string; max: number; most: number; fewest: number; add: string; onChange: (values: string[]) => void;
}) {
  return (
    <div className="mt-4 space-y-3">
      {values.map((value, at) => (
        <div key={at} className="flex items-center gap-2.5">
          <input aria-label={label(at)} className="field" value={value} maxLength={max} onChange={e => onChange(values.map((v, i) => (i === at ? e.target.value : v)))} />
          {values.length > fewest && <IconButton label={`Remove ${label(at).toLowerCase()}`} onClick={() => onChange(values.filter((_, i) => i !== at))}><X size={16} aria-hidden="true" /></IconButton>}
        </div>
      ))}
      {values.length < most && <button type="button" onClick={() => onChange([...values, ''])} className="btn btn-quiet"><Plus size={16} aria-hidden="true" />{add}</button>}
    </div>
  );
}
