// Player: BuzzerView
// The answer pad: the question on top and the answer pad filling the rest of the phone, in a thumb's reach.

import TimerBar from '../shared/TimerBar';
import QuestionImage from '../shared/QuestionImage';
import AnswerPad from './AnswerPad';
import type { PlayerAnswer, QuestionStartPayload } from '../../types';

interface BuzzerViewProps {
  question: QuestionStartPayload;
  timeRemaining: number;
  pending: boolean;
  onAnswer: (answer: PlayerAnswer) => void;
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

      <QuestionImage id={question.imageId} className="mt-3 max-h-[24vh] max-w-[92vw]" />
      <AnswerPad key={question.questionIndex} fill type={question.type} options={question.options} disabled={timeRemaining <= 0} pending={pending} onAnswer={onAnswer} />
      <p className="hint pb-3 pt-2 text-center text-sm">{pending ? 'Sending your answer…' : `Up to ${question.points} points`}</p>
    </div>
  );
};

export default BuzzerView;
