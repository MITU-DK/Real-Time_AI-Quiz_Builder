import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorMessage, getMyQuizzes, startGeneration, getJob, saveQuiz, hostGame, deleteQuiz, listSessions } from '../services/api';
import { useAuthStore } from '../store/useAuthStore';
import { waitForDraft } from '../services/generation';
import type { Quiz, QuizDraft, SessionSummary } from '../types';

export const useDashboard = () => {
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sessionsCursor, setSessionsCursor] = useState<number | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generationStatus, setGenerationStatus] = useState<'idle' | 'queued' | 'running' | 'failed'>('idle');
  const [draft, setDraft] = useState<QuizDraft | null>(null);
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('easy');
  const [numQuestions, setNumQuestions] = useState(5);
  const [showGenerator, setShowGenerator] = useState(false);
  const [error, setError] = useState('');
  const [resultsPin, setResultsPin] = useState('');
  const [hostingQuizId, setHostingQuizId] = useState<number | null>(null);
  // A ref, not state, closes the gap between two clicks inside one render: the second click sees the lock immediately.
  const hostingLock = useRef(false);
  // Aborted when the page unmounts, so a generation poll stops instead of updating a page that is gone.
  const leaving = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, []);

  const user = useAuthStore((s) => s.user);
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

  const handleGenerate = async () => {
    if (!topic.trim()) return;
    setGenerating(true);
    setGenerationStatus('queued');
    setError('');

    try {
      setDraft(await waitForDraft(
        () => startGeneration(topic, difficulty, numQuestions), getJob,
        { onStatus: setGenerationStatus, signal: leaving.current.signal }));
      setGenerationStatus('idle');
    } catch (err) {
      if (leaving.current.signal.aborted) return;
      setGenerationStatus('failed');
      setError(errorMessage(err, 'Could not generate a quiz.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async (reviewed: QuizDraft) => {
    setGenerating(true);
    setError('');
    try {
      const questions = reviewed.questions.map(q => ({
        ...q, time_limit_seconds: reviewed.time_limit_seconds, points: reviewed.points,
      }));
      const response = await saveQuiz(reviewed.quiz_title, topic, reviewed.quiz_difficulty, questions);
      setDraft(null);
      setQuizzes((prev) => [response.quiz, ...prev]);
      setTotal((count) => count + 1);
      setShowGenerator(false);
      setTopic('');
    } catch (err) {
      setError(errorMessage(err, 'Could not save the quiz.'));
    } finally {
      setGenerating(false);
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

  const handleViewResults = (e: React.FormEvent) => {
    e.preventDefault();
    const pin = resultsPin.trim();
    if (/^\d{6}$/.test(pin)) navigate(`/results/${pin}`);
    else setError('Enter the six-digit game PIN.');
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return {
    quizzes,
    loading,
    generating, generationStatus,
    topic,
    setTopic,
    difficulty,
    setDifficulty,
    numQuestions,
    setNumQuestions,
    showGenerator,
    setShowGenerator,
    error,
    setError,
    user,
    handleGenerate, draft, handleSave,
    handleHost,
    handleDelete,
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
