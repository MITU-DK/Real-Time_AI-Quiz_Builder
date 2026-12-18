import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { EXPLANATION_MAX } from '../../services/explanation';

// One question as form fields. Shared by the draft review and the quiz editor, so both read the same field names:
// q{i}, q{i}-{j}, correct{i} (a radio group) and exp{i}. The forms are uncontrolled, so nothing typed is lost on a failed save.
const KEY_ON = ['peer-checked:bg-answer-red', 'peer-checked:bg-answer-blue', 'peer-checked:bg-answer-yellow', 'peer-checked:bg-answer-green'];

type Props = { index: number; text: string; options: string[]; correct: number; explanation: string | null | undefined; below?: ReactNode };

export default function QuestionFields({ index: i, text, options, correct, explanation, below }: Props) {
  return (
    <fieldset className="panel-flat p-5 sm:p-6">
      <legend className="sr-only">Question {i + 1}</legend>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-1 grid h-9 w-9 flex-none place-items-center rounded-full bg-ink font-display text-lg font-extrabold text-white">{i + 1}</span>
        <textarea name={`q${i}`} aria-label={`Question ${i + 1} text`} className="field min-h-[3.5rem] text-lg font-semibold" rows={3} defaultValue={text} maxLength={1000} required />
      </div>
      {below}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {options.map((option, j) => (
          <div key={j} className="flex items-center gap-2.5">
            <label className="relative flex-none cursor-pointer">
              <input type="radio" name={`correct${i}`} value={j} defaultChecked={j === correct} aria-label={`Option ${String.fromCharCode(65 + j)} is the correct answer`} className="peer sr-only" />
              <span aria-hidden="true" className={`grid h-11 w-11 place-items-center rounded-xl border-2 border-ink bg-white font-display text-lg font-extrabold transition peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 ${KEY_ON[j % 4]} ${j === 2 ? 'peer-checked:text-ink' : ''}`}>
                {String.fromCharCode(65 + j)}
              </span>
              <Check aria-hidden="true" strokeWidth={4} className={`absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full border-2 border-ink bg-sun p-0.5 text-ink opacity-0 peer-checked:opacity-100`} />
            </label>
            <input name={`q${i}-${j}`} aria-label={`Question ${i + 1} answer ${String.fromCharCode(65 + j)}`} className="field" defaultValue={option} maxLength={500} required />
          </div>
        ))}
      </div>
      <p className="hint mt-2">Tap a letter to mark the correct answer.</p>
      <label className="mt-4 block">
        <span className="label">Why that answer is right <span className="font-normal hint">(optional, players see it after the round)</span></span>
        <textarea name={`exp${i}`} aria-label={`Question ${i + 1} explanation`} className="field" rows={2} defaultValue={explanation ?? ''} maxLength={EXPLANATION_MAX} />
      </label>
    </fieldset>
  );
}
