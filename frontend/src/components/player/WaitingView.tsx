// Player: WaitingView
// Shown in the lobby while the host has not started the game yet.

import type { GameMode } from '../../types';
import { teamColor, teamName } from '../../services/liveExtras';

interface WaitingViewProps {
  nickname: string;
  teamIndex: number | null;
  mode: GameMode;
}

const WaitingView = ({ nickname, teamIndex, mode }: WaitingViewProps) => (
  <div className="live on-ink flex flex-col items-center justify-center gap-5 p-6 text-center">
    <h2 className="text-6xl font-extrabold">You're in!</h2>
    <p className="rounded-full border-[2.5px] border-white bg-white px-6 py-2 font-display text-3xl font-extrabold text-ink">{nickname}</p>
    {teamIndex !== null && (
      <p role="status" className={`rounded-full border-2 px-4 py-1.5 text-lg font-extrabold ${teamColor(teamIndex).chip}`}>You're on {teamName(teamIndex)}</p>
    )}
    {mode === 'heist' && <p className="max-w-xs text-lg font-bold text-sun">This is a heist: a right answer opens a chest, and some chests let you steal.</p>}
    <p className="hint text-lg">Waiting for the host to start the game<span className="animate-pulse-slow">…</span></p>
  </div>
);

export default WaitingView;
