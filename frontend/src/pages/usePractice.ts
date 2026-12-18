import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError, errorMessage } from '../services/api';
import { describeKey } from '../services/answers';
import { answerPractice, clearPracticeToken, deletePractice, getPractice, loadPracticeToken, savePracticeToken, tokenInLink } from '../services/practice';
import type { PlayerAnswer, PracticeCard, PracticeState } from '../types';

export type Reveal = { card: PracticeCard; correct: boolean; rightAnswer: string | null; explanation: string | null; nextDay: string | null; after: PracticeState };

export function usePractice() {
  const location = useLocation();
  const navigate = useNavigate();
  const linked = tokenInLink(location.hash);
  const [token, setToken] = useState(loadPracticeToken);
  const [state, setState] = useState<PracticeState | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // A personal link opens its list. If this device already has another one, the student chooses (see choose).
  const choosing = linked !== null && token !== null && linked !== token;
  const active = choosing ? null : linked ?? token;

  const forget = useCallback(() => { clearPracticeToken(); setToken(null); setState(null); setReveal(null); }, []);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    getPractice(active, controller.signal)
      .then(next => {
        savePracticeToken(active);
        setToken(active);
        setState(next);
        if (linked) navigate('/practice', { replace: true }); // the token does not stay in the address bar
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 404) {
          if (loadPracticeToken() === active) forget();
          else setToken(loadPracticeToken()); // the link was no good: back to this device's own list
          if (linked) navigate('/practice', { replace: true });
        }
        setError(errorMessage(failure, 'Could not load your practice list.'));
      });
    return () => controller.abort();
  }, [active, attempt, linked, navigate, forget]);

  // A page left open overnight asks again when the student comes back to it.
  useEffect(() => {
    const onReturn = () => { if (document.visibilityState === 'visible') { setError(''); setAttempt(n => n + 1); } };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, []);

  const answer = async (given: PlayerAnswer) => {
    if (!active || !state?.card || pending) return;
    const { card } = state;
    setPending(true);
    setError('');
    try {
      const result = await answerPractice(active, card.id, given);
      if (result.status === 'accepted') {
        setReveal({ card, correct: result.correct, explanation: result.explanation, nextDay: result.nextDay, after: result.state,
          rightAnswer: describeKey(card.type, card.options, result.correctOptionIndex, result.correctAnswer) });
      }
      setState(result.state);
    } catch (failure) {
      setError(errorMessage(failure, 'Could not send your answer. Try again.'));
    } finally {
      setPending(false);
    }
  };

  const remove = async () => {
    if (!active) return;
    setPending(true);
    try {
      await deletePractice(active);
      forget();
      setError('');
    } catch (failure) {
      setError(errorMessage(failure, 'Could not delete your list. Try again.'));
    } finally {
      setPending(false);
    }
  };

  return {
    token: active, state, reveal, error, pending, choosing, answer, remove,
    next: () => setReveal(null),
    retry: () => { setError(''); setAttempt(n => n + 1); },
    choose: (useLink: boolean) => { if (useLink) { setState(null); setToken(linked); } else navigate('/practice', { replace: true }); },
  };
}
