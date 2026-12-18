// Host: ResultsView
// Shown after a question closes: all four answers, with every wrong one dimmed and the right one marked.
// The store moves on to the leaderboard after a few seconds.

import { Check } from 'lucide-react';
import { OPTION_STYLES } from '../../constants/optionStyles';
import type { QuestionStartPayload } from '../../types';

interface ResultsViewProps {
  question: QuestionStartPayload;
  correctOptionIndex: number | null;
}

const ResultsView = ({ question, correctOptionIndex }: ResultsViewProps) => (
  <div className="live on-ink flex flex-col justify-center">
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-8 px-6 py-10 sm:px-10">
      <h2 className="mx-auto max-w-[28ch] text-center text-3xl font-extrabold leading-tight sm:text-5xl">{question.questionText}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {question.options.map((option, i) => {
          const correct = i === correctOptionIndex;
          return (
            <div key={i} className={`answer ${OPTION_STYLES[i].cls} min-h-[6.5rem] sm:text-3xl ${correct ? 'ring-8 ring-white' : 'opacity-25'}`}>
              <span className="answer-key">{OPTION_STYLES[i].label}</span>
              <span className="flex-1">{option}</span>
              {correct && <span className="flex items-center gap-1 rounded-full bg-white px-3 py-1 text-lg text-ink"><Check size={20} strokeWidth={4} aria-hidden="true" />Correct</span>}
            </div>
          );
        })}
      </div>
    </div>
  </div>
);

export default ResultsView;
