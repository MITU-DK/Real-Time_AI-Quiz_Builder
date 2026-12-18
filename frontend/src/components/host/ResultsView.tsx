// Host: ResultsView
// Shown after a question closes: the right answer. For questions with options every wrong one is dimmed; an order question is
// shown in its right order, and a typed one with every answer that was accepted.
// The store moves on to the leaderboard after a few seconds.

import { Check } from 'lucide-react';
import { OPTION_STYLES } from '../../constants/optionStyles';
import type { AnswerKey, QuestionStartPayload } from '../../types';

interface ResultsViewProps {
  question: QuestionStartPayload;
  correctOptionIndex: number | null;
  correctAnswer: AnswerKey;
}

const ResultsView = ({ question, correctOptionIndex, correctAnswer }: ResultsViewProps) => {
  const key = correctAnswer ?? [];
  const isRight = (option: number) => (question.type === 'multi' ? key.includes(option) : option === correctOptionIndex);
  return (
    <div className="live on-ink flex flex-col justify-center">
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-8 px-6 py-10 sm:px-10">
        <h2 className="mx-auto max-w-[28ch] text-center text-3xl font-extrabold leading-tight sm:text-5xl">{question.questionText}</h2>
        {question.type === 'order' ? (
          <ol aria-label="The right order" className="mx-auto grid w-full max-w-3xl gap-4">
            {key.map((option, place) => (
              <li key={place} className={`answer ${OPTION_STYLES[Number(option)].cls} sm:text-3xl`}><span className="answer-key">{place + 1}</span><span>{question.options[Number(option)]}</span></li>
            ))}
          </ol>
        ) : question.type === 'text' ? (
          <div className="text-center">
            <p className="font-display text-2xl font-bold text-sun">{key.length > 1 ? 'Accepted answers' : 'The answer'}</p>
            <ul className="mt-4 flex flex-wrap justify-center gap-4">
              {key.map((accepted, i) => <li key={i} className="rounded-3xl bg-white px-6 py-4 font-display text-4xl font-extrabold text-ink sm:text-5xl">{accepted}</li>)}
            </ul>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {question.options.map((option, i) => (
              <div key={i} className={`answer ${OPTION_STYLES[i].cls} min-h-[6.5rem] sm:text-3xl ${isRight(i) ? 'ring-8 ring-white' : 'opacity-25'}`}>
                <span className="answer-key">{OPTION_STYLES[i].label}</span>
                <span className="flex-1">{option}</span>
                {isRight(i) && <span className="flex items-center gap-1 rounded-full bg-white px-3 py-1 text-lg text-ink"><Check size={20} strokeWidth={4} aria-hidden="true" />Correct</span>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ResultsView;
