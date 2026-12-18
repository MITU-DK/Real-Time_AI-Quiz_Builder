import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Copy } from 'lucide-react';
import PublicHeader from '../components/shared/PublicHeader';
import QuestionImage from '../components/shared/QuestionImage';
import { OPTION_STYLES } from '../constants/optionStyles';
import { copyFromLibrary, errorMessage, getLibraryQuiz } from '../services/api';
import { TYPE_NAMES } from '../services/quizBuilder';
import { useAuthStore } from '../store/useAuthStore';
import type { LibraryPreview } from '../types';

// One published quiz, as anyone sees it: the questions without their answers.
export default function LibraryQuizPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const signedIn = useAuthStore(state => state.isAuthenticated);
  const [loaded, setLoaded] = useState<{ id: string; quiz: LibraryPreview | null; error: string } | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    getLibraryQuiz(id, controller.signal)
      .then(quiz => setLoaded({ id, quiz, error: '' }))
      .catch((error: unknown) => { if (!controller.signal.aborted) setLoaded({ id, quiz: null, error: errorMessage(error, 'Could not load this quiz.') }); });
    return () => controller.abort();
  }, [id]);

  const current = loaded?.id === id ? loaded : null;
  const quiz = current?.quiz;
  const copy = async () => {
    if (copying) return;
    setCopying(true);
    setCopyError('');
    try {
      const saved = await copyFromLibrary(Number(id));
      navigate(`/quiz/${saved.quiz.id}`);
    } catch (error) {
      setCopyError(errorMessage(error, 'Could not copy this quiz.'));
      setCopying(false);
    }
  };

  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto max-w-[920px] px-5 py-8 sm:px-8">
        <Link to="/library" className="inline-flex items-center gap-2 font-bold underline-offset-4 hover:underline"><ArrowLeft size={17} aria-hidden="true" />Quiz library</Link>
        {!current && <div role="status" aria-label="Loading quiz" className="panel-flat mt-6 h-40 animate-pulse-slow" />}
        {current?.error && <div role="alert" className="mt-6 rounded-2xl border-2 border-bad bg-[#ffe9ec] p-4 font-semibold text-bad">{current.error}</div>}
        {quiz && (
          <>
            <div className="mb-8 mt-5 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h1 className="text-4xl font-extrabold [overflow-wrap:anywhere] sm:text-5xl">{quiz.title}</h1>
                <p className="hint mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg">
                  <span className={`chip chip-${quiz.difficulty} text-ink`}>{quiz.difficulty}</span>
                  <span>{quiz.topic}</span>
                  <span>By {quiz.author}</span>
                  {quiz.copies > 0 && <span>Copied by {quiz.copies} {quiz.copies === 1 ? 'teacher' : 'teachers'}</span>}
                </p>
              </div>
              <div className="flex-none">
                {signedIn
                  ? <button onClick={() => void copy()} disabled={copying} className="btn btn-primary btn-big w-full"><Copy size={19} aria-hidden="true" />{copying ? 'Copying…' : 'Copy to my quizzes'}</button>
                  : <Link to={`/login?next=/library/${quiz.id}`} className="btn btn-primary btn-big w-full">Sign in to copy</Link>}
                <p className="hint mt-2 max-w-[30ch]">Your copy includes the answers.</p>
              </div>
            </div>
            {copyError && <div role="alert" className="mb-6 rounded-2xl border-2 border-bad bg-[#ffe9ec] p-4 font-semibold text-bad">{copyError}</div>}
            <ol className="space-y-4">
              {quiz.questions.map((question, index) => (
                <li key={question.id} className="panel-flat p-5">
                  <div className="flex items-start gap-3">
                    <span aria-hidden="true" className="grid h-9 w-9 flex-none place-items-center rounded-full bg-ink font-display text-lg font-extrabold text-white">{index + 1}</span>
                    <h2 className="min-w-0 pt-0.5 text-xl font-bold leading-snug [overflow-wrap:anywhere]">{question.question_text}</h2>
                  </div>
                  <QuestionImage id={question.image_id} className="!mx-0 mt-4 max-h-56" />
                  {question.options.length > 0 && (
                    <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                      {question.options.map((option, i) => (
                        <li key={i} className="flex items-center gap-3 rounded-2xl border-2 border-ink/15 px-3 py-2 font-semibold">
                          <span className={`grid h-8 w-8 flex-none place-items-center rounded-lg font-display font-extrabold ${OPTION_STYLES[i].cls} ${i === 2 ? '' : 'text-white'}`}>{OPTION_STYLES[i].label}</span>
                          <span className="min-w-0 [overflow-wrap:anywhere]">{option}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="hint mt-3 text-sm">{TYPE_NAMES[question.type]}, {question.time_limit_seconds} seconds, {question.points} points</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </main>
    </div>
  );
}
