import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import Chest from './Chest';

// The four ways to use a quiz, laid out like the four answers of a question. Each one shows a piece of the real screen.

const BigScreen = () => (
  <div className="w-full max-w-[340px] rounded-2xl border-[2.5px] border-ink bg-ink p-4 text-white">
    <div className="flex justify-center gap-1 text-[2.1rem]">
      {[...'482917'].map((digit, i) => <span key={i} className="tile-digit !bg-white !text-ink">{digit}</span>)}
    </div>
    <div className="mt-3 grid grid-cols-2 gap-1.5">
      {['bg-answer-red', 'bg-answer-blue', 'bg-answer-yellow', 'bg-answer-green'].map(colour => <i key={colour} className={`h-5 rounded-md ${colour}`} />)}
    </div>
  </div>
);

const Chests = () => (
  <div className="flex w-full max-w-[360px] items-end justify-between gap-3">
    <Chest className="w-[28%]" />
    <div className="relative w-[34%]">
      <span className="absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-ink bg-white px-3 py-0.5 font-display text-lg font-extrabold">Steal!</span>
      <Chest open className="w-full" />
    </div>
    <Chest className="w-[28%]" />
  </div>
);

const Report = () => (
  <div className="w-full max-w-[340px] space-y-2.5 rounded-2xl border-[2.5px] border-ink bg-white p-4">
    {[['Question 1', 92], ['Question 2', 34], ['Question 3', 78]].map(([name, percent]) => (
      <div key={name} className="flex items-center gap-3 text-sm font-bold">
        <span className="w-[5.2rem] flex-none">{name}</span>
        <span className="h-3.5 flex-1 overflow-hidden rounded-full bg-ink/10">
          <i className={`block h-full rounded-full ${Number(percent) < 50 ? 'bg-answer-red' : 'bg-answer-green'}`} style={{ width: `${percent}%` }} />
        </span>
        <span className="w-9 flex-none text-right tabular-nums">{percent}%</span>
      </div>
    ))}
  </div>
);

const Days = () => (
  <div className="flex items-center">
    {[[1, true], [3, true], [7, false]].map(([days, done], i) => (
      <div key={Number(days)} className="flex items-center">
        {i > 0 && <i className="h-[3px] w-5 bg-ink sm:w-8" />}
        <div className={`relative grid h-[5.2rem] w-[4.6rem] place-items-center rounded-2xl border-[2.5px] border-ink sm:w-20 ${done ? 'bg-sun' : 'bg-white'}`}>
          <span className="text-center font-display text-4xl font-extrabold leading-none">{days}<span className="block pt-1 font-sans text-sm font-bold">{days === 1 ? 'day' : 'days'}</span></span>
          {done && <span className="absolute -right-2.5 -top-2.5 grid h-7 w-7 place-items-center rounded-full border-2 border-ink bg-white"><Check size={15} strokeWidth={4} /></span>}
        </div>
      </div>
    ))}
  </div>
);

const WAYS: { name: string; text: string; colour: string; scene: ReactNode }[] = [
  { name: 'Play it live', colour: 'bg-answer-red', scene: <BigScreen />, text: 'Put the PIN on the big screen and players join from their phones. Faster right answers score more. Play alone or in teams.' },
  { name: 'Turn it into a heist', colour: 'bg-answer-blue', scene: <Chests />, text: 'Every right answer opens a chest: points, or a chance to steal from another player. Nobody is safe until the last question.' },
  { name: 'Send it home', colour: 'bg-answer-yellow', scene: <Report />, text: 'Share one link and set a deadline. Students play at their own pace, and you see which questions the class found hard.' },
  { name: 'Let mistakes come back', colour: 'bg-answer-green', scene: <Days />, text: 'Questions a student missed return after 1, 3 and 7 days, until they get them right every time. No account needed.' },
];

export default function WaysToPlay() {
  return (
    <section aria-labelledby="ways" className="py-16 sm:py-20">
      <h2 id="ways" className="text-4xl font-extrabold sm:text-5xl">Write a quiz once. Use it four ways.</h2>
      <ul className="mt-8 grid gap-6 md:grid-cols-2 lg:gap-8">
        {WAYS.map((way, i) => (
          <li key={way.name} className="panel flex flex-col overflow-hidden">
            <div aria-hidden="true" className={`grid h-56 place-items-center border-b-[2.5px] border-ink px-6 ${way.colour}`}>{way.scene}</div>
            <div className="flex flex-1 gap-4 p-5 sm:p-6">
              <span aria-hidden="true" className={`grid h-11 w-11 flex-none place-items-center rounded-xl border-[2.5px] border-ink font-display text-xl font-extrabold ${way.colour}`}>{'ABCD'[i]}</span>
              <div>
                <h3 className="text-2xl font-extrabold leading-tight">{way.name}</h3>
                <p className="mt-2 text-lg leading-snug">{way.text}</p>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
