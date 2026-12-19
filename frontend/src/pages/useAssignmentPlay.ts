import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../services/api';
import {
  answerQuestion, clearAttemptToken, getAssignmentInfo, getAttempt, joinErrorMessage, loadAttemptToken,
  saveAttemptToken, startAttempt,
} from '../services/assignmentApi';
import { describeKey } from '../services/answers';
import type { AssignmentInfo, AttemptAnswerResult, AttemptState, PlayerAnswer } from '../types';

export type Feedback = { kind: 'right' | 'wrong' | 'late'; points: number; rightAnswer?: string | null };

// Drives one student's homework attempt. The server owns the clock: msLeft arrives with each question and only
// counts down locally for display; when it reaches zero the state is fetched again and the server moves on.
export const useAssignmentPlay = (code: string) => {
  const [info, setInfo] = useState<AssignmentInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [state, setState] = useState<AttemptState | null>(null);
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [pending, setPending] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const token = useRef<string | null>(null);
  const endsAt = useRef(0);

  const adopt = useCallback((next: AttemptState) => {
    setState(next);
    if (next.question) {
      endsAt.current = Date.now() + next.question.msLeft;
      setSecondsLeft(Math.ceil(next.question.msLeft / 1000));
    }
  }, []);

  // Look up the assignment, and resume the attempt if this browser already started one.
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        setInfo(await getAssignmentInfo(code, controller.signal));
        const saved = loadAttemptToken(code);
        if (!saved) return;
        try {
          token.current = saved;
          adopt(await getAttempt(code, saved, controller.signal));
        } catch (error) {
          if (controller.signal.aborted) return;
          // Only a refused token means there is no attempt. After any other failure the start form would begin a second one
          // and lose the first.
          if (!(error instanceof ApiError && error.status === 401)) { setInfo(null); throw error; }
          clearAttemptToken(code);
          token.current = null;
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setLoadError(error instanceof ApiError && error.status === 404
          ? 'We could not find this assignment. Check the link.' : 'Could not load the assignment. Please refresh.');
      }
    })();
    return () => controller.abort();
  }, [code, adopt]);

  const questionIndex = state?.question?.index;
  const refreshing = useRef(false);
  const sending = useRef(false);
  useEffect(() => {
    if (questionIndex === undefined) return;
    const timer = setInterval(() => {
      const left = Math.max(0, endsAt.current - Date.now());
      setSecondsLeft(Math.ceil(left / 1000));
      // An answer on its way brings the next question itself, and may still be in time.
      if (left === 0 && !refreshing.current && !sending.current && token.current) {
        refreshing.current = true;
        getAttempt(code, token.current).then(next => { setFeedback({ kind: 'late', points: 0 }); adopt(next); })
          .catch(() => undefined).finally(() => { refreshing.current = false; });
      }
    }, 200);
    return () => clearInterval(timer);
  }, [code, questionIndex, adopt]);

  const start = async (nickname: string) => {
    setFormError('');
    setPending(true);
    try {
      const started = await startAttempt(code, nickname);
      token.current = started.attemptToken;
      saveAttemptToken(code, started.attemptToken);
      adopt(started.state);
    } catch (error) {
      setFormError(joinErrorMessage(error));
    } finally {
      setPending(false);
    }
  };

  const answer = async (given: PlayerAnswer) => {
    if (!state?.question || !token.current || pending) return;
    const { question } = state;
    sending.current = true;
    setPending(true);
    setFormError('');
    try {
      const result: AttemptAnswerResult = await answerQuestion(code, token.current, question.index, given);
      if (result.status === 'accepted') {
        setFeedback({ kind: result.correct ? 'right' : 'wrong', points: result.pointsAwarded ?? 0,
          rightAnswer: describeKey(question.type, question.options, result.correctOptionIndex ?? null, result.correctAnswer ?? null) });
      } else if (result.status === 'late') {
        setFeedback({ kind: 'late', points: 0 });
      }
      adopt(result.state);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Could not send your answer. Please try again.');
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  // The feedback banner disappears on its own; the next question's timer is already running.
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);

  return { info, loadError, state, formError, feedback, pending, secondsLeft, start, answer };
};
