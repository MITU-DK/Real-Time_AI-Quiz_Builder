import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, Copy, Eye, FileUp, PencilLine, Play, RotateCcw, Sparkles, X } from 'lucide-react';
import DraftReview from '../components/host/DraftReview';
import AssignHomework from '../components/homework/AssignHomework';
import HomeworkSection from '../components/homework/HomeworkSection';
import TeacherHeader from '../components/shared/TeacherHeader';
import { useDashboard } from './useDashboard';

const COUNTS = [2, 5, 10, 15, 20];
const LEVELS = ['easy', 'medium', 'hard'] as const;

// A group of mutually exclusive choices drawn as buttons. Real radio inputs underneath, so the keyboard works as usual.
function Choice<T extends string | number>({ legend, name, value, options, onChange, disabled, label }: {
  legend: string; name: string; value: T; options: readonly T[]; onChange: (next: T) => void; disabled?: boolean; label: (option: T) => string;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="label">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(option => (
          <label key={String(option)} className="cursor-pointer">
            <input type="radio" name={name} className="peer sr-only" checked={value === option} onChange={() => onChange(option)} />
            <span className="inline-block rounded-xl border-2 border-ink bg-white px-4 py-2 font-bold transition peer-checked:bg-ink peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 peer-disabled:opacity-50">
              {label(option)}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const DashboardPage = () => {
  // Bumped when a homework assignment is created so the Homework list reloads.
  const [homeworkVersion, setHomeworkVersion] = useState(0);
  // The quiz the host has clicked Archive on and not yet confirmed. Archiving asks once instead of acting on one click.
  const [archiving, setArchiving] = useState<number | null>(null);
  const {
    quizzes, loading, gen, dispatch, saving, generating,
    handleGenerate, cancelGeneration, discardDraft, editDraft, openGenerator, closeGenerator, handleSave,
    error, setError, user,
    handleHost, handleDelete, handleDuplicate, handleWrite, hasUnfinishedQuiz, handleViewQuiz, handleLogout,
    resultsPin, setResultsPin, handleViewResults, hostingQuizId,
    total, hasMoreQuizzes, loadingMore, loadMoreQuizzes,
    sessions, hasMoreSessions, loadMoreSessions, handleOpenSession,
    quizzesLeft, quizLimit,
  } = useDashboard();

  // Escape closes the panel. A running generation keeps going, and an unsaved draft is kept (see the resume bar below).
  useEffect(() => {
    if (!gen.open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeGenerator(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const noInput = gen.source === 'topic' ? !gen.topic.trim() : !gen.materialFile && !gen.materialText.trim();
  const generateLabel = gen.status === 'queued' ? 'Queued…' : generating ? 'Generating…' : gen.status === 'failed' ? 'Try again' : 'Generate draft';

  return (
    <div className="min-h-screen">
      <TeacherHeader>
        <Link to="/library" className="rounded-lg px-2 py-2 font-bold underline-offset-4 hover:underline">Library</Link>
        <span className="hidden text-sm font-semibold sm:inline">Hi, {user?.display_name}</span>
        <button onClick={handleLogout} className="btn btn-quiet">Sign out</button>
      </TeacherHeader>

      <main className="mx-auto max-w-[1200px] px-5 py-10 sm:px-8">
        {error && (
          <div role="alert" className="mb-6 flex items-start gap-3 rounded-2xl border-2 border-bad bg-[#ffe9ec] p-4 font-semibold text-bad">
            <span className="flex-1">{error}</span>
            <button onClick={() => setError('')} aria-label="Dismiss error" className="rounded-lg p-1 hover:bg-white"><X size={18} aria-hidden="true" /></button>
          </div>
        )}

        <div className="mb-8 flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <h1 className="text-5xl font-extrabold">Your quizzes</h1>
            <p className="hint mt-2 text-lg">{total === 0 ? 'Nothing here yet.' : `${total} quiz${total !== 1 ? 'zes' : ''} ready to host.`}</p>
          </div>
          <div className="flex flex-none flex-col gap-3 whitespace-nowrap sm:flex-row sm:flex-wrap sm:items-center">
            <form onSubmit={handleViewResults} className="flex items-stretch">
              <label htmlFor="results-pin" className="sr-only">Game PIN of a past game</label>
              <input id="results-pin" type="text" inputMode="numeric" maxLength={6} placeholder="Past game PIN" value={resultsPin}
                onChange={(e) => setResultsPin(e.target.value)} className="field w-40 rounded-r-none border-r-0 font-mono" />
              <button type="submit" disabled={!resultsPin.trim()} className="btn btn-quiet rounded-l-none disabled:!transform-none">Results</button>
            </form>
            <button onClick={handleWrite} className="btn btn-big"><PencilLine aria-hidden="true" size={20} />{hasUnfinishedQuiz ? 'Continue writing' : 'Write a quiz'}</button>
            {!gen.open && <button onClick={openGenerator} className="btn btn-primary btn-big"><Sparkles aria-hidden="true" size={20} />Generate quiz with AI</button>}
          </div>
        </div>

        {/* A draft that was closed, or survived a refresh, is never lost and never stuck: it can be resumed or thrown away. */}
        {!gen.open && gen.draft && (
          <section aria-label="Unsaved draft" className="mb-8 flex flex-col gap-4 rounded-3xl border-[2.5px] border-ink bg-sun p-5 shadow-hard sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <h2 className="text-2xl font-extrabold">You have an unsaved draft</h2>
              <p className="mt-1 font-medium">{gen.draft.quiz_title}, {gen.draft.questions.length} question{gen.draft.questions.length !== 1 ? 's' : ''}. It is not in your library until you save it.</p>
            </div>
            <div className="flex flex-none gap-3">
              <button onClick={discardDraft} className="btn">Discard draft</button>
              <button onClick={openGenerator} className="btn btn-primary">Resume review</button>
            </div>
          </section>
        )}

        {gen.open && (
          <section aria-label="Generate a quiz" className="panel mb-10 p-5 sm:p-8">
            <div className="mb-6 flex items-center justify-between gap-4">
              <h2 className="text-3xl font-extrabold">{gen.draft ? 'Review your draft' : 'Generate a quiz'}</h2>
              <button onClick={closeGenerator} aria-label="Close generator" className="btn btn-quiet"><X size={18} aria-hidden="true" />Close</button>
            </div>

            {gen.draft ? (
              <DraftReview draft={gen.draft} topic={gen.topic} saving={saving} onSave={handleSave} onDiscard={discardDraft} onEdit={editDraft} />
            ) : (
              <div className="grid gap-8 lg:grid-cols-[1.5fr_1fr]">
                <div>
                  <div role="group" aria-label="What to base the quiz on" className="mb-5 inline-flex rounded-2xl border-2 border-ink bg-brand-50 p-1">
                    {(['topic', 'material'] as const).map(choice => (
                      <button key={choice} type="button" aria-pressed={gen.source === choice} disabled={generating}
                        onClick={() => dispatch({ type: 'source', source: choice })}
                        className={`rounded-xl px-5 py-2 font-bold transition ${gen.source === choice ? 'bg-ink text-white' : 'hover:bg-white'}`}>
                        {choice === 'topic' ? 'A topic' : 'My material'}
                      </button>
                    ))}
                  </div>

                  {gen.source === 'topic' ? (
                    <div>
                      <label htmlFor="gen-topic" className="label">Topic</label>
                      <input id="gen-topic" type="text" className="field text-lg" disabled={generating} maxLength={255} value={gen.topic}
                        onChange={(e) => dispatch({ type: 'topic', topic: e.target.value })} placeholder="Photosynthesis, the French Revolution, SQL joins…" />
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {gen.materialFile ? (
                        <p className="panel-flat flex items-center gap-3 px-4 py-3">
                          <FileUp aria-hidden="true" size={20} />
                          <span className="font-bold">{gen.materialFile.name}</span>
                          <span className="hint">{(gen.materialFile.size / 1024).toFixed(0)} KB</span>
                          <button type="button" disabled={generating} onClick={() => dispatch({ type: 'file', file: null })} className="btn btn-quiet ml-auto">Remove</button>
                        </p>
                      ) : (<>
                        <label htmlFor="gen-file" className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-ink/40 bg-brand-50 px-4 py-7 text-center transition hover:border-ink focus-within:border-brand-500">
                          <FileUp aria-hidden="true" size={28} />
                          <span className="font-bold">Upload a PDF or text file</span>
                          <span className="hint">Up to 5 MB or 30 pages</span>
                          <input id="gen-file" type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" disabled={generating} className="sr-only"
                            onChange={(e) => { dispatch({ type: 'file', file: e.target.files?.[0] ?? null }); e.target.value = ''; }} />
                        </label>
                        <div>
                          <label htmlFor="gen-paste" className="label">…or paste your notes</label>
                          <textarea id="gen-paste" rows={6} disabled={generating} value={gen.materialText} className="field"
                            onChange={(e) => dispatch({ type: 'text', text: e.target.value })}
                            placeholder="Lecture notes, a chapter or an article. At least 100 characters." />
                          <p className="hint mt-1">{gen.materialText.length.toLocaleString('en-US')} / 100,000 characters</p>
                        </div>
                      </>)}
                      <p className="hint">Your file is read once to write the questions and is not kept. Each question shows the passage it came from, so you can check it.</p>
                    </div>
                  )}
                </div>

                <div className="space-y-5">
                  <Choice legend="Difficulty" name="gen-difficulty" value={gen.difficulty} options={LEVELS} disabled={generating}
                    onChange={(difficulty) => dispatch({ type: 'difficulty', difficulty })} label={(l) => l[0].toUpperCase() + l.slice(1)} />
                  <Choice legend="Questions" name="gen-count" value={gen.numQuestions} options={COUNTS} disabled={generating}
                    onChange={(count) => dispatch({ type: 'count', count })} label={String} />
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button onClick={handleGenerate} disabled={generating || noInput} className="btn btn-sun btn-big">{generateLabel}</button>
                    {generating && <button onClick={cancelGeneration} className="btn btn-quiet"><X size={16} aria-hidden="true" />Cancel</button>}
                  </div>
                  {quizzesLeft !== null && (
                    <p className={`text-sm font-semibold ${quizzesLeft === 0 ? 'text-bad' : 'hint'}`}>{quizzesLeft} of {quizLimit} AI quizzes left today</p>
                  )}
                  <p role="status" aria-live="polite" className="hint min-h-6">
                    {gen.status === 'queued' && 'Waiting for a free generator…'}
                    {gen.status === 'running' && 'The AI is writing your questions…'}
                  </p>
                </div>
              </div>
            )}
          </section>
        )}

        {loading ? (
          <div role="status" className="hint py-16 text-center text-lg">Loading your quizzes…</div>
        ) : quizzes.length === 0 ? (gen.open || gen.draft) ? null : (
          <div className="panel grid items-center gap-8 p-8 sm:p-12 md:grid-cols-[auto_1fr]">
            <span aria-hidden="true" className="grid h-32 w-32 grid-cols-2 gap-2 rounded-3xl border-[2.5px] border-ink bg-white p-2.5">
              <i className="rounded-xl bg-answer-red" /><i className="rounded-xl bg-answer-blue" /><i className="rounded-xl bg-answer-yellow" /><i className="rounded-xl bg-answer-green" />
            </span>
            <div>
              <h2 className="text-3xl font-extrabold">Make your first quiz</h2>
              <p className="hint mt-2 max-w-[52ch] text-lg">Give the AI a topic, or your own notes or a PDF. You review every question before anyone plays it. Or write every question yourself, with pictures and five kinds of question.</p>
              <p className="mt-3 text-lg">In a hurry? <Link to="/library" className="font-bold text-brand-600 underline underline-offset-4">Copy one from the library</Link>.</p>
            </div>
          </div>
        ) : (
          <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {quizzes.map((quiz) => (
              <li key={quiz.id} className="panel flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-2xl font-extrabold leading-tight">{quiz.title}</h3>
                  <span className={`chip chip-${quiz.difficulty}`}>{quiz.difficulty}</span>
                </div>
                <p className="hint mt-1 line-clamp-2">{quiz.topic}</p>
                <p className="hint mt-auto pt-3 text-sm">Created {new Date(quiz.created_at).toLocaleDateString()}{quiz.published_at && <span className="chip ml-2 text-ink">In the library</span>}</p>
                <button onClick={() => handleHost(quiz.id)} disabled={hostingQuizId !== null} aria-label={`Host a game of ${quiz.title}`} className="btn btn-primary btn-big mt-4 w-full">
                  <Play aria-hidden="true" size={20} fill="currentColor" />{hostingQuizId === quiz.id ? 'Creating…' : 'Host a game'}
                </button>
                {archiving === quiz.id ? (
                  <div role="alert" className="mt-3 rounded-2xl bg-[#ffe9ec] p-3">
                    <p className="font-bold">Archive this quiz?</p>
                    <p className="hint text-sm">It leaves your library. Past results stay.</p>
                    <div className="mt-2 flex gap-2">
                      <button onClick={() => setArchiving(null)} className="btn btn-quiet">Keep it</button>
                      <button onClick={() => { setArchiving(null); void handleDelete(quiz.id); }} aria-label={`Confirm archive ${quiz.title}`} className="btn btn-danger btn-quiet">Archive</button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex gap-2">
                    <button onClick={() => handleViewQuiz(quiz.id)} aria-label={`View questions of ${quiz.title}`} className="btn btn-quiet flex-1"><Eye aria-hidden="true" size={17} />View</button>
                    <button onClick={() => void handleDuplicate(quiz.id)} aria-label={`Duplicate ${quiz.title}`} title="Duplicate" className="btn btn-quiet"><Copy aria-hidden="true" size={17} /></button>
                    <button onClick={() => setArchiving(quiz.id)} aria-label={`Archive ${quiz.title}`} className="btn btn-quiet flex-1"><Archive aria-hidden="true" size={17} />Archive</button>
                  </div>
                )}
                <AssignHomework quiz={quiz} onCreated={() => setHomeworkVersion(v => v + 1)} />
              </li>
            ))}
          </ul>
        )}

        {hasMoreQuizzes && (
          <div className="mt-8 text-center">
            <button onClick={loadMoreQuizzes} disabled={loadingMore} className="btn">
              {loadingMore ? 'Loading…' : `Load more (${total - quizzes.length} remaining)`}
            </button>
          </div>
        )}

        <HomeworkSection refreshKey={homeworkVersion} />

        {sessions.length > 0 && (
          <section className="mt-14" aria-labelledby="recent-games">
            <h2 id="recent-games" className="mb-4 text-3xl font-extrabold">Recent games</h2>
            <ul className="panel-flat divide-y-2 divide-ink/10">
              {sessions.map((session) => (
                <li key={session.id} className="flex items-center gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-bold">{session.quiz_title}</p>
                    <p className="hint text-sm">
                      {new Date(session.created_at).toLocaleString()}, {session.player_count} player{session.player_count !== 1 ? 's' : ''}
                      {session.status === 'in_progress' ? ', in progress' : ''}
                    </p>
                  </div>
                  <button onClick={() => handleOpenSession(session)} className="btn btn-quiet"
                    aria-label={`${session.status === 'game_finished' ? 'View results of' : 'Reopen'} ${session.quiz_title} played ${new Date(session.created_at).toLocaleDateString()}`}>
                    {session.status === 'game_finished' ? 'Results' : <><RotateCcw aria-hidden="true" size={16} />Reopen</>}
                  </button>
                </li>
              ))}
            </ul>
            {hasMoreSessions && <button onClick={loadMoreSessions} className="btn btn-quiet mt-4">Show older games</button>}
          </section>
        )}
      </main>
    </div>
  );
};

export default DashboardPage;
