import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { errorMessage, getLibrary } from '../services/api';
import { addPage } from '../services/library';
import type { LibraryPage } from '../types';

const TYPING_PAUSE_MS = 300;
type Loaded = { key: string; page: LibraryPage; error: string };
const EMPTY: LibraryPage = { quizzes: [], nextCursor: null };

// The search lives in the address, so a result can be shared and the back button returns to it.
export function useLibrary() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const difficulty = params.get('difficulty') ?? '';
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [more, setMore] = useState<{ key: string; busy: boolean; error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([q.trim(), difficulty, attempt]);

  useEffect(() => {
    const [search, level] = JSON.parse(key) as [string, string];
    const controller = new AbortController();
    const timer = setTimeout(() => {
      getLibrary({ q: search, difficulty: level }, null, controller.signal)
        .then(page => setLoaded({ key, page, error: '' }))
        .catch((error: unknown) => {
          if (!controller.signal.aborted) setLoaded({ key, page: EMPTY, error: errorMessage(error, 'Could not load the library.') });
        });
    }, search ? TYPING_PAUSE_MS : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key]);

  const set = (name: 'q' | 'difficulty', value: string) =>
    setParams(now => { const next = new URLSearchParams(now); if (value) next.set(name, value); else next.delete(name); return next; }, { replace: name === 'q' });

  const current = loaded?.key === key ? loaded : null;
  const loadMore = async () => {
    if (!current?.page.nextCursor || (more?.key === key && more.busy)) return;
    setMore({ key, busy: true, error: '' });
    try {
      const next = await getLibrary({ q: q.trim(), difficulty }, current.page.nextCursor);
      setLoaded(now => (now?.key === key ? { ...now, page: addPage(now.page, next) } : now));
      setMore(now => (now?.key === key ? null : now));
    } catch (error) {
      setMore(now => (now?.key === key ? { key, busy: false, error: errorMessage(error, 'Could not load more quizzes.') } : now));
    }
  };

  return {
    q, difficulty, setQ: (value: string) => set('q', value), setDifficulty: (value: string) => set('difficulty', value),
    clear: () => setParams({}), retry: () => setAttempt(n => n + 1),
    quizzes: (current ?? loaded)?.page.quizzes ?? [],          // while a new search loads, the previous results stay
    searching: !current, error: current?.error ?? '', hasMore: !!current?.page.nextCursor,
    loadMore, loadingMore: more?.key === key && more.busy, moreError: more?.key === key ? more.error : '',
  };
}
