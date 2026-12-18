import type { Quiz, QuizEdit } from '../../types';

type QuizEditorProps = {
  quiz: Quiz;
  saving: boolean;
  error: string;
  onSave: (title: string, questions: QuizEdit[]) => void;
  onCancel: () => void;
};

const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2';

// Corrects wording and the answer key of existing questions. Adding or removing questions is not offered,
// because games already played refer to them. The form is uncontrolled and stays mounted while a save is
// in flight or fails, so nothing the host typed is lost.
const QuizEditor = ({ quiz, saving, error, onSave, onCancel }: QuizEditorProps) => (
  <form
    className="space-y-6"
    onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const text = (name: string) => String(data.get(name) ?? '').trim();
      onSave(text('title'), (quiz.questions ?? []).map((q, i) => ({
        id: q.id,
        question_text: text(`q${i}`),
        options: q.options.map((_, j) => text(`q${i}-${j}`)),
        correct_option_index: Number(data.get(`correct${i}`)),
      })));
    }}
  >
    {error && <div role="alert" className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-600">{error}</div>}

    <div>
      <label htmlFor="quiz-title" className="mb-1 block text-sm font-medium text-slate-600">Quiz title</label>
      <input id="quiz-title" name="title" className={field} defaultValue={quiz.title} maxLength={255} required />
    </div>

    {(quiz.questions ?? []).map((q, i) => (
      <fieldset key={q.id} className="space-y-3 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
        <legend className="px-1 font-semibold text-slate-700">Question {i + 1}</legend>
        <textarea name={`q${i}`} aria-label={`Question ${i + 1} text`} className={field} defaultValue={q.question_text} maxLength={1000} required />
        {q.options.map((option, j) => (
          <label key={j} className="flex items-center gap-2 text-sm text-slate-600">
            <span className="w-5 font-bold">{String.fromCharCode(65 + j)}</span>
            <input name={`q${i}-${j}`} className={field} defaultValue={option} maxLength={500} required />
          </label>
        ))}
        <label className="block text-sm text-slate-600">
          Correct answer{' '}
          <select name={`correct${i}`} defaultValue={q.correct_option_index} className="rounded-lg border border-slate-300 bg-white px-2 py-1">
            {q.options.map((_, j) => <option key={j} value={j}>{String.fromCharCode(65 + j)}</option>)}
          </select>
        </label>
      </fieldset>
    ))}

    <p className="text-xs text-slate-400">Scores from games already played are not recalculated.</p>
    <div className="flex gap-3">
      <button disabled={saving} className="rounded-xl bg-emerald-600 px-5 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer">
        {saving ? 'Saving…' : 'Save changes'}
      </button>
      <button type="button" onClick={onCancel} disabled={saving} className="rounded-xl bg-slate-100 px-5 py-2.5 font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer">
        Cancel
      </button>
    </div>
  </form>
);

export default QuizEditor;
