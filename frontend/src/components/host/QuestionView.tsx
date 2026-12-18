// Host: QuestionView
// The big-screen display during a question: the question as large type, the four answers, the timer and how many have answered.

import QuestionImage from '../shared/QuestionImage';
import TimerBar from '../shared/TimerBar';
import { OPTION_STYLES } from '../../constants/optionStyles';
import { HOW_TO_ANSWER } from '../../services/answers';
import type { QuestionStartPayload } from '../../types';

interface QuestionViewProps {
  question: QuestionStartPayload;
  timeRemaining: number;
  answerCount: number;
  totalPlayers: number;
}

const QuestionView = ({ question, timeRemaining, answerCount, totalPlayers }: QuestionViewProps) => {
  const seconds = Math.ceil(timeRemaining);
  const progress = (timeRemaining / question.timeLimitSeconds) * 100;

  return (
    <div className="live on-ink flex flex-col">
      <TimerBar seconds={seconds} progress={progress} />
      <div className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col gap-8 px-6 py-6 sm:px-10">
        <div className="flex items-center justify-between gap-4">
          <p className="font-display text-2xl font-bold text-white/85">Question {question.questionIndex + 1}</p>
          <span className={`tile-digit text-6xl ${seconds <= 5 ? '!bg-answer-red !text-white' : ''}`} aria-label={`${seconds} seconds left`} role="timer">{seconds}</span>
        </div>

        <h2 className="mx-auto my-auto max-w-[24ch] text-center text-4xl font-extrabold leading-[1.08] sm:text-6xl lg:max-w-[28ch]">{question.questionText}</h2>

        <QuestionImage id={question.imageId} className="max-h-[34vh]" />
        {HOW_TO_ANSWER[question.type] && <p className={`text-center font-display font-bold text-sun ${question.type === 'text' ? 'mb-auto text-4xl sm:text-5xl' : 'text-2xl sm:text-3xl'}`}>{HOW_TO_ANSWER[question.type]}</p>}

        <div key={question.questionIndex} className="grid gap-4 md:grid-cols-2">
          {question.options.map((option, i) => (
            <div key={i} className={`answer ${OPTION_STYLES[i].cls} animate-pop min-h-[6.5rem] sm:text-3xl`} style={{ animationDelay: `${i * 70}ms` }}>
              {question.type !== 'order' && <span className="answer-key">{OPTION_STYLES[i].label}</span>}
              <span>{option}</span>
            </div>
          ))}
        </div>

        <p className="flex items-center justify-center gap-3 text-xl font-bold">
          <span className="tile-digit text-3xl">{answerCount}</span> of <span className="tile-digit text-3xl">{totalPlayers}</span> answered
          <span className="hint ml-3 font-medium">Up to {question.points} points</span>
        </p>
      </div>
    </div>
  );
};

export default QuestionView;
