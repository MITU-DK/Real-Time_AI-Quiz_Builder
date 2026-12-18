import { Check } from 'lucide-react';
import { OPTION_STYLES } from '../../constants/optionStyles';
import type { QuizRow } from '../../types';

// A question's answers as the host reads them in the library, with the right ones marked.
export default function AnswerList({ question: q }: { question: QuizRow }) {
  const key = q.answer ?? [];
  if (q.type === 'text') {
    return <p className="font-semibold"><span className="hint">Accepted: </span>{key.join(', ')}</p>;
  }
  if (q.type === 'order') {
    return (
      <ol className="grid gap-2">
        {key.map((option, place) => (
          <li key={place} className="flex items-center gap-3 rounded-2xl border-2 border-ink/15 px-3 py-2.5 font-semibold">
            <span className="grid h-8 w-8 flex-none place-items-center rounded-lg bg-ink font-display font-extrabold text-white">{place + 1}</span>{q.options[Number(option)]}
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {q.options.map((option, i) => {
        const correct = q.type === 'multi' ? key.includes(i) : i === q.correct_option_index;
        return (
          <li key={i} className={`flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5 font-semibold ${correct ? `answer-${i} border-ink text-white ${i === 2 ? '!text-ink' : ''}` : 'border-ink/15 text-ink/75'}`}>
            <span className={`grid h-8 w-8 flex-none place-items-center rounded-lg font-display font-extrabold ${correct ? 'bg-white text-ink' : OPTION_STYLES[i].cls + ' text-white'} ${!correct && i === 2 ? '!text-ink' : ''}`}>{OPTION_STYLES[i].label}</span>
            <span className="flex-1">{option}</span>
            {correct && <span className="flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-sm text-ink"><Check size={15} strokeWidth={4} aria-hidden="true" />Correct</span>}
          </li>
        );
      })}
    </ul>
  );
}
