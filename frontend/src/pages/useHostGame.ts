import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useGameStore } from '../store/useGameStore';
import { useAuthStore } from '../store/useAuthStore';
import { connectSocket, disconnectSocket, getSocket } from '../services/socket';
import { useSyncTimer } from '../hooks/useSyncTimer';
import { useGameSocket } from '../hooks/useGameSocket';

export const useHostGame = () => {
  const { pin } = useParams<{ pin: string }>();

  const phase = useGameStore((s) => s.phase);
  const players = useGameStore((s) => s.players);
  const totalPlayers = useGameStore((s) => s.totalPlayers);
  const currentQuestion = useGameStore((s) => s.currentQuestion);
  const correctOptionIndex = useGameStore((s) => s.correctOptionIndex);
  const leaderboard = useGameStore((s) => s.leaderboard);
  const finalLeaderboard = useGameStore((s) => s.finalLeaderboard);
  const answerCount = useGameStore((s) => s.answerCount);
  const setPin = useGameStore((s) => s.setPin);
  const setIsHost = useGameStore((s) => s.setIsHost);
  const resetGame = useGameStore((s) => s.resetGame);

  const token = useAuthStore((s) => s.token);
  useGameSocket(pin, token);
  const timeRemaining = useSyncTimer();

  const [countdown, setCountdown] = useState<number | null>(null);

  useEffect(() => {
    if (!pin || !token) return;

    // Clear all stale state from any previous game before joining a new one.
    resetGame();

    setPin(pin);
    setIsHost(true);

    const socket = connectSocket();

    const join = () => {
      socket.emit('join_as_host', { pin, token });
      socket.emit('sync_time', { t0: Date.now() });
    };
    socket.on('connect', join);
    if (socket.connected) join();

    // Listen for countdown broadcast from the backend
    let timer: ReturnType<typeof setTimeout>;
    socket.on('show_countdown', ({ tDeadline }) => {
      const tick = () => {
        const secsLeft = Math.ceil((tDeadline - Date.now()) / 1000);
        if (secsLeft <= 0) {
          setCountdown(null);
        } else {
          setCountdown(secsLeft);
          timer = setTimeout(tick, 200);
        }
      };
      tick();
    });

    return () => {
      socket.off('connect', join);
      socket.off('show_countdown');
      clearTimeout(timer);
      disconnectSocket();
      resetGame();
    };
  }, [pin, token, resetGame, setPin, setIsHost]);

  // Single clean line — backend owns the countdown and game start timing
  const handleStartGame = () => {
    getSocket().emit('start_game', { pin });
  };

  return {
    pin,
    phase,
    players,
    totalPlayers,
    currentQuestion,
    correctOptionIndex,
    leaderboard,
    finalLeaderboard,
    countdown,
    answerCount,
    timeRemaining,
    handleStartGame
  };
};
