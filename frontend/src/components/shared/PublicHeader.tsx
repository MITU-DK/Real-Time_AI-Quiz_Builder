import { Link } from 'react-router-dom';
import Logo from './Logo';
import { useAuthStore } from '../../store/useAuthStore';

// The bar on pages anyone can open. `onInk` is for the dark top of the landing page.
export default function PublicHeader({ onInk = false }: { onInk?: boolean }) {
  const signedIn = useAuthStore(state => state.isAuthenticated);
  const link = `rounded-lg px-2 py-2 font-bold underline-offset-4 hover:underline ${onInk ? 'text-white' : ''}`;
  return (
    <header className={onInk ? '' : 'border-b-[2.5px] border-ink bg-white'}>
      <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between gap-3 px-5 sm:px-8">
        <Link to="/" aria-label="QuizArena home"><Logo onInk={onInk} /></Link>
        <nav aria-label="Main" className="flex items-center gap-1 sm:gap-4">
          <Link to="/library" className={`${link} ${signedIn ? '' : 'max-sm:hidden'}`}>Library</Link>
          {signedIn
            ? <Link to="/dashboard" className={`btn ${onInk ? 'btn-ghost' : 'btn-quiet'}`}>Dashboard</Link>
            : <Link to="/login" className={`btn ${onInk ? 'btn-ghost' : 'btn-quiet'}`}>Sign in</Link>}
        </nav>
      </div>
    </header>
  );
}
