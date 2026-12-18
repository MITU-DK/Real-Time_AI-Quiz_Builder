// Player: LeaderboardView
// Shown between questions: the player's rank, then the top five.

import LeaderboardRow from '../shared/LeaderboardRow';
import TeamStandings from '../shared/TeamStandings';
import type { LeaderboardEntry, TeamStanding } from '../../types';

interface LeaderboardViewProps {
  leaderboard: LeaderboardEntry[];
  myPlayerId: number | null;
  teams: TeamStanding[];
  myTeamIndex: number | null;
  haul: string[]; // what the heist just did to this player
}

const LeaderboardView = ({ leaderboard, myPlayerId, teams, myTeamIndex, haul }: LeaderboardViewProps) => {
  const myRank = leaderboard.findIndex((e) => e.playerId === myPlayerId) + 1;
  return (
    <div className="live on-ink flex flex-col items-center px-5 py-10 pb-24">
      <div className="w-full max-w-sm">
        <h2 className="text-center text-4xl font-extrabold">Leaderboard</h2>
        {myRank > 0 && (
          <p className="mt-5 rounded-2xl bg-sun px-4 py-3 text-center font-bold text-ink">
            You are <span className="font-display text-3xl font-extrabold">#{myRank}</span> of {leaderboard.length} player{leaderboard.length !== 1 ? 's' : ''}
          </p>
        )}
        {haul.length > 0 && (
          <ul aria-label="Your heist" className="mt-3 space-y-1 rounded-2xl border-[2.5px] border-white px-4 py-3 text-center font-bold">
            {haul.slice(0, 4).map((line, i) => <li key={i}>{line}</li>)}
            {haul.length > 4 && <li>and {haul.length - 4} more</li>}
          </ul>
        )}
        <ol className="mt-5 space-y-2" aria-label="Top five">
          {leaderboard.slice(0, 5).map((entry, i) => <LeaderboardRow key={entry.playerId} entry={entry} rank={i + 1} delay={i * 70} highlighted={entry.playerId === myPlayerId} />)}
        </ol>
        <div className="mt-6"><TeamStandings teams={teams} myTeamIndex={myTeamIndex} /></div>
      </div>
    </div>
  );
};

export default LeaderboardView;
