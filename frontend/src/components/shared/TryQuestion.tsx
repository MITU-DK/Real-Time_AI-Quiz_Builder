import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { OPTION_STYLES } from '../../constants/optionStyles';
import PinTiles from './PinTiles';

const QUESTION = 'One of these planets takes longer to spin once than to go around the Sun. Which one?';
const OPTIONS = ['Jupiter', 'Venus', 'Mars', 'Earth'];
const RIGHT = 1;
const WHY = 'Venus needs about 243 Earth days to spin once, but only about 225 to go around the Sun.';

// A question to play on the landing page, with the same tiles and the same reveal as a real game.
export default function TryQuestion() {
  const [picked, setPicked] = useState<number | null>(null);
  const done = picked !== null;
  return (
    <section aria-label="Try a question" className="w-full">
      <div className="rounded-3xl border-[2.5px] border-white bg-white p-5 text-ink sm:p-6">
        <h2 className="text-2xl font-bold leading-snug">{QUESTION}</h2>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {OPTIONS.map((option, i) => (
          <button key={option} type="button" disabled={done} onClick={() => setPicked(i)}
            className={`answer ${OPTION_STYLES[i].cls} !p-3 sm:!p-4 ${done && i !== RIGHT ? 'opacity-40' : ''} ${done && i === RIGHT ? 'ring-4 ring-sun' : ''}`}>
            <span className="answer-key">{OPTION_STYLES[i].label}</span><span>{option}</span>
          </button>
        ))}
      </div>
      <div role="status" className="mt-5 min-h-[5.5rem]">
        {done ? (
          <div className="flex items-start gap-4">
            <PinTiles value={picked === RIGHT ? '1000' : '0'} className="flex-none text-3xl" />
            <p className="min-w-0 font-semibold"><span className="font-extrabold">{picked === RIGHT ? 'Right.' : 'Not this time.'}</span> {WHY}</p>
          </div>
        ) : <p className="hint text-lg">Go on, tap one. This is what your players see.</p>}
      </div>
      {done && <button type="button" onClick={() => setPicked(null)} className="btn btn-ghost mt-1"><RotateCcw size={16} aria-hidden="true" />Play it again</button>}
    </section>
  );
}
