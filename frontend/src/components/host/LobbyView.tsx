// Host: LobbyView
// Shown before the game starts: how to join, the PIN, who is in, and the Start button. The projector view shows the
// same screen without any controls.

import { useNavigate } from 'react-router-dom';
import { Monitor, X } from 'lucide-react';
import type { GameMode, Player } from '../../types';
import { groupByTeam, teamColor, teamName } from '../../services/liveExtras';
import Logo from '../shared/Logo';
import PinTiles from '../shared/PinTiles';

interface LobbyViewProps {
  pin: string;
  players: Player[];
  totalPlayers: number;
  teamCount: number;
  assignments: Record<number, number>;
  mode: GameMode;
  onSetMode: (mode: GameMode) => void;
  readOnly: boolean; // the projector view shows the lobby without any controls
  onStart: () => void;
  onSetTeams: (teamCount: number) => void;
  onMovePlayer: (playerId: number, teamIndex: number) => void;
  onRemovePlayer: (playerId: number) => void;
  onClose: () => void; // the lobby is deleted and the players are told
}

// Removes a player. In the lobby one click is enough: nobody has played yet, and a name can be offensive.
const RemoveButton = ({ name, onRemove, className }: { name: string; onRemove: () => void; className: string }) => (
  <button type="button" onClick={onRemove} aria-label={`Remove ${name}`} title={`Remove ${name}`}
    className={`grid h-7 w-7 flex-none place-items-center rounded-full transition ${className}`}>
    <X size={15} aria-hidden="true" />
  </button>
);

const TEAM_CHOICES = [0, 2, 3, 4].map(value => ({ value, name: value === 0 ? 'Off' : String(value) }));
const MODES: { value: GameMode; name: string }[] = [{ value: 'classic', name: 'Classic' }, { value: 'heist', name: 'Heist' }];

function Choice<T>({ label, choices, value, onChoose }: { label: string; choices: { value: T; name: string }[]; value: T; onChoose: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <span className="font-bold">{label}</span>
      {choices.map(choice => (
        <button key={choice.name} aria-pressed={value === choice.value} onClick={() => onChoose(choice.value)}
          className={`min-w-11 rounded-xl border-2 border-white px-3 py-2 font-extrabold transition ${value === choice.value ? 'bg-white text-ink' : 'hover:bg-white/15'}`}>
          {choice.name}
        </button>
      ))}
    </div>
  );
}

const LobbyView = ({ pin, players, totalPlayers, teamCount, assignments, mode, onSetMode, readOnly, onStart, onSetTeams, onMovePlayer, onRemovePlayer, onClose }: LobbyViewProps) => {
  const navigate = useNavigate();
  const { teams, unassigned } = groupByTeam(players, assignments, teamCount);
  const joinAddress = `${window.location.host}/play`;

  return (
    <div className="live on-ink flex flex-col">
      <header className="mx-auto flex w-full max-w-[1280px] items-center justify-between gap-4 px-6 py-5 sm:px-10">
        <Logo onInk />
        {!readOnly && (
          <a href={`/host/${pin}/screen`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">
            <Monitor size={17} aria-hidden="true" />Open projector view
          </a>
        )}
      </header>

      <div className="mx-auto grid w-full max-w-[1280px] flex-1 gap-10 px-6 pb-8 pt-2 sm:px-10 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-14">
        {/* How to join: the thing the whole room has to read. */}
        <section aria-label="How to join" className="flex flex-col justify-center">
          <p className="font-display text-2xl font-bold text-white/85">Join at <span className="text-sun">{joinAddress}</span></p>
          <p className="hint mt-1 text-lg">and enter the game PIN</p>
          <div className="mt-5"><PinTiles value={pin} className="text-[clamp(3rem,7.4vw,6.6rem)]" /></div>
        </section>

        <section aria-label="Players" className="flex flex-col justify-center">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h1 className="text-4xl font-extrabold sm:text-5xl">
              {totalPlayers === 0 ? 'Waiting for players' : `${totalPlayers} player${totalPlayers !== 1 ? 's' : ''} in`}
            </h1>
            {!readOnly && (
              <div className="flex flex-wrap gap-x-8 gap-y-3">
                <Choice label="Game" choices={MODES} value={mode} onChoose={onSetMode} />
                <Choice label="Teams" choices={TEAM_CHOICES} value={teamCount} onChoose={onSetTeams} />
              </div>
            )}
          </div>

          {mode === 'heist' && <p className="mt-4 text-lg font-bold text-sun">Heist: every right answer opens a chest with points, or a chance to steal from another player.</p>}

          {teamCount === 0 ? (
            <ul className="mt-6 flex flex-wrap gap-3">
              {players.map((p, i) => (
                <li key={p.playerId} className={`animate-pop flex items-center gap-1.5 rounded-full border-[2.5px] border-white bg-white py-2 text-xl font-extrabold text-ink ${readOnly ? 'px-5' : 'pl-5 pr-2'}`} style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}>
                  {p.nickname}
                  {!readOnly && <RemoveButton name={p.nickname} onRemove={() => onRemovePlayer(p.playerId)} className="text-ink/50 hover:bg-answer-red hover:text-white" />}
                </li>
              ))}
              {players.length === 0 && <li className="hint text-lg">Names appear here as people join.</li>}
            </ul>
          ) : (
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {teams.map(team => (
                <section key={team.teamIndex} aria-label={teamName(team.teamIndex)} className={`rounded-2xl border-2 p-3 ${teamColor(team.teamIndex).chip}`}>
                  <h3 className="text-lg font-extrabold">{teamName(team.teamIndex)} <span className="font-medium opacity-80">({team.players.length})</span></h3>
                  <ul className="mt-2 space-y-1.5">
                    {team.players.map(p => (
                      <li key={p.playerId} className="flex items-center justify-between gap-2 rounded-xl bg-white/85 px-2.5 py-1.5 font-semibold text-ink">
                        <span className="truncate">{p.nickname}</span>
                        {!readOnly && (<span className="flex items-center gap-1">
                          <select aria-label={`Move ${p.nickname} to another team`} value={team.teamIndex} onChange={e => onMovePlayer(p.playerId, Number(e.target.value))}
                            className="rounded-lg border-2 border-ink/30 bg-white px-1 text-sm">
                            {teams.map(t => <option key={t.teamIndex} value={t.teamIndex}>{teamName(t.teamIndex)}</option>)}
                          </select>
                          <RemoveButton name={p.nickname} onRemove={() => onRemovePlayer(p.playerId)} className="text-ink/50 hover:bg-answer-red hover:text-white" />
                        </span>)}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {unassigned.length > 0 && <p className="hint col-span-full text-sm">Placing {unassigned.map(p => p.nickname).join(', ')}…</p>}
            </div>
          )}
        </section>
      </div>

      {!readOnly && (
        <footer className="sticky bottom-0 border-t-[2.5px] border-white/20 bg-ink/95 px-6 py-4 backdrop-blur sm:px-10">
          <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4">
            <button onClick={() => { onClose(); navigate('/dashboard'); }} className="btn btn-ghost"><X size={17} aria-hidden="true" />Cancel</button>
            <button onClick={onStart} disabled={totalPlayers === 0} className="btn btn-sun btn-big !border-white">Start game</button>
          </div>
        </footer>
      )}
    </div>
  );
};

export default LobbyView;
