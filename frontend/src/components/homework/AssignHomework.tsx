import { useState, type FormEvent } from 'react';
import { BookOpen } from 'lucide-react';
import { createAssignment, toLocalInputValue } from '../../services/assignmentApi';
import { errorMessage } from '../../services/api';
import { shareLink } from './shareLink';
import type { Quiz } from '../../types';

const DAY_MS = 24 * 60 * 60 * 1000;

// "Assign as homework" for one quiz: pick a deadline, get a link to share with students.
const AssignHomework = ({ quiz, onCreated }: { quiz: Quiz; onCreated: () => void }) => {
  const [open, setOpen] = useState(false);
  const [deadline, setDeadline] = useState(() => toLocalInputValue(new Date(Date.now() + 7 * DAY_MS)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const created = await createAssignment(quiz.id, new Date(deadline).toISOString());
      setCode(created.code);
      onCreated();
    } catch (err) {
      setError(errorMessage(err, 'Could not create the assignment.'));
    } finally {
      setSaving(false);
    }
  };

  const copy = async (link: string) => {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); }
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} aria-label={`Assign ${quiz.title} as homework`} className="btn btn-quiet mt-2 w-full">
        <BookOpen aria-hidden="true" size={17} />Assign as homework
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border-2 border-ink/20 bg-brand-50 p-4">
      {code ? (
        <div>
          <p className="font-bold">Homework created. Share this link with your students:</p>
          <p className="mt-2 break-all rounded-xl border-2 border-ink/20 bg-white p-2.5 text-sm" data-testid="homework-link">{shareLink(code)}</p>
          <div className="mt-3 flex gap-2">
            <button onClick={() => void copy(shareLink(code))} className="btn btn-primary">
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <button onClick={() => { setOpen(false); setCode(null); setCopied(false); }} className="btn btn-quiet">Close</button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit}>
          {error && <p role="alert" className="mb-2 font-semibold text-bad">{error}</p>}
          <label htmlFor={`deadline-${quiz.id}`} className="label">Deadline for {quiz.title}</label>
          <input id={`deadline-${quiz.id}`} type="datetime-local" value={deadline} onChange={e => setDeadline(e.target.value)} required
            className="field" />
          <p className="hint mt-1">Up to 90 days ahead. Students who already started may finish after it.</p>
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={saving || !deadline} className="btn btn-primary">
              {saving ? 'Creating…' : 'Create link'}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="btn btn-quiet">Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
};

export default AssignHomework;
