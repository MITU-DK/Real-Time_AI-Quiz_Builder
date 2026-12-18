import type { LeaderboardEntry } from '../../types';

interface LeaderboardRowProps {
  entry: LeaderboardEntry;
  rank: number;
  delay?: number;
  highlighted?: boolean; // marks the current player's own row
  large?: boolean; // projector sizing
}

const RANK_BADGE: Record<number, string> = { 1: 'bg-sun', 2: 'bg-brand-200', 3: 'bg-[#ffb27a]' };

// One line of a leaderboard on a live (dark) screen: rank, name, score.
const LeaderboardRow = ({ entry, rank, delay = 0, highlighted = false, large = false }: LeaderboardRowProps) => (
  <li
    aria-label={highlighted ? `${entry.nickname}, you` : undefined}
    className={`animate-pop flex items-center gap-4 rounded-2xl border-[2.5px] border-white bg-ink px-4 ${large ? 'py-4' : 'py-3'} ${highlighted ? 'bg-brand-500' : ''}`}
    style={{ animationDelay: `${delay}ms` }}
  >
    <span className={`grid h-10 w-10 flex-none place-items-center rounded-full font-display text-lg font-extrabold text-ink ${RANK_BADGE[rank] ?? 'bg-white'}`}>{rank}</span>
    <span className={`min-w-0 flex-1 truncate font-bold ${large ? 'text-3xl' : 'text-xl'}`}>{entry.nickname}</span>
    <span className={`animate-score font-display font-extrabold tabular-nums ${large ? 'text-4xl' : 'text-2xl'}`}>{entry.score}</span>
  </li>
);

export default LeaderboardRow;
