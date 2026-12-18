// Podium for ranks 1–3, shared by the live host screen and historical results.
// Position comes from the explicit rank, never from array order, so a missing rank leaves a gap
// instead of promoting someone, and gold is always the tallest column.
export type PodiumEntry = { playerId: number; nickname: string; score: number; rank: number };

const HEIGHTS: Record<number, string> = { 1: 'h-44', 2: 'h-36', 3: 'h-28' };
const COLORS: Record<number, string> = { 1: 'bg-sun', 2: 'bg-brand-200', 3: 'bg-[#ffb27a]' };
const LEFT_TO_RIGHT = [2, 1, 3];

// On a dark (live) background by default. `onLight` is for the results page.
const Podium = ({ entries, onLight = false }: { entries: PodiumEntry[]; onLight?: boolean }) => {
  const byRank = new Map(entries.filter(entry => entry.rank >= 1 && entry.rank <= 3).map(entry => [entry.rank, entry]));
  if (!byRank.size) return null;

  return (
    <ol className="z-10 mb-10 flex items-end gap-3 sm:gap-5" aria-label="Podium">
      {LEFT_TO_RIGHT.map((rank, column) => {
        const entry = byRank.get(rank);
        if (!entry) return <li key={rank} aria-hidden="true" className="w-24" />;
        return (
          <li key={rank} className="animate-pop flex w-24 flex-col items-center sm:w-32" style={{ animationDelay: `${column * 200}ms` }}>
            <p className="max-w-full truncate font-display text-xl font-extrabold">
              <span className="sr-only">Rank {rank}: </span>{entry.nickname}
            </p>
            <p className={`mb-2 font-semibold ${onLight ? 'text-ink/70' : 'text-white/75'}`}>{entry.score} pts</p>
            <div className={`grid w-full place-items-center rounded-t-2xl border-[2.5px] border-b-0 ${onLight ? 'border-ink' : 'border-white'} ${HEIGHTS[rank]} ${COLORS[rank]}`} aria-hidden="true">
              <span className="font-display text-6xl font-extrabold text-ink">{rank}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
};

export default Podium;
