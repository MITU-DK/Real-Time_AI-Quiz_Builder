// Player: LockedView
// Shown after the player has tapped an answer: what they chose, and that the round is waiting for the others.

import { Check } from 'lucide-react';
import { OPTION_STYLES } from '../../constants/optionStyles';
import { describeAnswer } from '../../services/answers';
import type { PlayerAnswer, QuestionStartPayload } from '../../types';

interface LockedViewProps {
  myAnswer: PlayerAnswer;
  question: QuestionStartPayload;
}

const LockedView = ({ myAnswer, question }: LockedViewProps) => {
  const style = typeof myAnswer === 'number' ? OPTION_STYLES[myAnswer] : null;
  const text = describeAnswer(question.type, question.options, myAnswer);
  return (
    <div className="live on-ink flex flex-col items-center justify-center gap-6 p-6 text-center">
      <span className="grid h-20 w-20 place-items-center rounded-full bg-sun text-ink"><Check size={44} strokeWidth={4} aria-hidden="true" /></span>
      <div>
        <h2 className="text-4xl font-extrabold">Answer Locked!</h2>
        <p className="hint mt-2 text-lg">Waiting for the others…</p>
      </div>
      {style ? (
        <div className={`answer ${style.cls} max-w-sm`} aria-label={`Your answer: ${style.label}`}>
          <span className="answer-key">{style.label}</span>
          <span>{text}</span>
        </div>
      ) : <p className="max-w-sm rounded-[20px] border-[3px] border-white px-5 py-4 text-xl font-bold"><span className="sr-only">Your answer: </span>{text}</p>}
    </div>
  );
};

export default LockedView;
