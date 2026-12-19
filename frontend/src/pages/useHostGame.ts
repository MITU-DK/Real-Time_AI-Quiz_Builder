import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useGameStore } from '../store/useGameStore';
import { useAuthStore } from '../store/useAuthStore';
import { connectSocket, disconnectSocket, getSocket } from '../services/socket';
import { useSyncTimer } from '../hooks/useSyncTimer';
import { useGameSocket } from '../hooks/useGameSocket';
import { useCountdown } from '../hooks/useCountdown';

export const useHostGame = () => {
  const { pin } = useParams<{ pin: string }>();

  const phase = useGameStore((s) => s.phase);
  const players = useGameStore((s) => s.players);
  const totalPlayers = useGameStore((s) => s.totalPlayers);
  const currentQuestion = useGameStore((s) => s.currentQuestion);
  const correctOptionIndex = useGameStore((s) => s.correctOptionIndex);
  const correctAnswer = useGameStore((s) => s.correctAnswer);
  const leaderboard = useGameStore((s) => s.leaderboard);
  const finalLeaderboard = useGameStore((s) => s.finalLeaderboard);
  const answerCount = useGameStore((s) => s.answerCount);
  const teamCount = useGameStore((s) => s.teamCount);
  const assignments = useGameStore((s) => s.assignments);
  const teams = useGameStore((s) => s.teams);
  const mode = useGameStore((s) => s.mode);
  const heist = useGameStore((s) => s.heist);
  const setMode = useGameStore((s) => s.setMode);
  const setTeams = useGameStore((s) => s.setTeams);
  const movePlayer = useGameStore((s) => s.movePlayer);
  const removePlayer = useGameStore((s) => s.removePlayer);
  const closeLobby = useGameStore((s) => s.closeLobby);
  const setPin = useGameStore((s) => s.setPin);
  const setIsHost = useGameStore((s) => s.setIsHost);
  const resetGame = useGameStore((s) => s.resetGame);

  const token = useAuthStore((s) => s.token);
  useGameSocket(pin, token);
  const timeRemaining = useSyncTimer();

  const [countdownDeadline, setCountdownDeadline] = useState<number | null>(null);
  const countdown = useCountdown(countdownDeadline);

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

    // Countdown broadcast from the backend: an absolute deadline shared by every screen.
    socket.on('show_countdown', ({ tDeadline }) => setCountdownDeadline(tDeadline));

    return () => {
      socket.off('connect', join);
      socket.off('show_countdown');
      disconnectSocket();
      resetGame();
    };
  }, [pin, token, resetGame, setPin, setIsHost]);

  // Single clean line — backend owns the countdown and game start timing
  const handleStartGame = () => {
    if (pin) getSocket().emit('start_game', { pin });
  };

  return {
    pin,
    phase,
    players,
    totalPlayers,
    currentQuestion,
    correctOptionIndex,
    correctAnswer,
    leaderboard,
    finalLeaderboard,
    countdown,
    answerCount,
    timeRemaining,
    teamCount,
    assignments,
    teams,
    mode, heist, setMode,
    setTeams,
    movePlayer,
    removePlayer,
    closeLobby,
    handleStartGame
  };
};
