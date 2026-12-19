import { useState, useEffect, useReducer, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorMessage, getUsage, type AiUsage, getMyQuizzes, startGeneration, startMaterialGeneration, getJob, saveQuiz, hostGame, deleteQuiz, duplicateQuiz, listSessions } from '../services/api';
import { useAuthStore } from '../store/useAuthStore';
import { waitForDraft } from '../services/generation';
import { checkMaterialInput } from '../services/material';
import { clearDraft, generatorReducer, initialGenerator, loadDraft, saveDraft } from '../services/generator';
import type { Quiz, QuizDraft, SessionSummary } from '../types';

export const useDashboard = () => {
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sessionsCursor, setSessionsCursor] = useState<number | null>(null);
  const [gen, dispatch] = useReducer(generatorReducer, initialGenerator);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [resultsPin, setResultsPin] = useState('');
  const [usage, setUsage] = useState<AiUsage | null>(null);
  const [hostingQuizId, setHostingQuizId] = useState<number | null>(null);
  // A ref, not state, closes the gap between two clicks inside one render: the second click sees the lock immediately.
  const hostingLock = useRef(false);
  const duplicating = useRef(false);
  // Each generation gets a number and its own abort controller. Cancel, Discard and leaving the page abort the poll, and
  // a result that arrives for an older number is ignored, so a discarded draft can never come back.
  const run = useRef(0);
  const polling = useRef<AbortController | null>(null);
  useEffect(() => () => { run.current += 1; polling.current?.abort(); }, []);
  const stopPolling = () => { run.current += 1; polling.current?.abort(); polling.current = null; };

  const user = useAuthStore((s) => s.user);
  const userId = user?.id;
  // An unsaved draft survives a refresh (it cost an AI call) and is kept per user and per tab.
  useEffect(() => {
    if (userId === undefined) return;
    const saved = loadDraft(sessionStorage, userId);
    if (saved) dispatch({ type: 'restore', draft: saved.draft, topic: saved.topic });
  }, [userId]);
  useEffect(() => {
    if (userId === undefined) return;
    if (gen.draft) saveDraft(sessionStorage, userId, { draft: gen.draft, topic: gen.topic });
    else clearDraft(sessionStorage, userId);
  }, [userId, gen.draft, gen.topic]);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    getMyQuizzes()
      .then((data) => {
        if (cancelled) return;
        setQuizzes(data.quizzes);
        setTotal(data.total);
        setNextCursor(data.nextCursor);
      })
      .catch((err: unknown) => { if (!cancelled) setError(errorMessage(err, 'Could not load your quizzes.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    // Recent games are secondary: a failure here must not hide the quiz library.
    listSessions()
      .then((data) => { if (!cancelled) { setSessions(data.sessions); setSessionsCursor(data.nextCursor); } })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const loadMoreQuizzes = async () => {
    if (loadingMore || nextCursor === null) return;
    setLoadingMore(true);
    try {
      const data = await getMyQuizzes(nextCursor);
      setQuizzes((prev) => [...prev, ...data.quizzes.filter((quiz) => !prev.some((p) => p.id === quiz.id))]);
      setTotal(data.total);
      setNextCursor(data.nextCursor);
    } catch (err) {
      setError(errorMessage(err, 'Could not load more quizzes.'));
    } finally {
      setLoadingMore(false);
    }
  };

  const loadMoreSessions = async () => {
    if (sessionsCursor === null) return;
    try {
      const data = await listSessions(sessionsCursor);
      setSessions((prev) => [...prev, ...data.sessions]);
      setSessionsCursor(data.nextCursor);
    } catch (err) {
      setError(errorMessage(err, 'Could not load more games.'));
    }
  };

  // Only a hint on screen: the server decides. Asked again after every generation, which is when it changes.
  const refreshUsage = () => { getUsage().then(setUsage).catch(() => undefined); };
  useEffect(refreshUsage, []);

  const handleGenerate = async () => {
    if (gen.status === 'queued' || gen.status === 'running') return;
    if (gen.source === 'topic' && !gen.topic.trim()) return;
    if (gen.source === 'material') {
      const problem = checkMaterialInput({ file: gen.materialFile ?? undefined, text: gen.materialText });
      if (problem) { dispatch({ type: 'failed', message: problem }); return; }
    }
    stopPolling();
    const mine = run.current;
    const controller = new AbortController();
    polling.current = controller;
    dispatch({ type: 'started' });
    try {
      const draft = await waitForDraft(
        () => gen.source === 'material'
          ? startMaterialGeneration(gen.materialFile ? { file: gen.materialFile } : { text: gen.materialText }, gen.difficulty, gen.numQuestions)
          : startGeneration(gen.topic, gen.difficulty, gen.numQuestions),
        getJob,
        { onStatus: (status) => { if (run.current === mine) dispatch({ type: 'status', status }); }, signal: controller.signal });
      dispatch({ type: 'generated', draft, run: mine, currentRun: run.current });
    } catch (err) {
      if (run.current !== mine || controller.signal.aborted) return;
      dispatch({ type: 'failed', message: errorMessage(err, 'Could not generate a quiz.') });
    } finally {
      refreshUsage();
    }
  };

  // Every edit the host makes in the review form is kept, so closing the panel and coming back loses nothing.
  const editDraft = (draft: QuizDraft) => dispatch({ type: 'edit', draft });
  const cancelGeneration = () => { stopPolling(); dispatch({ type: 'cancel' }); };
  const discardDraft = () => { stopPolling(); dispatch({ type: 'discard' }); setError(''); };
  const openGenerator = () => { setError(''); dispatch({ type: 'open' }); };
  const closeGenerator = () => { setError(''); dispatch({ type: 'close' }); };

  const handleSave = async (reviewed: QuizDraft) => {
    setSaving(true);
    setError('');
    try {
      // A quiz made from material has no topic, so its title stands in for it.
      const response = await saveQuiz({
        title: reviewed.quiz_title, topic: gen.topic.trim() || reviewed.quiz_title, difficulty: reviewed.quiz_difficulty, questions: reviewed.questions,
      });
      stopPolling();
      dispatch({ type: 'saved' });
      setQuizzes((prev) => [response.quiz, ...prev]);
      setTotal((count) => count + 1);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the quiz.'));
    } finally {
      setSaving(false);
    }
  };

  // One click creates one lobby. The lock holds until the request fails; on success the page navigates away.
  const handleHost = async (quizId: number) => {
    if (hostingLock.current) return;
    hostingLock.current = true;
    setHostingQuizId(quizId);
    try {
      const data = await hostGame(quizId);
      navigate(`/host/${data.pin}`);
    } catch (err) {
      hostingLock.current = false;
      setHostingQuizId(null);
      setError(errorMessage(err, 'Could not start a game.'));
    }
  };

  const handleViewQuiz = (quizId: number) => {
    navigate(`/quiz/${quizId}`);
  };

  const handleDelete = async (quizId: number) => {
    try {
      await deleteQuiz(quizId);
      setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
      setTotal((count) => Math.max(0, count - 1));
    } catch (err) {
      setError(errorMessage(err, 'Could not archive the quiz.'));
    }
  };

  // The copy opens straight away, because making one is almost always the first step of changing it.
  const handleDuplicate = async (quizId: number) => {
    if (duplicating.current) return;
    duplicating.current = true;
    try {
      navigate(`/quiz/${(await duplicateQuiz(quizId)).quiz.id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not duplicate the quiz.'));
    } finally {
      duplicating.current = false;
    }
  };

  const handleViewResults = (e: React.FormEvent) => {
    e.preventDefault();
    const pin = resultsPin.trim();
    if (/^\d{6}$/.test(pin)) navigate(`/results/${pin}`);
    else setError('Enter the six-digit game PIN.');
  };

  const handleLogout = () => {
    logout(); // the protected route then shows the sign-in page
  };

  return {
    quizzes,
    loading,
    gen, dispatch, saving,
    generating: gen.status === 'queued' || gen.status === 'running',
    generationStatus: gen.status,
    quizzesLeft: usage ? Math.max(0, usage.quiz.limit - usage.quiz.used) : null, quizLimit: usage?.quiz.limit ?? null,
    handleGenerate, cancelGeneration, discardDraft, editDraft, openGenerator, closeGenerator,
    // One banner for everything that can go wrong on this page, including a failed generation.
    error: error || gen.error,
    setError: (message: string) => { setError(message); if (!message) dispatch({ type: 'dismiss' }); },
    user,
    handleSave,
    handleHost,
    handleDelete,
    handleDuplicate,
    handleWrite: () => navigate('/quiz/new'),
    hasUnfinishedQuiz: userId !== undefined && loadDraft(sessionStorage, userId, 'new') !== null,
    handleViewQuiz,
    handleLogout,
    resultsPin,
    setResultsPin,
    handleViewResults,
    hostingQuizId,
    total, hasMoreQuizzes: nextCursor !== null, loadingMore, loadMoreQuizzes,
    sessions, hasMoreSessions: sessionsCursor !== null, loadMoreSessions,
    handleOpenSession: (session: SessionSummary) =>
      navigate(session.status === 'game_finished' ? `/results/${session.pin}` : `/host/${session.pin}`),
  };
};
