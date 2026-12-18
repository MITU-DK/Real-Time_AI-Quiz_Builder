// Host: LobbyView 
// Shown before the game starts. Displays the PIN, player list, and Start button.

import { useNavigate } from 'react-router-dom';
import type { Player } from '../../types';
import { groupByTeam, teamColor, teamName } from '../../services/liveExtras';

interface LobbyViewProps {
  pin: string;
  players: Player[];
  totalPlayers: number;
  teamCount: number;
  assignments: Record<number, number>;
  readOnly: boolean; // the projector view shows the lobby without any controls
  onStart: () => void;
  onSetTeams: (teamCount: number) => void;
  onMovePlayer: (playerId: number, teamIndex: number) => void;
}

const TEAM_CHOICES = [0, 2, 3, 4];

const LobbyView = ({ pin, players, totalPlayers, teamCount, assignments, readOnly, onStart, onSetTeams, onMovePlayer }: LobbyViewProps) => {
  const navigate = useNavigate();
  const { teams, unassigned } = groupByTeam(players, assignments, teamCount);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50 flex flex-col">
      {/* Header */}
      <div className="bg-white/80 backdrop-blur border-b border-slate-100 p-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <h1 className="text-xl font-bold text-blue-700 font-[Outfit]">⚡ QuizArena</h1>
          {!readOnly && (
            <div className="flex items-center gap-4">
              <a href={`/host/${pin}/screen`} target="_blank" rel="noopener noreferrer"
                className="text-sm text-slate-500 hover:text-blue-600 font-medium transition">
                🖥 Open projector view
              </a>
              <button
                onClick={() => navigate('/dashboard')}
                className="text-sm text-slate-500 hover:text-blue-600 font-medium transition cursor-pointer flex items-center gap-1"
              >
                🏠 Home
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center p-8">
        {/* Giant PIN */}
        <div className="bg-white rounded-3xl shadow-2xl shadow-blue-100/50 p-10 text-center mb-8 border border-slate-100 animate-fade-in">
          <p className="text-sm font-medium text-slate-400 mb-2 uppercase tracking-widest">Game PIN</p>
          <p className="text-7xl font-extrabold text-blue-700 font-[Outfit] tracking-[0.2em]">{pin}</p>
          <p className="text-sm text-slate-400 mt-3">Share this PIN with your players</p>
        </div>

        {/* Player count */}
        <div className="text-center mb-6">
          <p className="text-4xl font-bold text-slate-700 font-[Outfit]">{totalPlayers}</p>
          <p className="text-sm text-slate-400">player{totalPlayers !== 1 ? 's' : ''} joined</p>
        </div>

        {/* Teams: the host chooses how many; players are dealt out evenly and can be moved */}
        {!readOnly && (
          <div role="group" aria-label="Teams" className="mb-6 flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-600">Teams:</span>
            {TEAM_CHOICES.map(choice => (
              <button key={choice} aria-pressed={teamCount === choice} onClick={() => onSetTeams(choice)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer border transition ${teamCount === choice ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
                {choice === 0 ? 'Off' : choice}
              </button>
            ))}
          </div>
        )}

        {teamCount === 0 ? (
          <div className="flex flex-wrap gap-2 justify-center max-w-2xl mb-8">
            {players.map((p, i) => (
              <span
                key={p.playerId}
                className="px-4 py-2 bg-white rounded-xl border border-slate-100 shadow-sm text-sm font-medium text-slate-700 animate-slide-up"
                style={{ animationDelay: `${i * 80}ms` }}
              >
                {p.nickname}
              </span>
            ))}
          </div>
        ) : (
          <div className="mb-8 grid w-full max-w-4xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {teams.map(team => (
              <section key={team.teamIndex} aria-label={teamName(team.teamIndex)} className={`rounded-2xl border p-3 ${teamColor(team.teamIndex).chip}`}>
                <h3 className="font-bold">{teamName(team.teamIndex)} <span className="font-normal opacity-80">({team.players.length})</span></h3>
                <ul className="mt-2 space-y-1">
                  {team.players.map(p => (
                    <li key={p.playerId} className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2 py-1 text-sm text-slate-700">
                      <span>{p.nickname}</span>
                      {!readOnly && (
                        <select aria-label={`Move ${p.nickname} to another team`} value={team.teamIndex}
                          onChange={e => onMovePlayer(p.playerId, Number(e.target.value))}
                          className="rounded border border-slate-200 bg-white text-xs">
                          {teams.map(t => <option key={t.teamIndex} value={t.teamIndex}>{teamName(t.teamIndex)}</option>)}
                        </select>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {unassigned.length > 0 && (
              <p className="col-span-full text-center text-sm text-slate-500">
                Placing {unassigned.map(p => p.nickname).join(', ')}…
              </p>
            )}
          </div>
        )}

        {/* Action buttons (hidden on the projector view) */}
        {!readOnly && (
        <div className="flex items-center gap-4">
          <button
            onClick={() => navigate('/dashboard')}
            className="px-8 py-4 bg-white hover:bg-slate-50 text-slate-600 text-lg font-bold rounded-2xl transition-all shadow-md border border-slate-200 hover:border-slate-300 cursor-pointer"
          >
            ✕ Cancel
          </button>
          <button
            onClick={onStart}
            disabled={totalPlayers === 0}
            className="px-10 py-4 bg-blue-600 hover:bg-blue-700 text-white text-lg font-bold rounded-2xl transition-all shadow-xl shadow-blue-200 hover:shadow-blue-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            🚀 Start Game
          </button>
        </div>
        )}
      </div>
    </div>
  );
};

export default LobbyView;
