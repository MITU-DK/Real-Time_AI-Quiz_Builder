import type { QuizDraft } from '../../types';

interface Props {
  draft: QuizDraft;
  saving: boolean;
  onSave: (draft: QuizDraft) => void;
}
export default function DraftReview({ draft, saving, onSave }: Props) {
  const field = 'rounded border border-slate-300 px-3 py-2 w-full';
  return <form className="space-y-4" onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name)).trim();
    onSave({ ...draft, quiz_title: value('title'), questions: draft.questions.map((q, i) => ({
      question_text: value(`q${i}`), options: q.options.map((_, j) => value(`q${i}-${j}`)),
      correct_option_index: Number(value(`correct${i}`)),
    })) });
  }}>
    <label>Quiz title<input name="title" className={field} defaultValue={draft.quiz_title} maxLength={255} required /></label>
    {draft.questions.map((q, i) => <fieldset key={i} className="space-y-2">
      <legend className="font-semibold">Question {i + 1}</legend>
      <textarea name={`q${i}`} aria-label={`Question ${i + 1} text`} className={field} defaultValue={q.question_text} maxLength={1000} required />
      {q.options.map((option, j) => <label key={j} className="flex items-center gap-2">
        {String.fromCharCode(65 + j)}<input className={field} name={`q${i}-${j}`} defaultValue={option} maxLength={500} required />
      </label>)}
      <label>Correct answer <select name={`correct${i}`} defaultValue={q.correct_option_index}>
        {q.options.map((_, j) => <option key={j} value={j}>{String.fromCharCode(65 + j)}</option>)}
      </select></label>
    </fieldset>)}
    <button className="rounded bg-emerald-700 px-4 py-2 text-white" disabled={saving}>
      {saving ? 'Saving…' : 'Save reviewed quiz'}
    </button>
  </form>;
}
