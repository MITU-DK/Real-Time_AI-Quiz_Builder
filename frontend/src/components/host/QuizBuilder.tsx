import { useRef, useState, type Dispatch, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { MAX_QUESTIONS, problemsOf, TYPE_NAMES, type BuilderAction, type BuilderQuiz, type Problem } from '../../services/quizBuilder';
import type { Quiz, QuestionType } from '../../types';
import QuestionCard from './QuestionCard';

type Props = {
  quiz: BuilderQuiz;
  dispatch: Dispatch<BuilderAction>;
  saving: boolean;
  error?: string;
  details?: boolean;        // topic and difficulty; an AI draft already has them
  onSave: () => void;
  actions: ReactNode;       // the buttons of the bar that stays in view; one of them must submit the form
};

// The quiz editor. A new quiz, an AI draft and a saved quiz all use it; only the buttons in the bar differ.
export default function QuizBuilder({ quiz, dispatch, saving, error = '', details = false, onSave, actions }: Props) {
  const [problems, setProblems] = useState<Problem[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const goTo = (key: string | null) => {
    const target = form.current?.querySelector<HTMLElement>(key ? `[data-question="${key}"]` : '#quiz-title');
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  };
  // Once shown, the list shrinks as things are fixed, and never grows new complaints while the host is typing.
  const open = problems.length ? problemsOf(quiz).filter(p => problems.some(shown => shown.key === p.key)) : [];

  return (
    <form ref={form} noValidate className="space-y-5" onSubmit={event => {
      event.preventDefault();
      const found = problemsOf(quiz);
      setProblems(found);
      if (found.length) goTo(found[0].key); else onSave();
    }}>
      {error && <div role="alert" className="rounded-2xl border-2 border-bad bg-[#ffe9ec] p-4 font-semibold text-bad">{error}</div>}

      <fieldset disabled={saving} className="space-y-4">
        <div>
          <label htmlFor="quiz-title" className="label">Quiz title</label>
          <input id="quiz-title" className="field font-display text-xl font-bold" value={quiz.title} maxLength={255} onChange={e => dispatch({ type: 'title', value: e.target.value })} />
        </div>
        {details && (
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="flex-1">
              <label htmlFor="quiz-topic" className="label">Topic</label>
              <input id="quiz-topic" className="field" value={quiz.topic} maxLength={255} onChange={e => dispatch({ type: 'topic', value: e.target.value })} />
            </div>
            <div>
              <label htmlFor="quiz-difficulty" className="label">Difficulty</label>
              <select id="quiz-difficulty" className="field" value={quiz.difficulty} onChange={e => dispatch({ type: 'difficulty', value: e.target.value as Quiz['difficulty'] })}>
                <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
              </select>
            </div>
          </div>
        )}
      </fieldset>

      {quiz.questions.map((question, index) => <QuestionCard key={question.key} quiz={quiz} question={question} index={index} dispatch={dispatch} locked={saving} />)}

      {quiz.questions.length < MAX_QUESTIONS ? (
        <div role="group" aria-label="Add a question" className="rounded-[20px] border-2 border-dashed border-ink/35 p-5">
          <p className="mb-3 font-display text-xl font-bold">Add a question</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(TYPE_NAMES).map(([type, name]) => (
              <button key={type} type="button" disabled={saving} onClick={() => dispatch({ type: 'add', questionType: type as QuestionType })} className="btn btn-quiet"><Plus size={16} aria-hidden="true" />{name}</button>
            ))}
          </div>
        </div>
      ) : <p className="hint">A quiz can have up to {MAX_QUESTIONS} questions.</p>}

      <div className="sticky bottom-3 z-10 rounded-2xl border-[2.5px] border-ink bg-white p-3 shadow-hard">
        {open.length > 0 && (
          <ul role="alert" className="mb-3 max-h-32 space-y-1 overflow-y-auto px-2">
            {open.map((p, at) => <li key={at}><button type="button" onClick={() => goTo(p.key)} className="text-left font-semibold text-bad underline">{p.message}</button></li>)}
          </ul>
        )}
        {quiz.undo && (
          <p role="status" className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-brand-50 px-3 py-2 font-semibold">
            {quiz.undo.label}<button type="button" onClick={() => dispatch({ type: 'undo' })} className="btn btn-quiet bg-white">Undo</button>
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="hint hidden px-2 sm:block">{quiz.questions.length} question{quiz.questions.length !== 1 ? 's' : ''}</p>
          <div className="flex w-full flex-wrap gap-3 sm:w-auto">{actions}</div>
        </div>
      </div>
    </form>
  );
}
