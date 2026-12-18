// Host: HeistView
// The room watches the heist: how many chests are finished, and each find or theft as it happens, newest first.

import { HandCoins, Gem } from 'lucide-react';
import { moveLine } from '../../services/heist';
import type { HeistState } from '../../types';
import Chest from '../shared/Chest';

const HeistView = ({ heist, timeRemaining }: { heist: HeistState; timeRemaining: number }) => (
  <div className="live on-ink flex flex-col">
    <div className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col gap-8 px-6 py-8 sm:px-10">
      <div className="flex items-center justify-between gap-6">
        <h2 className="text-5xl font-extrabold sm:text-7xl">Heist</h2>
        <span role="timer" aria-label="Time left" className="tile-digit text-6xl sm:text-7xl">{Math.ceil(timeRemaining)}</span>
      </div>
      <div className="grid flex-1 items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="text-center">
          <Chest className="mx-auto w-full max-w-[20rem]" />
          <p className="mt-6 flex items-center justify-center gap-3 text-2xl font-bold">
            <span className="tile-digit text-4xl">{heist.finished}</span> of <span className="tile-digit text-4xl">{heist.chests}</span> {heist.chests === 1 ? 'chest' : 'chests'} emptied
          </p>
        </div>
        <ol aria-label="What is happening" aria-live="polite" className="space-y-3">
          {heist.feed.length === 0 && <li className="text-3xl font-bold text-white/75">Who will rob whom?</li>}
          {heist.feed.slice(0, 6).map(move => (
            <li key={move.id} className={`animate-pop flex items-center gap-4 rounded-2xl border-[2.5px] border-white px-5 py-4 text-2xl font-bold sm:text-3xl ${move.victim === null ? '' : 'bg-answer-red'}`}>
              {move.victim === null ? <Gem size={30} aria-hidden="true" className="flex-none text-sun" /> : <HandCoins size={30} aria-hidden="true" className="flex-none" />}
              <span className="min-w-0 break-words">{moveLine(move)}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  </div>
);

export default HeistView;
