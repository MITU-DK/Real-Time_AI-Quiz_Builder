import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarCheck } from 'lucide-react';
import { errorMessage } from '../../services/api';
import { collectMistakes, savePracticeToken } from '../../services/practice';
import type { PracticeSource } from '../../types';

// Shown when a game or homework is over: puts the player's mistakes on their practice list and opens it.
export default function PractiseMistakes({ source }: { source: PracticeSource }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const collect = async () => {
    setBusy(true);
    setNote('');
    try {
      const { practiceToken, mistakes } = await collectMistakes(source);
      if (practiceToken) savePracticeToken(practiceToken);
      if (mistakes) navigate('/practice');
      else setNote('You got every question right. There is nothing to practise.');
    } catch (error) {
      setNote(errorMessage(error, 'Could not save your mistakes. Try again.'));
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto mt-6 w-full max-w-sm">
      <button type="button" onClick={() => void collect()} disabled={busy} className="btn btn-sun btn-big w-full">
        <CalendarCheck size={20} aria-hidden="true" />{busy ? 'Saving…' : 'Practise my mistakes'}
      </button>
      <p role="status" className="hint mt-3">{note || 'They come back after 1, 3 and 7 days, until you know them.'}</p>
    </div>
  );
}
