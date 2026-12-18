import { useEffect, useState } from 'react';
import { getSocket } from '../../services/socket';

type Floating = { id: number; emoji: string; nickname: string; left: number };

const VISIBLE_MS = 3000;
const MAX_VISIBLE = 24;

// Emoji reactions from players float up the host screen. Decorative and never stored, so it is hidden from
// assistive technology. The server only sends them to the host room.
const ReactionLayer = () => {
  const [items, setItems] = useState<Floating[]>([]);

  useEffect(() => {
    const socket = getSocket();
    let next = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const onReaction = ({ emoji, nickname }: { emoji: string; nickname: string }) => {
      const id = next++;
      setItems(current => [...current.slice(-(MAX_VISIBLE - 1)), { id, emoji, nickname, left: 8 + Math.random() * 84 }]);
      const timer = setTimeout(() => { timers.delete(timer); setItems(current => current.filter(item => item.id !== id)); }, VISIBLE_MS);
      timers.add(timer);
    };
    socket.on('reaction', onReaction);
    return () => { socket.off('reaction', onReaction); timers.forEach(clearTimeout); };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {items.map(item => (
        <div key={item.id} data-testid="reaction" className="animate-float-up absolute bottom-4 text-center" style={{ left: `${item.left}%` }}>
          <div className="text-5xl">{item.emoji}</div>
          <div className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-ink">{item.nickname}</div>
        </div>
      ))}
    </div>
  );
};

export default ReactionLayer;
