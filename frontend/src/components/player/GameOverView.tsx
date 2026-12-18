// Player: GameOverView
// Final screen for the player: final rank, score, and the team standings.

import { useNavigate } from 'react-router-dom';
import TeamStandings from '../shared/TeamStandings';
import PractiseMistakes from './PractiseMistakes';
import Confetti from '../shared/Confetti';
import type { LeaderboardEntry, PracticeSource, TeamStanding } from '../../types';

interface GameOverViewProps {
  finalLeaderboard: LeaderboardEntry[];
  myPlayerId: number | null;
  myNickname: string;
  myScore: number;
  teams: TeamStanding[];
  myTeamIndex: number | null;
  practiceSource: PracticeSource | null;
}

const GameOverView = ({ finalLeaderboard, myPlayerId, myNickname, myScore, teams, myTeamIndex, practiceSource }: GameOverViewProps) => {
  const navigate = useNavigate();
  const myRank = finalLeaderboard.findIndex((e) => e.playerId === myPlayerId) + 1;

  return (
    <div className="live on-ink relative flex flex-col items-center justify-center overflow-hidden px-5 py-10 text-center">
      <Confetti />
      <h2 className="z-10 text-5xl font-extrabold">Game over!</h2>
      <p className="hint z-10 mt-1 text-lg">{myNickname}</p>

      <div className="z-10 my-6 w-full max-w-xs rounded-3xl border-[2.5px] border-white p-5">
        <p className="hint text-sm font-bold">Your position</p>
        <p className="font-display text-7xl font-extrabold leading-tight">{myRank ? '#' + myRank : 'Unranked'}</p>
        <p className="mt-1 font-display text-3xl font-extrabold">{myScore} pts</p>
      </div>

      <div className="z-10 w-full max-w-sm"><TeamStandings teams={teams} myTeamIndex={myTeamIndex} /></div>
      {practiceSource && <div className="z-10 w-full"><PractiseMistakes source={practiceSource} /></div>}
      <button onClick={() => navigate('/play')} className="btn btn-ghost z-10 mt-6">Back to home</button>
    </div>
  );
};

export default GameOverView;
