import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useAssignmentPlay } from './useAssignmentPlay';

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

// A student plays a homework assignment alone at /a/:code. No account; one question at a time, timed by the server.
const AssignmentPlayPage = () => {
  const { code = '' } = useParams();
  const { info, loadError, state, formError, feedback, pending, secondsLeft, start, answer } = useAssignmentPlay(code.toUpperCase());
  const [nickname, setNickname] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (nickname.trim()) void start(nickname.trim());
  };

  return (
    <main className="min-h-screen bg-[#f7f3ea] px-5 py-8 text-slate-900">
      <div className="mx-auto w-full max-w-2xl">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand-700">QuizArena homework</p>

        {loadError && <div role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{loadError}</div>}
        {!info && !loadError && <p className="mt-6 text-slate-500">Loading…</p>}

        {info && !state && (
          <section className="mt-3 rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
            <h1 className="font-[Outfit] text-3xl font-bold text-slate-950">{info.title}</h1>
            <p className="mt-2 text-slate-600">
              {info.questionCount} questions, one at a time, each with its own timer. Due {new Date(info.deadline).toLocaleString()}.
            </p>
            {!info.open ? (
              <div role="alert" className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4 font-medium text-amber-800">
                This assignment is closed. The deadline has passed.
              </div>
            ) : (
              <form onSubmit={submit} className="mt-6">
                {formError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">{formError}</div>}
                <label htmlFor="student-name" className="mb-2 block text-sm font-semibold text-slate-700">Your name</label>
                <input
                  id="student-name" value={nickname} onChange={e => setNickname(e.target.value)} maxLength={50} autoComplete="name"
                  placeholder="Name your teacher will recognise"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-slate-950 focus:ring-4 focus:ring-slate-200"
                />
                <p className="mt-2 text-sm text-slate-500">You get one attempt. Refreshing the page keeps your place, but the timer keeps running.</p>
                <button type="submit" disabled={pending || !nickname.trim()}
                  className="mt-5 w-full cursor-pointer rounded-lg bg-slate-950 py-3.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
                  {pending ? 'Starting…' : 'Start'}
                </button>
              </form>
            )}
          </section>
        )}

        {state?.phase === 'question' && state.question && (
          <section className="mt-3">
            <div className="flex items-center justify-between text-sm font-semibold text-slate-600">
              <span>Question {state.question.index + 1} of {state.total}</span>
              <span aria-label="Time left" className={secondsLeft <= 5 ? 'text-red-600' : ''}>{secondsLeft}s</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
              <div className="h-full bg-brand-600 transition-all duration-200"
                style={{ width: `${Math.min(100, (secondsLeft / state.question.timeLimitSeconds) * 100)}%` }} />
            </div>
            <div role="status" aria-live="polite" className="min-h-8 pt-3 text-sm font-semibold">
              {feedback?.kind === 'right' && <span className="text-emerald-700">Correct! +{feedback.points} points</span>}
              {feedback?.kind === 'wrong' && <span className="text-red-700">Not quite. The answer was {OPTION_LABELS[feedback.correctOptionIndex ?? 0]}.</span>}
              {feedback?.kind === 'late' && <span className="text-amber-700">Time ran out on that question.</span>}
            </div>
            {formError && <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">{formError}</div>}
            <h2 className="font-[Outfit] text-2xl font-bold text-slate-950">{state.question.text}</h2>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {state.question.options.map((option, i) => (
                <button key={i} disabled={pending || secondsLeft === 0} onClick={() => void answer(i)}
                  className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-300 bg-white p-4 text-left font-medium shadow-sm transition hover:border-slate-950 disabled:cursor-not-allowed disabled:opacity-60">
                  <span className="grid h-8 w-8 place-items-center rounded-md bg-slate-950 text-sm font-bold text-white">{OPTION_LABELS[i]}</span>
                  <span>{option}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {state?.phase === 'finished' && (
          <section className="mt-3 rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <h1 className="font-[Outfit] text-3xl font-bold text-slate-950">All done, {state.nickname}!</h1>
            <p className="mt-4 font-[Outfit] text-5xl font-bold text-brand-700">{state.score} pts</p>
            <p className="mt-2 text-slate-600">You answered {state.answered} of {state.total} questions in time.</p>
            <p className="mt-6 text-sm text-slate-500">Your teacher can see your result. You can close this page.</p>
          </section>
        )}
      </div>
    </main>
  );
};

export default AssignmentPlayPage;
