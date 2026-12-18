import { useState } from 'react';
import type { Quiz, QuizEdit } from '../../types';
import QuestionFields from './QuestionFields';

type QuizEditorProps = {
  quiz: Quiz;
  saving: boolean;
  error: string;
  onSave: (title: string, questions: QuizEdit[]) => void;
  onCancel: () => void;
};

// Corrects wording and the answer key of existing questions. Adding or removing questions is not offered,
// because games already played refer to them. The form is uncontrolled and stays mounted while a save is
// in flight or fails, so nothing the host typed is lost. Cancel asks first once something has been changed.
const QuizEditor = ({ quiz, saving, error, onSave, onCancel }: QuizEditorProps) => {
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <form
      className="space-y-5"
      onChange={() => { setDirty(true); setConfirming(false); }}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const text = (name: string) => String(data.get(name) ?? '').trim();
        onSave(text('title'), (quiz.questions ?? []).map((q, i) => ({
          id: q.id,
          question_text: text(`q${i}`),
          options: q.options.map((_, j) => text(`q${i}-${j}`)),
          correct_option_index: Number(data.get(`correct${i}`)),
          explanation: text(`exp${i}`),
        })));
      }}
    >
      {error && <div role="alert" className="rounded-2xl border-2 border-bad bg-[#ffe9ec] p-4 font-semibold text-bad">{error}</div>}

      <div>
        <label htmlFor="quiz-title" className="label">Quiz title</label>
        <input id="quiz-title" name="title" className="field font-display text-xl font-bold" defaultValue={quiz.title} maxLength={255} required />
      </div>

      {(quiz.questions ?? []).map((q, i) => (
        <QuestionFields key={q.id} index={i} text={q.question_text} options={q.options} correct={q.correct_option_index} explanation={q.explanation} />
      ))}

      <p className="hint">Scores from games already played are not recalculated.</p>
      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border-[2.5px] border-ink bg-white p-3 shadow-hard">
        {confirming ? (<>
          <p role="alert" className="flex-1 px-2 font-semibold">Discard your changes?</p>
          <button type="button" onClick={() => setConfirming(false)} className="btn">Keep editing</button>
          <button type="button" onClick={onCancel} className="btn btn-danger">Discard changes</button>
        </>) : (<>
          <button disabled={saving} className="btn btn-primary">{saving ? 'Saving…' : 'Save changes'}</button>
          <button type="button" onClick={() => (dirty ? setConfirming(true) : onCancel())} disabled={saving} className="btn btn-quiet">Cancel</button>
        </>)}
      </div>
    </form>
  );
};

export default QuizEditor;
