// Player: ResultView
// Shown after a question ends. The whole screen answers the one question the player has: was I right?

import { Check, X } from 'lucide-react';
import PinTiles from '../shared/PinTiles';

interface ResultViewProps {
  wasCorrect: boolean;
  correctOptionText: string | null;
  myScore: number;
  streakText: string | null;
  explanation: string | null;
}

const ResultView = ({ wasCorrect, correctOptionText, myScore, streakText, explanation }: ResultViewProps) => (
  <div className={`flex min-h-screen flex-col items-center justify-center gap-5 p-6 pb-24 text-center text-white ${wasCorrect ? 'bg-answer-green' : 'bg-answer-red'}`}>
    <span className="grid h-24 w-24 place-items-center rounded-full border-[3px] border-white bg-ink animate-pop">
      {wasCorrect ? <Check size={56} strokeWidth={4} aria-hidden="true" /> : <X size={56} strokeWidth={4} aria-hidden="true" />}
    </span>

    <h2 className="text-5xl font-extrabold">{wasCorrect ? 'Correct!' : 'Wrong!'}</h2>

    {!wasCorrect && correctOptionText && (
      <p className="max-w-xs text-xl font-semibold leading-snug">The correct answer was <span className="mt-1 block rounded-2xl bg-white px-4 py-2 font-extrabold text-ink">{correctOptionText}</span></p>
    )}

    {explanation && (
      <p data-testid="explanation" className="mx-auto max-w-sm rounded-2xl border-[2.5px] border-white bg-ink px-4 py-3 text-left text-base leading-snug">
        <span className="font-extrabold">Why: </span>{explanation}
      </p>
    )}

    {streakText && <p role="status" className="rounded-full bg-sun px-4 py-1.5 text-lg font-extrabold text-ink">{streakText}</p>}

    <div className="mt-2">
      <p className="mb-1 text-sm font-bold opacity-90">Total score</p>
      <PinTiles value={String(myScore)} className="text-5xl" />
    </div>
  </div>
);

export default ResultView;
