// Player: BuzzerView
// The answer pad: the question on top and four big tiles filling the rest of the phone, in a thumb's reach.

import TimerBar from '../shared/TimerBar';
import { OPTION_STYLES } from '../../constants/optionStyles';
import type { QuestionStartPayload } from '../../types';

interface BuzzerViewProps {
  question: QuestionStartPayload;
  timeRemaining: number;
  pending: boolean;
  onAnswer: (index: number) => void;
}

const BuzzerView = ({ question, timeRemaining, pending, onAnswer }: BuzzerViewProps) => {
  const seconds = Math.ceil(timeRemaining);
  const progress = (timeRemaining / question.timeLimitSeconds) * 100;

  return (
    <div className="live on-ink flex h-screen flex-col" style={{ height: '100dvh' }}>
      <TimerBar seconds={seconds} progress={progress} />
      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <p className="font-display text-lg font-bold text-white/80">Question {question.questionIndex + 1}</p>
        <span className={`tile-digit text-4xl ${seconds <= 5 ? '!bg-answer-red !text-white' : ''}`} role="timer" aria-label={`${seconds} seconds left`}>{seconds}</span>
      </div>
      <h2 className="px-5 pt-2 text-[1.65rem] font-extrabold leading-tight sm:mx-auto sm:max-w-3xl sm:text-center sm:text-4xl">{question.questionText}</h2>

      <div className="mt-auto grid flex-1 grid-cols-2 gap-3 px-4 pb-3 pt-5 sm:mx-auto sm:w-full sm:max-w-3xl" style={{ gridAutoRows: 'minmax(0,1fr)' }}>
        {OPTION_STYLES.map((style, i) => (
          <button key={i} disabled={pending || timeRemaining <= 0} onClick={() => onAnswer(i)}
            className={`answer ${style.cls} animate-pop h-full flex-col !items-start !justify-center gap-3 text-[1.35rem] leading-snug`} style={{ animationDelay: `${i * 60}ms` }}>
            <span className="answer-key">{style.label}</span>
            <span>{question.options[i]}</span>
          </button>
        ))}
      </div>
      <p className="hint pb-3 text-center text-sm">{pending ? 'Sending your answer…' : `Up to ${question.points} points`}</p>
    </div>
  );
};

export default BuzzerView;
