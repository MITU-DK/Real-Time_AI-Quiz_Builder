import type { ReportQuestion } from '../../types';

const LETTERS = ['A', 'B', 'C', 'D'];

// One card per question: how many answered, how many were right, and a bar per option showing how often it was
// chosen. The correct option is marked with text as well as colour.
const QuestionBars = ({ questions }: { questions: ReportQuestion[] }) => (
  <ol className="w-full max-w-2xl space-y-4 z-10">
    {questions.map(q => {
      const most = Math.max(1, ...q.optionCounts);
      return (
        <li key={q.questionId} className="rounded-2xl bg-white/90 border border-slate-200 p-5 shadow-sm">
          <h3 className="font-semibold text-slate-800">{q.order + 1}. {q.text}</h3>
          <p className="text-sm text-slate-500 mt-1">
            {q.answered === 0
              ? 'Nobody answered this question.'
              : `${q.answered} answered · ${q.correctPercent}% correct${q.averageTimeMs === null ? '' : ` · ${(q.averageTimeMs / 1000).toFixed(1)} s on average`}`}
          </p>
          <ul className="mt-3 space-y-2">
            {q.options.map((option, index) => {
              const correct = index === q.correctOptionIndex;
              return (
                <li key={index} className="text-sm">
                  <div className="flex justify-between gap-3 text-slate-700">
                    <span>{LETTERS[index]}. {option}{correct && <strong className="ml-2 text-emerald-700">✓ correct</strong>}</span>
                    <span>{q.optionCounts[index]}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 mt-1" aria-hidden="true">
                    <div className={`h-2 rounded-full ${correct ? 'bg-emerald-500' : 'bg-slate-400'}`}
                      style={{ width: `${(q.optionCounts[index] / most) * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
          {q.mostChosenWrongOption !== null && (
            <p className="text-xs text-slate-500 mt-3">Most chosen wrong answer: {LETTERS[q.mostChosenWrongOption]}</p>
          )}
        </li>
      );
    })}
  </ol>
);

export default QuestionBars;
