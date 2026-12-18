// Player: HeistView
// Between a question and its leaderboard in a heist. Someone who was right picks one of three chests, and may then choose whom
// to rob. Everyone else watches the clock and hopes.

import { HandCoins, ShieldAlert } from 'lucide-react';
import type { HeistState } from '../../types';
import Chest from '../shared/Chest';

type Props = { heist: HeistState; pending: boolean; timeRemaining: number; onOpen: (box: number) => void; onSteal: (playerId: number) => void };

const Screen = ({ timeRemaining, children }: { timeRemaining: number; children: React.ReactNode }) => (
  <div className="live on-ink flex min-h-[100dvh] flex-col px-5 pb-24 pt-5">
    <div className="flex items-center justify-between">
      <p className="font-display text-xl font-bold text-sun">Heist</p>
      <span role="timer" aria-label="Time left" className="tile-digit text-4xl">{Math.ceil(timeRemaining)}</span>
    </div>
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 text-center">{children}</div>
  </div>
);

const HeistView = ({ heist, pending, timeRemaining, onOpen, onSteal }: Props) => {
  const chest = heist.mine;
  const over = timeRemaining <= 0;

  if (!chest) {
    return (
      <Screen timeRemaining={timeRemaining}>
        <ShieldAlert size={88} strokeWidth={1.75} aria-hidden="true" className="mx-auto text-sun" />
        <h2 className="text-4xl font-extrabold">No chest this time</h2>
        <p className="text-lg">Only right answers open a chest. Someone may be coming for your points.</p>
      </Screen>
    );
  }

  if (!chest.boxes) {
    return (
      <Screen timeRemaining={timeRemaining}>
        <h2 className="text-4xl font-extrabold">Pick a chest</h2>
        <p className="text-lg">Two hold points. One lets you steal.</p>
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map(box => (
            <button key={box} type="button" aria-label={`Open chest ${box + 1}`} disabled={pending || over} onClick={() => onOpen(box)}
              className="animate-pop rounded-3xl border-[3px] border-white bg-brand-500 px-2 py-6 transition hover:bg-brand-600 active:translate-y-1 disabled:opacity-50" style={{ animationDelay: `${box * 90}ms` }}>
              <Chest className="w-full" />
            </button>
          ))}
        </div>
      </Screen>
    );
  }

  const boxes = (
    <ul aria-label="What was in the chests" className="grid grid-cols-3 gap-3">
      {chest.boxes.map((box, i) => (
        <li key={i} className={`rounded-3xl border-[3px] px-2 py-4 ${i === chest.picked ? 'border-white bg-brand-500' : 'border-white/25 opacity-60'}`}>
          <Chest open dim={i !== chest.picked} className="w-full" />
          <span className="mt-2 block font-display text-lg font-extrabold">{box.kind === 'steal' ? `Steal ${box.amount}` : box.amount}</span>
        </li>
      ))}
    </ul>
  );

  if (!chest.done) {
    const amount = chest.boxes[chest.picked ?? 0].amount;
    return (
      <Screen timeRemaining={timeRemaining}>
        <div>
          <h2 className="text-4xl font-extrabold">Steal up to {amount}</h2>
          <p className="mt-2 text-lg">Whom do you rob?</p>
        </div>
        {heist.note && <p role="alert" className="rounded-2xl bg-sun px-4 py-2 font-bold text-ink">{heist.note}</p>}
        <ul className="max-h-[55dvh] space-y-3 overflow-y-auto p-1 text-left">
          {heist.targets.map(target => (
            <li key={target.playerId}>
              <button type="button" disabled={pending || over} onClick={() => onSteal(target.playerId)} aria-label={`Rob ${target.nickname}, who has ${target.score} points`}
                className="flex w-full items-center gap-3 rounded-2xl border-[3px] border-white bg-white px-4 py-3.5 text-xl font-bold text-ink transition hover:bg-sun active:translate-y-0.5 disabled:opacity-50">
                <HandCoins size={24} aria-hidden="true" className="flex-none" />
                <span className="min-w-0 flex-1 truncate text-left">{target.nickname}</span>
                <span className="font-display font-extrabold tabular-nums">{target.score}</span>
              </button>
            </li>
          ))}
        </ul>
      </Screen>
    );
  }

  return (
    <Screen timeRemaining={timeRemaining}>
      <div role="status"><h2 className="text-4xl font-extrabold">{chest.victim ? `You stole ${chest.stolen} from ${chest.victim}` : `You found ${chest.gained} points`}</h2></div>
      {boxes}
      <p className="hint text-lg">Waiting for the others…</p>
    </Screen>
  );
};

export default HeistView;
