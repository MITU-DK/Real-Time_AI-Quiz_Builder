import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useGameStore } from '../store/useGameStore';
import { connectSocket, disconnectSocket } from '../services/socket';
import { useSyncTimer } from '../hooks/useSyncTimer';
import { useGameSocket } from '../hooks/useGameSocket';

export const usePlayerGame = () => {
  const { pin } = useParams<{ pin: string }>();

  const navigate = useNavigate();
  const phase = useGameStore((s) => s.phase);
  const currentQuestion = useGameStore((s) => s.currentQuestion);
  const myAnswer = useGameStore((s) => s.myAnswer);
  const pending = useGameStore(s => s.pending);
  const isLocked = useGameStore((s) => s.isLocked);
  const correctOptionIndex = useGameStore((s) => s.correctOptionIndex);
  const myScore = useGameStore((s) => s.myScore);
  const myNickname = useGameStore((s) => s.myNickname);
  const myPlayerId = useGameStore((s) => s.myPlayerId);
  const leaderboard = useGameStore((s) => s.leaderboard);
  const finalLeaderboard = useGameStore((s) => s.finalLeaderboard);
  const submitAnswer = useGameStore((s) => s.submitAnswer);
  const setPin = useGameStore((s) => s.setPin);
  const setMyPlayer = useGameStore((s) => s.setMyPlayer);
  const setPhase = useGameStore((s) => s.setPhase);

  const [countdown, setCountdown] = useState<number | null>(null);

  // Registers all socket listeners, removes them on unmount
  useGameSocket(pin);

  const timeRemaining = useSyncTimer();

  // Connect socket and restore credentials on mount
  useEffect(() => {
    if (!pin) return;

    setPin(pin);

    const stored = sessionStorage.getItem(`player:${pin}`);
    if (!stored) {
      navigate('/play', { replace: true });
      return;
    }
    let identity;
    try { identity = JSON.parse(stored); } catch { /* Invalid saved session. */ }
    if (!Number.isSafeInteger(identity?.playerId) || typeof identity.nickname !== 'string' ||
        typeof identity.resumeToken !== 'string' || identity.pin !== pin) {
      sessionStorage.removeItem(`player:${pin}`);
      navigate('/play', { replace: true });
      return;
    }
    const { playerId, nickname, resumeToken } = identity;
    setMyPlayer(playerId, nickname);

    const socket = connectSocket();
    const rejoin = () => socket.emit('rejoin_room', { playerId, pin, resumeToken });
    socket.on('connect', rejoin);
    if (socket.connected) rejoin();

    // Listen for countdown — tDeadline comes from the backend so all phones are perfectly in sync
    let tickTimer: ReturnType<typeof setTimeout>;
    socket.on('show_countdown', ({ tDeadline }) => {
      const tick = () => {
        const secsLeft = Math.ceil((tDeadline - Date.now()) / 1000);
        if (secsLeft <= 0) {
          setCountdown(null);
        } else {
          setCountdown(secsLeft);
          tickTimer = setTimeout(tick, 200); // re-check every 200ms so a lagging phone self-corrects instantly
        }
      };
      tick(); // run once immediately so the number appears without a 200ms delay
    });

    // NTP clock sync
    socket.emit('sync_time', { t0: Date.now() });

    setPhase('lobby');

    return () => {
      socket.off('connect', rejoin);
      socket.off('show_countdown');
      clearTimeout(tickTimer);
      disconnectSocket();
      useGameStore.getState().resetGame();
    };
  }, [pin, navigate, setPin, setMyPlayer, setPhase]);

  const wasCorrect = myAnswer === correctOptionIndex;
  const correctOptionText =
    correctOptionIndex !== null && currentQuestion ? currentQuestion.options[correctOptionIndex] : null;

  return {
    pin,
    phase,
    currentQuestion,
    myAnswer,
    isLocked, pending,
    correctOptionIndex,
    myScore,
    myNickname,
    myPlayerId,
    leaderboard,
    finalLeaderboard,
    submitAnswer,
    timeRemaining,
    wasCorrect,
    correctOptionText,
    countdown
  };
};
