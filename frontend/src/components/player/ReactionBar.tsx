import { useEffect, useRef, useState } from 'react';
import { REACTIONS } from '../../services/liveExtras';
import { useGameStore } from '../../store/useGameStore';

const COOLDOWN_MS = 1000; // the server allows one reaction per second per player

// Five emoji buttons that float up on the host screen. Hidden while the player is choosing an answer.
const ReactionBar = () => {
  const sendReaction = useGameStore(s => s.sendReaction);
  const [cooling, setCooling] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const send = (emoji: string) => {
    if (cooling) return;
    sendReaction(emoji);
    setCooling(true);
    timer.current = setTimeout(() => setCooling(false), COOLDOWN_MS);
  };

  return (
    <div role="group" aria-label="Send a reaction to the host screen"
      className="fixed inset-x-0 bottom-0 z-40 flex justify-center gap-2 border-t-[2.5px] border-white/25 bg-ink/95 p-2 backdrop-blur">
      {REACTIONS.map(emoji => (
        <button key={emoji} onClick={() => send(emoji)} disabled={cooling} aria-label={`Send ${emoji} reaction`}
          className="h-12 w-12 cursor-pointer rounded-xl bg-white/15 text-2xl transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-40">
          {emoji}
        </button>
      ))}
    </div>
  );
};

export default ReactionBar;
