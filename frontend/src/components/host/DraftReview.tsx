import { useEffect, useReducer, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { builderReducer, fromDraft, toDraft } from '../../services/quizBuilder';
import type { QuizDraft } from '../../types';
import QuizBuilder from './QuizBuilder';

interface Props {
  draft: QuizDraft;
  topic: string;
  saving: boolean;
  onSave: (draft: QuizDraft) => void;
  onDiscard: () => void;
  onEdit: (draft: QuizDraft) => void;
}

// The host reads, fixes and saves what the AI wrote, or throws it away. A quiz made from notes has no topic, so its title
// stands in for one.
export default function DraftReview({ draft, topic, saving, onSave, onDiscard, onEdit }: Props) {
  const [quiz, dispatch] = useReducer(builderReducer, null, () => fromDraft(draft, topic.trim() || draft.quiz_title));
  // Every change is handed up, so closing the panel or refreshing keeps it.
  const report = useRef(onEdit);
  useEffect(() => { report.current = onEdit; });
  const opened = useRef(quiz);
  useEffect(() => { if (quiz !== opened.current) report.current(toDraft(quiz)); }, [quiz]);

  return <QuizBuilder quiz={quiz} dispatch={dispatch} saving={saving} onSave={() => onSave(toDraft(quiz))} actions={<>
    <button type="button" onClick={onDiscard} disabled={saving} className="btn btn-danger min-w-0 flex-1 !px-2 text-sm whitespace-nowrap sm:flex-none sm:!px-[1.15rem] sm:text-base"><Trash2 aria-hidden="true" size={18} className="hidden sm:block" />Discard draft</button>
    <button className="btn btn-primary min-w-0 flex-1 !px-2 text-sm whitespace-nowrap sm:flex-none sm:!px-[1.15rem] sm:text-base" disabled={saving}>{saving ? 'Saving…' : 'Save reviewed quiz'}</button>
  </>} />;
}
