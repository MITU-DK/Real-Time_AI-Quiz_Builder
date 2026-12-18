// Synchronized timer hook.
// Computes remaining time against the server's absolute deadline (adjusted by the clock offset)
// and returns seconds remaining as a float. It updates ten times a second: that is enough for the
// whole-second number and, with TimerBar's 100 ms transition, a smooth bar, while re-rendering the
// game page a sixth as often as a per-frame loop. The rate is a judgement, not a measurement.

import { useState, useEffect } from 'react';
import { useGameStore } from '../store/useGameStore';

const UPDATE_MS = 100;

export const useSyncTimer = (): number => {
  const tDeadline = useGameStore((s) => s.tDeadline);
  const clockOffset = useGameStore((s) => s.clockOffset);
  const phase = useGameStore((s) => s.phase);

  const active = (phase === 'question' || phase === 'heist') && tDeadline !== 0;
  const [frame, setFrame] = useState({ deadline: 0, remaining: 0 });

  useEffect(() => {
    if (!active) return;
    const tick = () => {
      const remaining = Math.max(0, (tDeadline - (Date.now() + clockOffset)) / 1000);
      setFrame({ deadline: tDeadline, remaining });
      if (remaining === 0) clearInterval(interval);
    };
    const interval = setInterval(tick, UPDATE_MS);
    const first = setTimeout(tick, 0);
    return () => { clearTimeout(first); clearInterval(interval); };
  }, [active, tDeadline, clockOffset]);

  // A frame measured for another question's deadline is never shown.
  return active && frame.deadline === tDeadline ? frame.remaining : 0;
};
