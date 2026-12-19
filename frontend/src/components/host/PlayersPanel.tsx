// Host, during the game: who is playing, and a way to remove someone. Removing asks once, because it also takes away
// everything that player scored.

import { useState } from 'react';
import { Users, X } from 'lucide-react';
import type { Player } from '../../types';

const PlayersPanel = ({ players, onRemove }: { players: Player[]; onRemove: (playerId: number) => void }) => {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<number | null>(null);
  const sorted = [...players].sort((a, b) => a.nickname.localeCompare(b.nickname));

  return (
    <div className="fixed bottom-4 left-4 z-40 text-ink">
      {open && (
        <section aria-label="Players" className="mb-3 max-h-[60vh] w-72 overflow-y-auto rounded-2xl border-[2.5px] border-ink bg-white p-3 shadow-hard">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-extrabold">Players</h2>
            <button onClick={() => { setOpen(false); setAsking(null); }} aria-label="Close the player list" className="btn btn-quiet !p-1.5"><X size={16} aria-hidden="true" /></button>
          </div>
          {sorted.length === 0 && <p className="hint">Nobody is connected right now.</p>}
          <ul className="space-y-1.5">
            {sorted.map(p => (
              <li key={p.playerId} className="flex items-center justify-between gap-2 rounded-xl bg-brand-50 px-3 py-1.5">
                <span className="truncate font-semibold">{p.nickname}</span>
                {asking === p.playerId ? (
                  <span className="flex flex-none gap-1">
                    <button onClick={() => { onRemove(p.playerId); setAsking(null); }} aria-label={`Yes, remove ${p.nickname}`}
                      className="rounded-lg bg-answer-red px-2.5 py-1 text-sm font-bold text-white">Remove</button>
                    <button onClick={() => setAsking(null)} className="rounded-lg px-2 py-1 text-sm font-semibold hover:bg-white">Keep</button>
                  </span>
                ) : (
                  <button onClick={() => setAsking(p.playerId)} aria-label={`Remove ${p.nickname}`}
                    className="flex-none rounded-lg px-2 py-1 text-sm font-semibold text-ink/60 hover:bg-white hover:text-bad">Remove</button>
                )}
              </li>
            ))}
          </ul>
          <p className="hint mt-2 text-xs">A removed player loses their points and cannot join this game again.</p>
        </section>
      )}
      <button onClick={() => setOpen(value => !value)} aria-expanded={open} className="btn btn-ghost !bg-ink/80 backdrop-blur">
        <Users size={17} aria-hidden="true" />Players ({players.length})
      </button>
    </div>
  );
};

export default PlayersPanel;
