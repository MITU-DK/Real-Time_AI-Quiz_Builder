import { useEffect, useReducer, useState } from 'react';
import { builderReducer, fromQuiz, toDraft } from '../../services/quizBuilder';
import type { QuizInput } from '../../services/api';
import type { Quiz } from '../../types';
import QuizBuilder from './QuizBuilder';

type QuizEditorProps = {
  quiz: Quiz;
  saving: boolean;
  error: string;
  leaving: boolean;                          // the host pressed Cancel or Dashboard and has changes: ask first
  onLeaving: (leaving: boolean) => void;
  onDirty: (dirty: boolean) => void;
  onSave: (quiz: QuizInput) => void;
  onDiscard: () => void;
};

// Changes a saved quiz in any way. It stays mounted while a save is in flight or fails, so nothing typed is lost.
const QuizEditor = ({ quiz: saved, saving, error, leaving, onLeaving, onDirty, onSave, onDiscard }: QuizEditorProps) => {
  const [quiz, dispatch] = useReducer(builderReducer, saved, fromQuiz);
  const [original] = useState(() => JSON.stringify([toDraft(quiz), quiz.topic]));
  const dirty = JSON.stringify([toDraft(quiz), quiz.topic]) !== original;
  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault(); // closing or refreshing the tab
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, onDirty]);

  return <QuizBuilder quiz={quiz} dispatch={action => { onLeaving(false); dispatch(action); }} saving={saving} error={error} details
    onSave={() => onSave({ title: quiz.title.trim(), topic: quiz.topic.trim(), difficulty: quiz.difficulty, questions: toDraft(quiz).questions })}
    // The keys matter: without them React turns "Keep editing" into the submit button during its own click, and saves.
    actions={leaving ? (<>
      <p role="alert" className="self-center px-2 font-semibold">Discard your changes?</p>
      <button key="keep" type="button" onClick={() => onLeaving(false)} className="btn">Keep editing</button>
      <button key="discard" type="button" onClick={onDiscard} className="btn btn-danger">Discard changes</button>
    </>) : (<>
      <button key="cancel" type="button" onClick={() => (dirty ? onLeaving(true) : onDiscard())} disabled={saving} className="btn btn-quiet">Cancel</button>
      <button key="save" disabled={saving} className="btn btn-primary">{saving ? 'Saving…' : 'Save changes'}</button>
    </>)} />;
};

export default QuizEditor;
