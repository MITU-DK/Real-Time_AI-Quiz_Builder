// Host: LeaderboardView
// Shown between questions: the top five and, when teams are on, the team standings.

import LeaderboardRow from '../shared/LeaderboardRow';
import TeamStandings from '../shared/TeamStandings';
import type { LeaderboardEntry, TeamStanding } from '../../types';

interface LeaderboardViewProps {
  leaderboard: LeaderboardEntry[];
  teams: TeamStanding[];
}

const LeaderboardView = ({ leaderboard, teams }: LeaderboardViewProps) => (
  <div className="live on-ink flex flex-col items-center justify-center px-6 py-10">
    <h2 className="mb-8 text-5xl font-extrabold sm:text-6xl">Leaderboard</h2>
    <div className="flex w-full max-w-5xl flex-col items-center gap-10 lg:flex-row lg:items-start lg:justify-center">
      <ol className="w-full max-w-2xl space-y-3" aria-label="Top five">
        {leaderboard.slice(0, 5).map((entry, i) => <LeaderboardRow key={entry.playerId} entry={entry} rank={i + 1} delay={i * 110} large />)}
      </ol>
      <TeamStandings teams={teams} />
    </div>
  </div>
);

export default LeaderboardView;
