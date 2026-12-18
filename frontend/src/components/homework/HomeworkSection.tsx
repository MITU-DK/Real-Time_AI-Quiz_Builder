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
    <section className="mt-14" aria-labelledby="homework-heading">
      <h2 id="homework-heading" className="mb-4 text-3xl font-extrabold">Homework</h2>
      <ul className="panel-flat divide-y-2 divide-ink/10">
        {items.map(item => (
          <li key={item.id} className="flex items-center gap-4 px-5 py-4">
            <div className="flex-1 min-w-0">
              <p className="truncate text-lg font-bold">{item.quizTitle}</p>
              <p className="hint text-sm">
                {item.open ? 'Open until' : 'Closed'} {new Date(item.deadline).toLocaleString()}, {item.finished} of {item.attempts} submitted
              </p>
            </div>
            <button onClick={() => navigate(`/assignment/${item.id}`)} aria-label={`View submissions of ${item.quizTitle}, code ${item.code}`}
              className="btn btn-quiet">
              Submissions
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default HomeworkSection;
