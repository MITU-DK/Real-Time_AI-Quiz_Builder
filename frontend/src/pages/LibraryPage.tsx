import { Search } from 'lucide-react';
import LibraryCard from '../components/shared/LibraryCard';
import PublicHeader from '../components/shared/PublicHeader';
import { useLibrary } from './useLibrary';

const LEVELS = [['', 'All'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']];

export default function LibraryPage() {
  const { q, difficulty, setQ, setDifficulty, clear, retry, quizzes, searching, error, hasMore, loadMore, loadingMore, moreError } = useLibrary();
  const filtered = q.trim() !== '' || difficulty !== '';
  const status = searching ? 'Searching…' : error ? '' : quizzes.length ? `Showing ${quizzes.length}${hasMore ? ' and more' : ''}` : '';

  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto max-w-[1200px] px-5 py-10 sm:px-8">
        <h1 className="text-5xl font-extrabold">Quiz library</h1>
        <p className="hint mt-2 max-w-[60ch] text-lg">Quizzes that teachers have published. Copy one into your account to see its answers, change it and host it.</p>

        <div role="search" className="mt-8 flex flex-col gap-4 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search size={20} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" />
            <input type="search" aria-label="Search the library" placeholder="Search by title or topic" maxLength={100} autoComplete="off"
              value={q} onChange={event => setQ(event.target.value)} className="field !py-3.5 !pl-12 text-lg" />
          </div>
          <div role="group" aria-label="Difficulty" className="flex gap-2">
            {LEVELS.map(([value, name]) => (
              <button key={name} type="button" aria-pressed={difficulty === value} onClick={() => setDifficulty(value)}
                className={`btn btn-quiet flex-1 ${difficulty === value ? '!border-ink !bg-ink !text-white' : ''}`}>{name}</button>
            ))}
          </div>
        </div>

        <p role="status" className="hint mb-3 mt-6 min-h-6">{status}</p>
        {error && !searching && (
          <div role="alert" className="flex flex-wrap items-center gap-4 rounded-2xl border-2 border-bad bg-[#ffe9ec] p-4 font-semibold text-bad">
            <span className="flex-1">{error}</span><button onClick={retry} className="btn">Try again</button>
          </div>
        )}
        {!searching && !error && !quizzes.length && (
          <div className="panel p-8 sm:p-10">
            <h2 className="text-3xl font-extrabold">{filtered ? 'No quiz matches that' : 'The library is empty'}</h2>
            <p className="hint mt-2 max-w-[56ch] text-lg">{filtered ? 'Try fewer words, or only the start of a word.' : 'Be the first: open one of your quizzes and publish it.'}</p>
            {filtered && <button onClick={clear} className="btn mt-5">Show all quizzes</button>}
          </div>
        )}
        <ul aria-label="Quizzes" aria-busy={searching} className={`grid gap-4 md:grid-cols-2 ${searching ? 'opacity-60' : ''}`}>
          {quizzes.map(quiz => <LibraryCard key={quiz.id} quiz={quiz} />)}
        </ul>
        {moreError && <p role="alert" className="mt-6 text-center font-semibold text-bad">{moreError}</p>}
        {hasMore && <div className="mt-8 text-center"><button onClick={() => void loadMore()} disabled={loadingMore} className="btn">{loadingMore ? 'Loading…' : 'Load more'}</button></div>}
      </main>
    </div>
  );
}
