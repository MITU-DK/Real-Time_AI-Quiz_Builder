import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import LibraryCard from '../components/shared/LibraryCard';
import Logo from '../components/shared/Logo';
import PublicHeader from '../components/shared/PublicHeader';
import TryQuestion from '../components/shared/TryQuestion';
import WaysToPlay from '../components/shared/WaysToPlay';
import { getLibrary } from '../services/api';
import { useAuthStore } from '../store/useAuthStore';
import type { LibraryQuiz } from '../types';

export default function LandingPage() {
  const navigate = useNavigate();
  const signedIn = useAuthStore(state => state.isAuthenticated);
  const [pin, setPin] = useState('');
  const [latest, setLatest] = useState<LibraryQuiz[]>([]);

  // The page is complete without this list, so a failure only leaves it out.
  useEffect(() => {
    const controller = new AbortController();
    getLibrary({ q: '', difficulty: '' }, null, controller.signal).then(page => setLatest(page.quizzes.slice(0, 4))).catch(() => undefined);
    return () => controller.abort();
  }, []);

  const join = (event: FormEvent) => { event.preventDefault(); navigate(pin ? `/play?pin=${pin}` : '/play'); };

  return (
    <div className="min-h-screen">
      <div className="on-ink live !min-h-0">
        <PublicHeader onInk />
        <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 pb-16 pt-8 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pb-24 lg:pt-14">
          <div>
            <h1 className="max-w-[13ch] text-5xl font-extrabold leading-[1.02] sm:text-7xl">Run a quiz your class wants to play.</h1>
            <p className="hint mt-5 max-w-[46ch] !text-xl">Write it yourself, or let AI draft it from a topic or your own notes. You check every question before anyone plays.</p>
            <Link to={signedIn ? '/dashboard' : '/login?new=1'} className="btn btn-sun btn-big mt-8">{signedIn ? 'Go to your quizzes' : 'Create a teacher account'}</Link>
            <form onSubmit={join} className="mt-10 border-t-2 border-white/20 pt-6">
              <label htmlFor="landing-pin" className="label">Here to play? Enter the game PIN</label>
              <div className="flex max-w-sm gap-3">
                <input id="landing-pin" type="text" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="000000" value={pin}
                  onChange={event => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="field min-w-0 !text-ink font-display text-2xl font-extrabold tracking-[.18em] placeholder:text-ink/25" />
                <button type="submit" className="btn btn-ghost flex-none">Join</button>
              </div>
            </form>
          </div>
          <TryQuestion />
        </div>
      </div>

      <main className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <WaysToPlay />

        {latest.length > 0 && (
          <section aria-labelledby="from-library" className="pb-20">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <h2 id="from-library" className="text-4xl font-extrabold">New in the library</h2>
              <Link to="/library" className="btn">Browse all quizzes</Link>
            </div>
            <ul className="grid gap-4 md:grid-cols-2">{latest.map(quiz => <LibraryCard key={quiz.id} quiz={quiz} />)}</ul>
          </section>
        )}
      </main>

      <footer className="on-ink bg-ink text-white">
        <div className="mx-auto max-w-[1200px] px-5 py-14 sm:px-8 sm:py-20">
          <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
            <h2 className="max-w-[20ch] text-4xl font-extrabold leading-tight sm:text-5xl">Your next lesson could start with a PIN.</h2>
            <div className="flex flex-wrap gap-3">
              <Link to={signedIn ? '/dashboard' : '/login?new=1'} className="btn btn-sun btn-big">{signedIn ? 'Open your quizzes' : 'Make your first quiz'}</Link>
              <Link to="/library" className="btn btn-ghost btn-big">Browse the library</Link>
            </div>
          </div>
          <div className="mt-14 flex flex-wrap items-center justify-between gap-x-8 gap-y-5 border-t-2 border-white/20 pt-7">
            <Logo onInk />
            <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 font-semibold">
              <Link to="/play" className="underline-offset-4 hover:underline">Join a game</Link>
              <Link to="/practice" className="underline-offset-4 hover:underline">Practise mistakes</Link>
              <Link to="/library" className="underline-offset-4 hover:underline">Library</Link>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
