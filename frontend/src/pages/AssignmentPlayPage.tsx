import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import Logo from '../components/shared/Logo';
import QuestionImage from '../components/shared/QuestionImage';
import AnswerPad from '../components/player/AnswerPad';
import PractiseMistakes from '../components/player/PractiseMistakes';
import { loadAttemptToken } from '../services/assignmentApi';
import { useAssignmentPlay } from './useAssignmentPlay';

// A student plays a homework assignment alone at /a/:code. No account; one question at a time, timed by the server.
const AssignmentPlayPage = () => {
  const { code = '' } = useParams();
  const { info, loadError, state, formError, feedback, pending, secondsLeft, start, answer } = useAssignmentPlay(code.toUpperCase());
  const attemptToken = state?.phase === 'finished' ? loadAttemptToken(code) : null;
  const practiceSource = attemptToken && { from: 'homework' as const, code: code.toUpperCase(), token: attemptToken };
  const [nickname, setNickname] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (nickname.trim()) void start(nickname.trim());
  };

  return (
    <main className="live on-ink px-5 py-8">
      <div className="mx-auto w-full max-w-2xl">
        <Logo onInk />

        {loadError && <div role="alert" className="mt-6 rounded-2xl border-2 border-bad bg-[#ffe9ec] p-4 font-semibold text-bad">{loadError}</div>}
        {!info && !loadError && <p role="status" className="hint mt-6 text-lg">Loading…</p>}

        {info && !state && (
          <section className="mt-8 rounded-3xl border-[2.5px] border-white bg-white p-6 text-ink sm:p-8">
            <h1 className="text-4xl font-extrabold">{info.title}</h1>
            <p className="hint mt-2 text-lg">
              {info.questionCount} questions, one at a time, each with its own timer. Due {new Date(info.deadline).toLocaleString()}.
            </p>
            {!info.open ? (
              <div role="alert" className="mt-5 rounded-2xl border-2 border-answer-yellow bg-[#fff4d6] p-4 font-semibold">This assignment is closed. The deadline has passed.</div>
            ) : (
              <form onSubmit={submit} className="mt-6">
                {formError && <div role="alert" className="mb-4 rounded-2xl border-2 border-bad bg-[#ffe9ec] p-3 font-semibold text-bad">{formError}</div>}
                <label htmlFor="student-name" className="label">Your name</label>
                <input id="student-name" value={nickname} onChange={e => setNickname(e.target.value)} maxLength={50} autoComplete="name"
                  placeholder="A name your teacher will recognise" className="field text-lg" />
                <p className="hint mt-2">You get one attempt. Refreshing the page keeps your place, but the timer keeps running.</p>
                <button type="submit" disabled={pending || !nickname.trim()} className="btn btn-sun btn-big mt-5 w-full">{pending ? 'Starting…' : 'Start'}</button>
              </form>
            )}
          </section>
        )}

        {state?.phase === 'question' && state.question && (
          <section className="mt-6">
            <div className="flex items-center justify-between font-display text-lg font-bold">
              <span>Question {state.question.index + 1} of {state.total}</span>
              <span role="timer" aria-label="Time left" className={`tile-digit text-3xl ${secondsLeft <= 5 ? '!bg-answer-red !text-white' : ''}`}>{secondsLeft}s</span>
            </div>
            <div className="mt-2 h-3 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
              <div className={`h-full transition-all duration-200 ${secondsLeft <= 5 ? 'bg-answer-red' : 'bg-sun'}`} style={{ width: `${Math.min(100, (secondsLeft / state.question.timeLimitSeconds) * 100)}%` }} />
            </div>
            <div role="status" aria-live="polite" className="min-h-9 pt-3 text-lg font-extrabold">
              {feedback?.kind === 'right' && <span className="inline-block rounded-2xl bg-answer-green px-3 py-1">Correct! +{feedback.points} points</span>}
              {feedback?.kind === 'wrong' && <span className="inline-block rounded-2xl bg-answer-red px-3 py-1">Not quite. The answer was {feedback.rightAnswer}.</span>}
              {feedback?.kind === 'late' && <span className="inline-block rounded-2xl bg-answer-yellow px-3 py-1 text-ink">Time ran out on that question.</span>}
            </div>
            {formError && <div role="alert" className="mb-3 rounded-2xl border-2 border-bad bg-[#ffe9ec] p-3 font-semibold text-bad">{formError}</div>}
            <h2 className="mt-2 text-3xl font-extrabold leading-tight">{state.question.text}</h2>
            <QuestionImage id={state.question.imageId} className="mt-5 max-h-72" />
            <AnswerPad key={state.question.index} type={state.question.type} options={state.question.options} disabled={secondsLeft === 0} pending={pending} onAnswer={given => void answer(given)} />
          </section>
        )}

        {state?.phase === 'finished' && (
          <section className="mt-8 rounded-3xl border-[2.5px] border-white p-8 text-center">
            <h1 className="text-4xl font-extrabold">All done, {state.nickname}!</h1>
            <p className="mt-5 font-display text-6xl font-extrabold">{state.score} pts</p>
            <p className="hint mt-4 text-lg">You answered {state.answered} of {state.total} questions in time.</p>
            <p className="hint mt-4">Your teacher can see your result.</p>
            {practiceSource && <PractiseMistakes source={practiceSource} />}
          </section>
        )}
      </div>
    </main>
  );
};

export default AssignmentPlayPage;
