import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { errorMessage } from '../services/api';
import { getAssignmentReport, getSubmissions } from '../services/assignmentApi';
import { downloadCsv, questionsCsv, standingsCsv } from '../services/report';
import QuestionBars from '../components/host/QuestionBars';
import { shareLink } from '../components/homework/shareLink';
import type { AssignmentSubmissions, GameReport } from '../types';

// The host's view of one homework assignment: who submitted, a leaderboard, and the same plain-count report as a game.
const AssignmentPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const assignmentId = Number(id);
  const [tab, setTab] = useState<'submissions' | 'questions'>('submissions');
  const [data, setData] = useState<{ id: number; value: AssignmentSubmissions | null; error: string } | null>(null);
  const [report, setReport] = useState<{ id: number; value: GameReport | null; error: string } | null>(null);

  useEffect(() => {
    if (!Number.isSafeInteger(assignmentId)) return;
    const controller = new AbortController();
    getSubmissions(assignmentId, controller.signal)
      .then(value => setData({ id: assignmentId, value, error: '' }))
      .catch(err => { if (!controller.signal.aborted) setData({ id: assignmentId, value: null, error: errorMessage(err, 'Could not load the submissions.') }); });
    return () => controller.abort();
  }, [assignmentId]);

  useEffect(() => {
    if (!Number.isSafeInteger(assignmentId) || tab !== 'questions' || report?.id === assignmentId) return;
    const controller = new AbortController();
    getAssignmentReport(assignmentId, controller.signal)
      .then(value => setReport({ id: assignmentId, value, error: '' }))
      .catch(err => { if (!controller.signal.aborted) setReport({ id: assignmentId, value: null, error: errorMessage(err, 'Could not load the report.') }); });
    return () => controller.abort();
  }, [assignmentId, tab, report?.id]);

  const current = data?.id === assignmentId ? data : null;
  const reportNow = report?.id === assignmentId ? report : null;
  const reportData = reportNow?.value ?? null;
  const detail = current?.value ?? null;

  if (!Number.isSafeInteger(assignmentId)) return <p className="p-8 text-red-600">Invalid assignment.</p>;
  if (!current) return <div className="min-h-screen flex items-center justify-center text-slate-500 animate-pulse">Loading submissions…</div>;
  if (!detail) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="font-bold text-red-500">{current.error}</p>
        <button onClick={() => navigate('/dashboard')} className="px-6 py-2 bg-slate-200 rounded-lg font-bold cursor-pointer">Go to Dashboard</button>
      </div>
    );
  }

  const { assignment, submissions } = detail;
  return (
    <div className="min-h-screen bg-slate-50 p-6 md:p-10">
      <div className="mx-auto max-w-3xl">
        <button onClick={() => navigate('/dashboard')} className="text-sm text-slate-500 underline cursor-pointer">← Dashboard</button>
        <h1 className="mt-3 font-[Outfit] text-3xl font-bold text-slate-900">{assignment.quizTitle}</h1>
        <p className="mt-1 text-slate-600">
          {assignment.open ? 'Open until' : 'Closed'} {new Date(assignment.deadline).toLocaleString()} · {submissions.filter(s => s.status === 'finished').length} of {submissions.length} submitted
        </p>
        <p className="mt-2 break-all rounded-lg bg-white p-2 text-sm text-slate-700">Student link: {shareLink(assignment.code)}</p>

        <div role="tablist" aria-label="Assignment view" className="mt-6 flex gap-2">
          {(['submissions', 'questions'] as const).map(name => (
            <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}
              className={`px-5 py-2 rounded-xl font-semibold cursor-pointer ${tab === name ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}>
              {name === 'submissions' ? 'Submissions' : 'Questions'}
            </button>
          ))}
        </div>

        {tab === 'submissions' ? (
          <div role="tabpanel" className="mt-5">
            {submissions.length === 0 ? <p className="text-slate-500">Nobody has started yet.</p> : (
              <table className="w-full overflow-hidden rounded-2xl bg-white text-left shadow-sm">
                <thead className="bg-slate-100 text-sm text-slate-600">
                  <tr><th className="p-3">Rank</th><th className="p-3">Name</th><th className="p-3">Score</th><th className="p-3">Answered</th><th className="p-3">Status</th></tr>
                </thead>
                <tbody>
                  {submissions.map(s => (
                    <tr key={s.nickname} className="border-t border-slate-100">
                      <td className="p-3">{s.rank}</td><td className="p-3 font-medium">{s.nickname}</td><td className="p-3">{s.score}</td>
                      <td className="p-3">{s.answered}/{s.total}</td><td className="p-3">{s.status === 'finished' ? 'Submitted' : 'In progress'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div role="tabpanel" className="mt-5 flex flex-col items-center">
            {!reportNow && <p className="text-slate-500 animate-pulse">Loading the report…</p>}
            {reportNow?.error && <p className="font-bold text-red-500">{reportNow.error}</p>}
            {reportData && <>
              <div className="mb-5 flex gap-3">
                <button onClick={() => downloadCsv(`quizarena-homework-${assignment.code}-standings.csv`, standingsCsv(reportData.players))}
                  className="px-4 py-2 bg-white text-blue-600 font-semibold rounded-xl shadow cursor-pointer">Download standings CSV</button>
                <button onClick={() => downloadCsv(`quizarena-homework-${assignment.code}-questions.csv`, questionsCsv(reportData.questions))}
                  className="px-4 py-2 bg-white text-blue-600 font-semibold rounded-xl shadow cursor-pointer">Download questions CSV</button>
              </div>
              <QuestionBars questions={reportData.questions} />
            </>}
          </div>
        )}
      </div>
    </div>
  );
};

export default AssignmentPage;
