import { Trash2 } from 'lucide-react';
import type { QuizDraft } from '../../types';
import { snippetLabel } from '../../services/material';
import QuestionFields from './QuestionFields';

interface Props {
  draft: QuizDraft;
  saving: boolean;
  onSave: (draft: QuizDraft) => void;
  onDiscard: () => void;
  onEdit: (draft: QuizDraft) => void;
}

// What the form currently holds, as a draft. Used on every change (so closing the panel keeps the edits) and on save.
const readDraft = (form: HTMLFormElement, draft: QuizDraft): QuizDraft => {
  const data = new FormData(form);
  const value = (name: string) => String(data.get(name) ?? '').trim();
  return { ...draft, quiz_title: value('title'), questions: draft.questions.map((q, i) => ({
    ...q,
    question_text: value(`q${i}`), options: q.options.map((_, j) => value(`q${i}-${j}`)),
    correct_option_index: Number(value(`correct${i}`)),
    explanation: value(`exp${i}`) || null,
  })) };
};

// The host reads, fixes and saves what the AI wrote, or throws it away. Save and Discard stay in view while scrolling.
export default function DraftReview({ draft, saving, onSave, onDiscard, onEdit }: Props) {
  return <form className="space-y-5"
    onChange={event => onEdit(readDraft(event.currentTarget, draft))}
    onSubmit={event => { event.preventDefault(); onSave(readDraft(event.currentTarget, draft)); }}>
    <label className="block">
      <span className="label">Quiz title</span>
      <input name="title" className="field font-display text-xl font-bold" defaultValue={draft.quiz_title} maxLength={255} required />
    </label>
    {draft.questions.map((q, i) => (
      <QuestionFields key={i} index={i} text={q.question_text} options={q.options} correct={q.correct_option_index} explanation={q.explanation}
        below={<Snippet value={q.source_snippet} />} />
    ))}
    <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[2.5px] border-ink bg-white p-3 shadow-hard">
      <p className="hint hidden px-2 sm:block">{draft.questions.length} question{draft.questions.length !== 1 ? 's' : ''}, not saved yet</p>
      <div className="flex w-full gap-3 sm:w-auto">
        <button type="button" onClick={onDiscard} disabled={saving} className="btn btn-danger min-w-0 flex-1 !px-2 text-sm whitespace-nowrap sm:flex-none sm:!px-[1.15rem] sm:text-base"><Trash2 aria-hidden="true" size={18} className="hidden sm:block" />Discard draft</button>
        <button className="btn btn-primary min-w-0 flex-1 !px-2 text-sm whitespace-nowrap sm:flex-none sm:!px-[1.15rem] sm:text-base" disabled={saving}>{saving ? 'Saving…' : 'Save reviewed quiz'}</button>
      </div>
    </div>
  </form>;
}

// For drafts written from the teacher's material: the passage the question came from, so it can be checked in seconds.
function Snippet({ value }: { value: string | null | undefined }) {
  const label = snippetLabel(value);
  if (!label) return null;
  return label.kind === 'found'
    ? <blockquote data-testid="source-snippet" className="mt-3 rounded-xl border-2 border-good/40 bg-[#e3f6ee] px-4 py-3 text-[0.95rem]">
        <span className="font-bold">From your material: </span>“{label.text}”
      </blockquote>
    : <p data-testid="source-snippet-missing" role="note" className="mt-3 rounded-xl border-2 border-answer-yellow bg-[#fff4d6] px-4 py-3 text-[0.95rem]">{label.text}</p>;
}
