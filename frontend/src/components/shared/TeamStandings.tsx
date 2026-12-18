import { teamColor } from '../../services/liveExtras';
import type { TeamStanding } from '../../types';

interface TeamStandingsProps {
  teams: TeamStanding[];
  myTeamIndex?: number | null; // highlights the viewer's own team
}

// Team standings, best first. A team's score is the average of its members' scores, which the heading says so nobody
// wonders why a bigger team does not simply win. The team name is always text; colour is only decoration.
const TeamStandings = ({ teams, myTeamIndex = null }: TeamStandingsProps) => {
  if (teams.length === 0) return null;
  const top = Math.max(1, ...teams.map(team => team.average));
  return (
    <section aria-label="Team standings" className="w-full max-w-lg z-10">
      <h3 className="text-lg font-bold text-slate-800 font-[Outfit]">Team standings</h3>
      <p className="mb-3 text-xs text-slate-500">Each team's score is the average of its members' scores.</p>
      <ol className="space-y-2">
        {teams.map((team, position) => (
          <li key={team.teamIndex}
            className={`rounded-xl border p-3 ${teamColor(team.teamIndex).chip} ${myTeamIndex === team.teamIndex ? `ring-2 ${teamColor(team.teamIndex).ring}` : ''}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{position + 1}. {team.name}{myTeamIndex === team.teamIndex ? ' (your team)' : ''}</span>
              <span className="font-bold font-[Outfit]">{team.average} avg</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/70" aria-hidden="true">
              <div className={`h-full ${teamColor(team.teamIndex).bar}`} style={{ width: `${Math.max(4, (team.average / top) * 100)}%` }} />
            </div>
            <p className="mt-1 text-xs opacity-80">{team.members} player{team.members !== 1 ? 's' : ''}</p>
          </li>
        ))}
      </ol>
    </section>
  );
};

export default TeamStandings;
