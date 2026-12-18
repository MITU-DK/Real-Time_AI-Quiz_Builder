// Whole seconds left until a server deadline, or null when there is no countdown to show.
// The shared clock offset is applied, so phones with different clock settings agree with the server.
// The interval is owned by the effect: it is cleared when the deadline changes, the deadline
// passes, or the component unmounts.
import { useEffect, useState } from 'react';
import { useGameStore } from '../store/useGameStore';

export const useCountdown = (deadline: number | null): number | null => {
  const clockOffset = useGameStore((s) => s.clockOffset);
  const [tick, setTick] = useState<{ deadline: number | null; now: number }>({ deadline: null, now: 0 });

  useEffect(() => {
    if (deadline === null) return;
    const sample = () => {
      setTick({ deadline, now: Date.now() });
      if (Date.now() + useGameStore.getState().clockOffset >= deadline) clearInterval(interval);
    };
    const interval = setInterval(sample, 200);
    const first = setTimeout(sample, 0);
    return () => { clearTimeout(first); clearInterval(interval); };
  }, [deadline]);

  if (deadline === null || tick.deadline !== deadline) return null;
  const seconds = Math.ceil((deadline - (tick.now + clockOffset)) / 1000);
  return seconds > 0 ? seconds : null;
};
