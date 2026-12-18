import { Check } from 'lucide-react';
import { LETTERS } from '../../services/answers';
import type { ReportQuestion } from '../../types';

// One block per question: how many answered, how many were right, and a bar per option showing how often it was
// chosen, or for typed answers the most common ones. The correct option is marked with text and a check as well as colour.
const QuestionBars = ({ questions }: { questions: ReportQuestion[] }) => (
  <ol className="space-y-5">
    {questions.map(q => {
      const most = Math.max(1, ...q.optionCounts);
      return (
        <li key={q.questionId} className="panel-flat p-5 sm:p-6">
          <h3 className="flex gap-3 text-xl font-bold leading-snug">
            <span aria-hidden="true" className="grid h-9 w-9 flex-none place-items-center rounded-full bg-ink font-display text-lg font-extrabold text-white">{q.order + 1}</span>
            <span><span className="sr-only">{q.order + 1}. </span>{q.text}</span>
          </h3>
          <p className="hint mt-2">
            {q.answered === 0
              ? 'Nobody answered this question.'
              : `${q.answered} answered · ${q.correctPercent}% correct${q.averageTimeMs === null ? '' : ` · ${(q.averageTimeMs / 1000).toFixed(1)} s on average`}`}
          </p>
          <ul className="mt-4 space-y-3">
            {q.optionCounts.length > 0 && q.options.map((option, index) => {
              const correct = q.type === 'multi' ? (q.answer ?? []).includes(index) : index === q.correctOptionIndex;
              return (
                <li key={index}>
                  <div className="flex justify-between gap-3 font-semibold">
                    <span>{LETTERS[index]}. {option}{correct && <strong className="ml-2 inline-flex items-center gap-1 rounded-full bg-[#c9f3dd] px-2 py-0.5 text-sm text-good"><Check size={14} strokeWidth={4} aria-hidden="true" />correct</strong>}</span>
                    <span className="tabular-nums">{q.optionCounts[index]}</span>
                  </div>
                  <div className="mt-1 h-3 rounded-full bg-brand-50" aria-hidden="true">
                    <div className={`h-3 rounded-full border-2 border-ink ${correct ? 'bg-answer-green' : 'bg-brand-300'}`} style={{ width: `${Math.max(2, (q.optionCounts[index] / most) * 100)}%` }} hidden={q.optionCounts[index] === 0} />
                  </div>
                </li>
              );
            })}
          </ul>
          {q.type === 'order' && <p className="mt-4 font-semibold"><span className="hint">Right order: </span>{(q.answer ?? []).map(i => q.options[Number(i)]).join(', ')}</p>}
          {q.type === 'text' && (<>
            <p className="mt-4 font-semibold"><span className="hint">Accepted: </span>{(q.answer ?? []).join(', ')}</p>
            {q.topAnswers.length > 0 && <p className="mt-3 font-bold">Most common answers</p>}
            <ul className="mt-1 space-y-1">
              {q.topAnswers.map(a => <li key={a.text} className="flex justify-between gap-3"><span className="min-w-0 break-words">{a.text}{a.correct && <strong className="ml-2 text-good">correct</strong>}</span><span className="tabular-nums">{a.count}</span></li>)}
            </ul>
          </>)}
          {q.mostChosenWrongOption !== null && <p className="hint mt-4 text-sm">Most chosen wrong answer: {LETTERS[q.mostChosenWrongOption]}</p>}
        </li>
      );
    })}
  </ol>
);

export default QuestionBars;
