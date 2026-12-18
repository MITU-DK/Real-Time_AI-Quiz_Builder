import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Globe, Lock } from 'lucide-react';
import { errorMessage, setPublished } from '../../services/api';
import { useAuthStore } from '../../store/useAuthStore';
import type { Quiz } from '../../types';

// Whether a quiz is in the public library. Publishing says first what others will see.
export default function PublishPanel({ quiz, onChange }: { quiz: Quiz; onChange: (publishedAt: string | null) => void }) {
  const name = useAuthStore(state => state.user?.display_name);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isPublic = quiz.published_at !== null;

  const change = async (published: boolean) => {
    setBusy(true);
    setError('');
    try {
      onChange((await setPublished(quiz.id, published)).published_at);
      setAsking(false);
    } catch (failure) {
      setError(errorMessage(failure, 'Could not change this. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Public library" className="panel-flat mb-8 p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        {isPublic ? <Globe className="flex-none" aria-hidden="true" /> : <Lock className="flex-none" aria-hidden="true" />}
        <div role="status" className="flex-1">
          <p className="text-lg font-bold">{isPublic ? 'In the public library' : 'Only you can see this quiz'}</p>
          <p className="hint">{isPublic ? 'Edits you save show there right away.' : 'Publish it so other teachers can find and copy it.'}</p>
        </div>
        {isPublic ? (
          <div className="flex flex-wrap gap-2">
            <Link to={`/library/${quiz.id}`} className="btn btn-quiet">See it in the library</Link>
            <button onClick={() => void change(false)} disabled={busy} className="btn btn-quiet">{busy ? 'Making private…' : 'Make private'}</button>
          </div>
        ) : !asking && <button onClick={() => setAsking(true)} className="btn">Publish</button>}
      </div>
      {asking && !isPublic && (
        <div className="mt-4 rounded-2xl bg-brand-50 p-4">
          <p className="font-bold">Publish this quiz?</p>
          <p className="mt-1 max-w-[68ch]">Anyone can then read the questions and see your name{name ? `, ${name}` : ''}. Teachers who copy it also get the answers. If you make it private later, copies they already have stay with them.</p>
          <div className="mt-3 flex gap-2">
            <button onClick={() => setAsking(false)} disabled={busy} className="btn btn-quiet">Keep it private</button>
            <button onClick={() => void change(true)} disabled={busy} className="btn btn-primary">{busy ? 'Publishing…' : 'Publish quiz'}</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 font-semibold text-bad">{error}</p>}
    </section>
  );
}
