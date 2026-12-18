// Podium for ranks 1–3, shared by the live host screen and historical results.
// Position comes from the explicit rank, never from array order, so a missing rank leaves a gap
// instead of promoting someone, and gold is always the tallest column.
export type PodiumEntry = { playerId: number; nickname: string; score: number; rank: number };

const MEDALS: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' };
const HEIGHTS: Record<number, string> = { 1: 'h-44', 2: 'h-36', 3: 'h-28' };
const COLORS: Record<number, string> = { 1: 'bg-blue-600', 2: 'bg-blue-500', 3: 'bg-blue-400' };
const LEFT_TO_RIGHT = [2, 1, 3];

const Podium = ({ entries }: { entries: PodiumEntry[] }) => {
  const byRank = new Map(entries.filter(entry => entry.rank >= 1 && entry.rank <= 3).map(entry => [entry.rank, entry]));
  if (!byRank.size) return null;

  return (
    <ol className="flex items-end gap-4 mb-10 z-10" aria-label="Podium">
      {LEFT_TO_RIGHT.map((rank, column) => {
        const entry = byRank.get(rank);
        if (!entry) return <li key={rank} aria-hidden="true" className="w-24" />;
        return (
          <li
            key={rank}
            className="flex flex-col items-center animate-slide-up"
            style={{ animationDelay: `${column * 200}ms` }}
          >
            <span className="text-4xl mb-2" aria-hidden="true">{MEDALS[rank]}</span>
            <p className="font-bold text-slate-800 font-[Outfit] text-lg">
              <span className="sr-only">Rank {rank}: </span>{entry.nickname}
            </p>
            <p className="text-sm text-slate-500 mb-2">{entry.score} pts</p>
            <div className={`w-24 ${HEIGHTS[rank]} ${COLORS[rank]} rounded-t-xl shadow-lg`} aria-hidden="true" />
          </li>
        );
      })}
    </ol>
  );
};

export default Podium;
