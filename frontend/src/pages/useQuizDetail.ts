import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { errorMessage, getQuizById, updateQuiz } from '../services/api';
import type { QuizInput } from '../services/api';
import type { Quiz } from '../types';

type Loaded = { id: string; quiz: Quiz | null; error: string };

export const useQuizDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!id) return;
    // Switching quizzes aborts the previous request, so a slow earlier response can never replace the current one.
    const controller = new AbortController();
    getQuizById(Number(id), controller.signal)
      .then((quiz) => setLoaded({ id, quiz, error: '' }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLoaded({ id, quiz: null, error: errorMessage(err, 'Failed to load quiz.') });
      });
    return () => controller.abort();
  }, [id]);

  // State belongs to one quiz ID. A result for another ID counts as "still loading".
  const current = loaded?.id === id ? loaded : null;

  // A failed save keeps the editor open with the host's changes in place, so they can retry.
  const saveEdits = async (edited: QuizInput) => {
    if (!id || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const quiz = await updateQuiz(Number(id), edited);
      setLoaded({ id, quiz, error: '' });
      setEditing(false);
    } catch (err) {
      setSaveError(errorMessage(err, 'Could not save your changes.'));
    } finally {
      setSaving(false);
    }
  };

  const setPublishedAt = (published_at: string | null) =>
    setLoaded(now => (now?.quiz ? { ...now, quiz: { ...now.quiz, published_at } } : now));

  return {
    setPublishedAt,
    quiz: current?.quiz ?? null,
    loading: !!id && !current,
    error: id ? current?.error ?? '' : 'Quiz not found.',
    goBack: () => navigate('/dashboard'),
    editing, setEditing, saving, saveError, saveEdits,
  };
};
