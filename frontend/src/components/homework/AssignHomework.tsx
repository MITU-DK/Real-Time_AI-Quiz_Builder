import { useState, type FormEvent } from 'react';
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
      <button onClick={() => setOpen(true)} aria-label={`Assign ${quiz.title} as homework`}
        className="mt-2 w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-semibold rounded-xl transition cursor-pointer">
        📚 Assign as homework
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      {code ? (
        <div>
          <p className="text-sm font-semibold text-slate-800">Homework created. Share this link with your students:</p>
          <p className="mt-2 break-all rounded-lg bg-white p-2 text-sm text-slate-700" data-testid="homework-link">{shareLink(code)}</p>
          <div className="mt-3 flex gap-2">
            <button onClick={() => void copy(shareLink(code))} className="px-3 py-1.5 bg-brand-600 text-white text-sm font-semibold rounded-lg cursor-pointer">
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <button onClick={() => { setOpen(false); setCode(null); setCopied(false); }} className="px-3 py-1.5 text-sm text-slate-500 underline cursor-pointer">Close</button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit}>
          {error && <p role="alert" className="mb-2 text-sm font-medium text-red-600">{error}</p>}
          <label htmlFor={`deadline-${quiz.id}`} className="block text-sm font-semibold text-slate-700">Deadline for {quiz.title}</label>
          <input id={`deadline-${quiz.id}`} type="datetime-local" value={deadline} onChange={e => setDeadline(e.target.value)} required
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
          <p className="mt-1 text-xs text-slate-500">Up to 90 days ahead. Students who already started may finish after it.</p>
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={saving || !deadline} className="px-3 py-1.5 bg-brand-600 text-white text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-60">
              {saving ? 'Creating…' : 'Create link'}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-1.5 text-sm text-slate-500 underline cursor-pointer">Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
};

export default AssignHomework;
