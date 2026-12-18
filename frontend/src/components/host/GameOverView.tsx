// ─── Host: GameOverView ───────────────────────────────────────────────────────
// Final screen — animated confetti, top-3 podium, full leaderboard, and
// a button to go back to the dashboard to host another game.

import { useNavigate } from 'react-router-dom';
import LeaderboardRow from '../shared/LeaderboardRow';
import Confetti from '../shared/Confetti';
import Podium from '../shared/Podium';
import TeamStandings from '../shared/TeamStandings';
import type { LeaderboardEntry, TeamStanding } from '../../types';

interface GameOverViewProps {
  finalLeaderboard: LeaderboardEntry[];
  teams: TeamStanding[];
}

const GameOverView = ({ finalLeaderboard, teams }: GameOverViewProps) => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 to-orange-50 flex flex-col items-center justify-center p-8 relative overflow-hidden">
      <Confetti />

      <h2 className="text-4xl font-bold text-slate-800 font-[Outfit] mb-2 animate-fade-in z-10">
        🎉 Game Over!
      </h2>
      <p className="text-slate-500 mb-10 animate-fade-in z-10">Final standings</p>

      <Podium entries={finalLeaderboard.map((entry, i) => ({ ...entry, rank: i + 1 }))} />

      {/* Rest of leaderboard */}
      {finalLeaderboard.length > 3 && (
        <div className="w-full max-w-lg space-y-2 z-10 mb-8">
          {finalLeaderboard.slice(3).map((entry, i) => (
            <LeaderboardRow key={entry.playerId} entry={entry} rank={i + 4} delay={i * 80} />
          ))}
        </div>
      )}

      <div className="mb-8"><TeamStandings teams={teams} /></div>

      {/* Back to dashboard */}
      <div className="mt-4 z-10">
        <button
          onClick={() => navigate('/dashboard')}
          className="px-8 py-3 bg-white text-blue-600 font-bold rounded-xl shadow-lg hover:shadow-xl transition-all cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>
    </div>
  );
};

export default GameOverView;
