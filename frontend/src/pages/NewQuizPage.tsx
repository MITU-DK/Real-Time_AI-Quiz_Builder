import { useEffect, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import QuizBuilder from '../components/host/QuizBuilder';
import TeacherHeader from '../components/shared/TeacherHeader';
import { errorMessage, saveQuiz } from '../services/api';
import { clearDraft, loadDraft, saveDraft } from '../services/generator';
import { blankQuiz, builderReducer, fromDraft, toDraft } from '../services/quizBuilder';
import { useAuthStore } from '../store/useAuthStore';

// A quiz written by hand. Like an AI draft it is kept in this tab until it is saved or thrown away, so neither a refresh nor
// the Dashboard button loses it.
const Editor = ({ userId }: { userId: number }) => {
  const navigate = useNavigate();
  const [quiz, dispatch] = useReducer(builderReducer, null, () => {
    const kept = loadDraft(sessionStorage, userId, 'new');
    return kept ? fromDraft(kept.draft, kept.topic) : blankQuiz();
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const opened = useRef(quiz);
  useEffect(() => {
    if (quiz !== opened.current) saveDraft(sessionStorage, userId, { draft: toDraft(quiz), topic: quiz.topic }, 'new');
  }, [quiz, userId]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const { quiz: saved } = await saveQuiz({ title: quiz.title.trim(), topic: quiz.topic.trim(), difficulty: quiz.difficulty, questions: toDraft(quiz).questions });
      clearDraft(sessionStorage, userId, 'new');
      navigate(`/quiz/${saved.id}`, { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not save the quiz.'));
      setSaving(false);
    }
  };
  const discard = () => { clearDraft(sessionStorage, userId, 'new'); navigate('/dashboard'); };

  return <QuizBuilder quiz={quiz} dispatch={action => { setConfirming(false); dispatch(action); }} saving={saving} error={error} details onSave={save}
    // Keyed for the same reason as in QuizEditor: a reused button would submit the form.
    actions={confirming ? (<>
      <p role="alert" className="self-center px-2 font-semibold">Throw this quiz away?</p>
      <button key="keep" type="button" onClick={() => setConfirming(false)} className="btn">Keep editing</button>
      <button key="throw" type="button" onClick={discard} className="btn btn-danger">Throw away</button>
    </>) : (<>
      <button key="discard" type="button" disabled={saving} onClick={() => setConfirming(true)} className="btn btn-quiet">Discard</button>
      <button key="save" disabled={saving} className="btn btn-primary">{saving ? 'Saving…' : 'Save quiz'}</button>
    </>)} />;
};

const NewQuizPage = () => {
  const navigate = useNavigate();
  const userId = useAuthStore(s => s.user?.id);
  return (
    <div className="min-h-screen">
      <TeacherHeader>
        <button onClick={() => navigate('/dashboard')} className="btn btn-quiet"><ArrowLeft size={17} aria-hidden="true" />Dashboard</button>
      </TeacherHeader>
      <main className="mx-auto max-w-[920px] px-5 py-10 sm:px-8">
        <h1 className="mb-8 text-4xl font-extrabold sm:text-5xl">Write a quiz</h1>
        {userId !== undefined && <Editor key={userId} userId={userId} />}
      </main>
    </div>
  );
};

export default NewQuizPage;
