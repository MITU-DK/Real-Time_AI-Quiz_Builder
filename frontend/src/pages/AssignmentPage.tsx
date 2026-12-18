import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { errorMessage } from '../services/api';
import { getAssignmentReport, getSubmissions } from '../services/assignmentApi';
import { downloadCsv, questionsCsv, standingsCsv } from '../services/report';
import QuestionBars from '../components/host/QuestionBars';
import { shareLink } from '../components/homework/shareLink';
import TeacherHeader from '../components/shared/TeacherHeader';
import { ArrowLeft, Download } from 'lucide-react';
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

  const shell = (content: React.ReactNode) => (
    <div className="min-h-screen">
      <TeacherHeader>
        <button onClick={() => navigate('/dashboard')} className="btn btn-quiet"><ArrowLeft size={17} aria-hidden="true" />Dashboard</button>
      </TeacherHeader>
      <main className="mx-auto max-w-[960px] px-5 py-10 sm:px-8">{content}</main>
    </div>
  );

  if (!Number.isSafeInteger(assignmentId)) return shell(<p role="alert" className="font-bold text-bad">Invalid assignment.</p>);
  if (!current) return shell(<p role="status" className="hint animate-pulse-slow py-16 text-center text-lg">Loading submissions…</p>);
  if (!detail) {
    return shell(
      <div role="alert" className="panel mx-auto max-w-lg p-8 text-center">
        <p className="mb-4 text-xl font-bold text-bad">{current.error}</p>
        <button onClick={() => navigate('/dashboard')} className="btn btn-primary">Go to dashboard</button>
      </div>);
  }

  const { assignment, submissions } = detail;
  return shell(<>
    <h1 className="text-4xl font-extrabold sm:text-5xl">{assignment.quizTitle}</h1>
    <p className="hint mt-2 text-lg">
      {assignment.open ? 'Open until' : 'Closed'} {new Date(assignment.deadline).toLocaleString()}, {submissions.filter(s => s.status === 'finished').length} of {submissions.length} submitted
    </p>
    <p className="panel-flat mt-4 break-all px-4 py-3 font-medium">Student link: {shareLink(assignment.code)}</p>

    <div role="tablist" aria-label="Assignment view" className="mt-8 inline-flex rounded-2xl border-2 border-ink bg-brand-50 p-1">
      {(['submissions', 'questions'] as const).map(name => (
        <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}
          className={`rounded-xl px-5 py-2 font-bold transition ${tab === name ? 'bg-ink text-white' : 'hover:bg-white'}`}>
          {name === 'submissions' ? 'Submissions' : 'Questions'}
        </button>
      ))}
    </div>

    {tab === 'submissions' ? (
      <div role="tabpanel" className="mt-6">
        {submissions.length === 0 ? <p className="hint text-lg">Nobody has started yet. Send the student link above.</p> : (
          <div className="panel-flat overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b-2 border-ink/15"><th className="p-3.5">Rank</th><th className="p-3.5">Name</th><th className="p-3.5">Score</th><th className="p-3.5">Answered</th><th className="p-3.5">Status</th></tr>
              </thead>
              <tbody>
                {submissions.map(s => (
                  <tr key={s.nickname} className="border-t border-ink/10">
                    <td className="p-3.5 font-display font-extrabold">{s.rank}</td><td className="p-3.5 font-bold">{s.nickname}</td><td className="p-3.5 tabular-nums">{s.score}</td>
                    <td className="p-3.5 tabular-nums">{s.answered}/{s.total}</td>
                    <td className="p-3.5"><span className={`chip ${s.status === 'finished' ? 'chip-easy' : 'chip-medium'}`}>{s.status === 'finished' ? 'Submitted' : 'In progress'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    ) : (
      <div role="tabpanel" className="mt-6 flex flex-col gap-6">
        {!reportNow && <p role="status" className="hint animate-pulse-slow">Loading the report…</p>}
        {reportNow?.error && <p role="alert" className="font-bold text-bad">{reportNow.error}</p>}
        {reportData && <>
          <div className="flex flex-wrap gap-3">
            <button onClick={() => downloadCsv(`quizarena-homework-${assignment.code}-standings.csv`, standingsCsv(reportData.players))} className="btn"><Download size={17} aria-hidden="true" />Download standings CSV</button>
            <button onClick={() => downloadCsv(`quizarena-homework-${assignment.code}-questions.csv`, questionsCsv(reportData.questions))} className="btn"><Download size={17} aria-hidden="true" />Download questions CSV</button>
          </div>
          <QuestionBars questions={reportData.questions} />
        </>}
      </div>
    )}
  </>);
};

export default AssignmentPage;
