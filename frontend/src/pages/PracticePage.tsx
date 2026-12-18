import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy } from 'lucide-react';
import AnswerPad from '../components/player/AnswerPad';
import Logo from '../components/shared/Logo';
import PinTiles from '../components/shared/PinTiles';
import QuestionImage from '../components/shared/QuestionImage';
import { localDay, practiceLink, whenText } from '../services/practice';
import { usePractice } from './usePractice';

const WAITS = ['1 day', '3 days', '7 days'];
const questions = (n: number) => `${n} question${n === 1 ? '' : 's'}`;

// Where a question is on its way to being learned: one tile per wait, filled for each one it has passed.
const Track = ({ step }: { step: number }) => (
  <ol aria-label={`${step} of 3 right in a row`} className="flex gap-2">
    {WAITS.map((wait, i) => (
      <li key={wait} aria-hidden="true" className={`flex h-9 items-center gap-1.5 rounded-lg border-2 px-2.5 text-sm font-bold ${i < step ? 'border-sun bg-sun text-ink' : 'border-white/35 text-white/75'}`}>
        {i < step && <Check size={15} strokeWidth={4} />}{wait}
      </li>
    ))}
  </ol>
);

export default function PracticePage() {
  const { token, state, reveal, error, pending, choosing, answer, remove, next, retry, choose } = usePractice();
  const card = state?.card;

  return (
    <main className="live on-ink px-5 py-8">
      <div className="mx-auto w-full max-w-2xl">
        <Link to="/" aria-label="QuizArena home" className="inline-block"><Logo onInk /></Link>

        {error && (
          <div role="alert" className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-bad bg-[#ffe9ec] p-4 font-semibold text-bad">
            <span className="flex-1">{error}</span>{token && !state && <button type="button" onClick={retry} className="btn">Try again</button>}
          </div>
        )}

        {choosing && (
          <section className="mt-8 rounded-3xl border-[2.5px] border-white p-6 sm:p-8">
            <h1 className="text-4xl font-extrabold">Which list do you want here?</h1>
            <p className="hint mt-3 !text-lg">This device already has a practice list, and the link you opened is for another one. If you switch, you can only get back to the old list with its own link.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={() => choose(false)} className="btn btn-ghost">Keep the list on this device</button>
              <button type="button" onClick={() => choose(true)} className="btn btn-sun">Use the list from the link</button>
            </div>
          </section>
        )}

        {!token && !choosing && (
          <section className="mt-10">
            <h1 className="text-5xl font-extrabold">Practise your mistakes</h1>
            <p className="hint mt-4 max-w-[52ch] !text-xl">After a game or homework, press “Practise my mistakes”. Each question you missed comes back after 1 day, then 3, then 7. Get it right every time and you have learned it.</p>
            <Link to="/play" className="btn btn-sun btn-big mt-8">Join a game</Link>
          </section>
        )}

        {token && !state && !error && <p role="status" className="hint mt-8 !text-lg">Loading…</p>}

        {reveal && (
          <section className="mt-8">
            <Track step={reveal.correct ? reveal.card.step + 1 : 0} />
            <div role="status">
              <h1 className="mt-6 text-5xl font-extrabold">{reveal.correct ? 'Right!' : 'Not quite'}</h1>
              <p className="mt-4 text-2xl font-bold">{reveal.card.text}</p>
              <p className="mt-3 text-xl">The answer is <strong className="[overflow-wrap:anywhere]">{reveal.rightAnswer}</strong>.</p>
              {reveal.explanation && <p className="mt-4 rounded-2xl bg-white p-4 text-lg text-ink">{reveal.explanation}</p>}
              <p className="mt-5 text-lg font-semibold">{reveal.nextDay ? `It comes back ${whenText(reveal.nextDay, localDay())}.` : 'You have learned this one. It will not come back.'}</p>
            </div>
            <button type="button" autoFocus onClick={next} className="btn btn-sun btn-big mt-7 w-full sm:w-auto">{reveal.after.card ? 'Next question' : 'Finish'}</button>
          </section>
        )}

        {!reveal && card && state && (
          <section className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-display text-lg font-bold">{questions(state.due)} left today</p>
              <Track step={card.step} />
            </div>
            <h1 className="mt-6 text-3xl font-extrabold leading-tight [overflow-wrap:anywhere]">{card.text}</h1>
            <QuestionImage id={card.imageId} className="mt-5 max-h-72" />
            <AnswerPad key={card.id} type={card.type} options={card.options} disabled={false} pending={pending} onAnswer={given => void answer(given)} />
          </section>
        )}

        {!reveal && state && !card && token && <Done key={token} state={state} token={token} pending={pending} onRemove={() => void remove()} />}
      </div>
    </main>
  );
}

function Done({ state, token, pending, onRemove }: { state: NonNullable<ReturnType<typeof usePractice>['state']>; token: string; pending: boolean; onRemove: () => void }) {
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);
  const link = practiceLink(window.location.origin, token);
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); } };

  return (
    <section className="mt-10">
      <h1 className="text-5xl font-extrabold">{state.next ? 'Nothing due today' : 'You have learned them all'}</h1>
      {state.next && <p className="mt-4 text-2xl font-bold">{questions(state.next.count)} {state.next.count === 1 ? 'comes' : 'come'} back {whenText(state.next.day, localDay())}.</p>}
      <div className="mt-8 flex items-center gap-4">
        <PinTiles value={String(state.learned)} className="text-6xl" />
        <p className="text-xl font-semibold">of {questions(state.total)} learned</p>
      </div>

      <div className="mt-10 rounded-3xl border-[2.5px] border-white p-5 sm:p-6">
        <h2 className="text-2xl font-bold">Keep your personal link</h2>
        <p className="hint mt-2 max-w-[56ch] !text-base">Your list is saved in this browser, and some browsers clear it after a week. Send yourself the link to open the list anywhere. Anyone with the link can open it too.</p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input readOnly aria-label="Your personal link" value={link} onFocus={event => event.target.select()} className="field min-w-0 !text-ink" />
          <button type="button" onClick={() => void copy()} className="btn btn-sun flex-none"><Copy size={17} aria-hidden="true" />{copied ? 'Copied' : 'Copy link'}</button>
        </div>
      </div>

      <div className="mt-6">
        {asking ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="font-semibold">Delete this list and its progress for good?</p>
            <button type="button" onClick={() => setAsking(false)} disabled={pending} className="btn btn-ghost">Keep it</button>
            <button type="button" onClick={onRemove} disabled={pending} className="btn btn-danger">Delete list</button>
          </div>
        ) : <button type="button" onClick={() => setAsking(true)} className="font-bold underline underline-offset-4">Delete my practice list</button>}
      </div>
    </section>
  );
}
