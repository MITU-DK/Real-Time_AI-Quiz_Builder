import { ArrowLeft, Check, Pencil } from 'lucide-react';
import { useQuizDetail } from './useQuizDetail';
import QuizEditor from '../components/host/QuizEditor';
import TeacherHeader from '../components/shared/TeacherHeader';
import { OPTION_STYLES } from '../constants/optionStyles';

const QuizDetailPage = () => {
  const { quiz, loading, error, goBack, editing, setEditing, saving, saveError, saveEdits } = useQuizDetail();

  return (
    <div className="min-h-screen">
      <TeacherHeader>
        <button onClick={goBack} className="btn btn-quiet" aria-label="Back to dashboard"><ArrowLeft size={17} aria-hidden="true" />Dashboard</button>
      </TeacherHeader>

      <main className="mx-auto max-w-[920px] px-5 py-10 sm:px-8">
        {error && <div role="alert" className="mb-6 rounded-2xl border-2 border-bad bg-[#ffe9ec] p-4 font-semibold text-bad">{error}</div>}

        {loading && (
          <div className="space-y-4" role="status" aria-label="Loading quiz">
            {[1, 2, 3].map((i) => <div key={i} className="panel-flat h-40 animate-pulse-slow" />)}
          </div>
        )}

        {quiz && !loading && (
          <>
            <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-4xl font-extrabold sm:text-5xl">{quiz.title}</h1>
                <p className="hint mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg">
                  <span className={`chip chip-${quiz.difficulty}`}>{quiz.difficulty}</span>
                  <span>{quiz.topic}</span>
                  <span>{quiz.questions?.length ?? 0} question{quiz.questions?.length !== 1 ? 's' : ''}</span>
                  <span>Created {new Date(quiz.created_at).toLocaleDateString()}</span>
                </p>
              </div>
              {!editing && <button onClick={() => setEditing(true)} className="btn"><Pencil size={17} aria-hidden="true" />Edit quiz</button>}
            </div>

            {editing && <QuizEditor quiz={quiz} saving={saving} error={saveError} onSave={saveEdits} onCancel={() => setEditing(false)} />}

            <ol className={editing ? 'hidden' : 'space-y-5'}>
              {(quiz.questions ?? []).map((q, qi) => (
                <li key={q.id} className="panel-flat p-5 sm:p-6">
                  <div className="mb-4 flex items-start gap-3">
                    <span aria-hidden="true" className="grid h-9 w-9 flex-none place-items-center rounded-full bg-ink font-display text-lg font-extrabold text-white">{qi + 1}</span>
                    <h2 className="pt-0.5 text-xl font-bold leading-snug">{q.question_text}</h2>
                  </div>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {q.options.map((opt, oi) => {
                      const correct = oi === q.correct_option_index;
                      return (
                        <li key={oi} className={`flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5 font-semibold ${correct ? `answer-${oi} border-ink text-white ${oi === 2 ? '!text-ink' : ''}` : 'border-ink/15 text-ink/75'}`}>
                          <span className={`grid h-8 w-8 flex-none place-items-center rounded-lg font-display font-extrabold ${correct ? 'bg-white text-ink' : OPTION_STYLES[oi].cls + ' text-white'} ${!correct && oi === 2 ? '!text-ink' : ''}`}>{OPTION_STYLES[oi].label}</span>
                          <span className="flex-1">{opt}</span>
                          {correct && <span className="flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-sm text-ink"><Check size={15} strokeWidth={4} aria-hidden="true" />Correct</span>}
                        </li>
                      );
                    })}
                  </ul>
                  {q.explanation && <p className="mt-3 rounded-xl bg-brand-50 px-3 py-2 text-[0.95rem]"><span className="font-bold">Why: </span>{q.explanation}</p>}
                  <p className="hint mt-3 text-sm">{q.time_limit_seconds} seconds, {q.points} points</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </main>
    </div>
  );
};

export default QuizDetailPage;
