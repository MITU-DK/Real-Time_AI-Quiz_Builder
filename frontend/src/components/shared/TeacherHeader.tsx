import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Logo from './Logo';

// The bar on every teacher screen. Pages add their own actions on the right.
export default function TeacherHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="border-b-[2.5px] border-ink bg-white">
      <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
        <Link to="/dashboard" aria-label="QuizArena home"><Logo /></Link>
        <div className="flex items-center gap-3">{children}</div>
      </div>
    </header>
  );
}
