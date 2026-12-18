import { Link } from 'react-router-dom';
import type { LibraryQuiz } from '../../types';

// One quiz of the public library. The whole card opens it.
export default function LibraryCard({ quiz }: { quiz: LibraryQuiz }) {
  return (
    <li className="panel-flat relative flex gap-4 p-4 transition-colors focus-within:border-ink hover:border-ink">
      <p className="flex w-16 flex-none flex-col items-center">
        <span className="tile-digit min-w-[1.6em] text-3xl">{quiz.question_count}</span>
        <span className="hint mt-1 text-xs">{quiz.question_count === 1 ? 'question' : 'questions'}</span>
      </p>
      <div className="min-w-0 flex-1">
        <h3 className="text-xl font-bold leading-tight [overflow-wrap:anywhere]">
          <Link to={`/library/${quiz.id}`} className="after:absolute after:inset-0 after:rounded-[20px]">{quiz.title}</Link>
        </h3>
        <p className="hint mt-1 line-clamp-2 [overflow-wrap:anywhere]">{quiz.topic}</p>
        <p className="hint mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={`chip chip-${quiz.difficulty} text-ink`}>{quiz.difficulty}</span>
          <span className="[overflow-wrap:anywhere]">By {quiz.author}</span>
          {quiz.copies > 0 && <span>Copied by {quiz.copies} {quiz.copies === 1 ? 'teacher' : 'teachers'}</span>}
        </p>
      </div>
    </li>
  );
}
