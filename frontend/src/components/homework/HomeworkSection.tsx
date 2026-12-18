import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listAssignments } from '../../services/assignmentApi';
import type { AssignmentSummary } from '../../types';

// The host's assignments on the dashboard. `refreshKey` changes when a new one is created.
const HomeworkSection = ({ refreshKey }: { refreshKey: number }) => {
  const navigate = useNavigate();
  const [items, setItems] = useState<AssignmentSummary[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    listAssignments(controller.signal)
      .then(data => setItems(data.assignments))
      .catch(() => undefined); // secondary: a failure must not hide the quiz library
    return () => controller.abort();
  }, [refreshKey]);

  if (items.length === 0) return null;
  return (
    <section className="mt-12" aria-labelledby="homework-heading">
      <h2 id="homework-heading" className="text-xl font-bold text-slate-800 font-[Outfit] mb-3">Homework</h2>
      <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-100 bg-white shadow-sm">
        {items.map(item => (
          <li key={item.id} className="flex items-center gap-4 px-5 py-3">
            <div className="flex-1 min-w-0">
              <p className="font-medium text-slate-800 truncate">{item.quizTitle}</p>
              <p className="text-xs text-slate-400">
                {item.open ? 'Open until' : 'Closed'} {new Date(item.deadline).toLocaleString()} · {item.finished} of {item.attempts} submitted
              </p>
            </div>
            <button onClick={() => navigate(`/assignment/${item.id}`)} aria-label={`View submissions of ${item.quizTitle}, code ${item.code}`}
              className="px-4 py-2 bg-brand-50 hover:bg-brand-100 text-brand-600 text-sm font-semibold rounded-xl transition cursor-pointer">
              Submissions
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default HomeworkSection;
