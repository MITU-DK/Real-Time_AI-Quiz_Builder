import { teamColor } from '../../services/liveExtras';
import type { TeamStanding } from '../../types';

interface TeamStandingsProps {
  teams: TeamStanding[];
  myTeamIndex?: number | null; // highlights the viewer's own team
}

// Team standings, best first, on a live (dark) screen. A team's score is the average of its members' scores, and the
// heading says so, so nobody wonders why a bigger team does not simply win. The team name is text; colour only decorates.
const TeamStandings = ({ teams, myTeamIndex = null }: TeamStandingsProps) => {
  if (teams.length === 0) return null;
  const top = Math.max(1, ...teams.map(team => team.average));
  return (
    <section aria-label="Team standings" className="z-10 w-full max-w-lg text-left">
      <h3 className="text-2xl font-extrabold">Team standings</h3>
      <p className="hint mb-3 text-sm">Each team's score is the average of its members' scores.</p>
      <ol className="space-y-2">
        {teams.map((team, position) => (
          <li key={team.teamIndex}
            className={`rounded-2xl border-2 p-3 ${teamColor(team.teamIndex).chip} ${myTeamIndex === team.teamIndex ? `ring-4 ${teamColor(team.teamIndex).ring}` : ''}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-bold">{position + 1}. {team.name}{myTeamIndex === team.teamIndex ? ' (your team)' : ''}</span>
              <span className="font-display text-lg font-extrabold">{team.average} avg</span>
            </div>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/70" aria-hidden="true">
              <div className={`h-full ${teamColor(team.teamIndex).bar}`} style={{ width: `${Math.max(4, (team.average / top) * 100)}%` }} />
            </div>
            <p className="mt-1 text-xs font-medium opacity-80">{team.members} player{team.members !== 1 ? 's' : ''}</p>
          </li>
        ))}
      </ol>
    </section>
  );
};

export default TeamStandings;
