// Host: GameOverView
// Final screen: confetti, the podium, everyone else, team standings, and a way back to the dashboard.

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
    <div className="live on-ink relative flex flex-col items-center justify-center overflow-hidden px-6 py-10">
      <Confetti />
      <h2 className="z-10 text-6xl font-extrabold sm:text-7xl">Game over!</h2>
      <p className="hint z-10 mb-10 mt-2 text-xl">Final standings</p>

      <Podium entries={finalLeaderboard.map((entry, i) => ({ ...entry, rank: i + 1 }))} />

      {finalLeaderboard.length > 3 && (
        <ol start={4} className="z-10 mb-8 w-full max-w-xl space-y-2" aria-label="Other players">
          {finalLeaderboard.slice(3).map((entry, i) => <LeaderboardRow key={entry.playerId} entry={entry} rank={i + 4} delay={i * 60} />)}
        </ol>
      )}

      <div className="mb-8 flex w-full justify-center"><TeamStandings teams={teams} /></div>
      <button onClick={() => navigate('/dashboard')} className="btn btn-sun btn-big z-10 !border-white">Back to dashboard</button>
    </div>
  );
};

export default GameOverView;
