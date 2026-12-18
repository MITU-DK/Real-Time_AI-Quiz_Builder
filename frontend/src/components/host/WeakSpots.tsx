import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { summarise } from '../../services/api';
import { summaryNotice } from '../../services/summary';
import type { WeakSpotsSummary } from '../../types';

// "Summarise for me" on a finished game's report: three AI-written bullets on what the class struggled with. The AI
// sees only the question text and plain counts, never a name; the server keeps the summary so it is not paid for twice.
const WeakSpots = ({ pin, initial }: { pin: string; initial: WeakSpotsSummary | null }) => {
  const [summary, setSummary] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const write = async (regenerate: boolean) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { bullets, generatedAt } = await summarise(pin, regenerate);
      setSummary({ bullets, generatedAt });
    } catch (err) {
      setError(summaryNotice(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Class summary" className="panel p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold">Where the class struggled</h2>
        <button onClick={() => void write(summary !== null)} disabled={busy} className="btn btn-sun">
          <Sparkles size={17} aria-hidden="true" />{busy ? 'Writing…' : summary ? 'Regenerate' : 'Summarise for me'}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 font-semibold text-bad">{error}</p>}
      {summary && (
        <ul data-testid="weak-spots" className="mt-4 list-disc space-y-2 pl-5 text-lg">
          {summary.bullets.map((bullet, i) => <li key={i}>{bullet}</li>)}
        </ul>
      )}
      <p className="hint mt-4 text-sm">Written by AI from each question's text and answer counts only. No names are sent. Check it against the numbers below.</p>
    </section>
  );
};

export default WeakSpots;
