import { useEffect, useState, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useGameStore } from '../store/useGameStore';
import { connectSocket, disconnectSocket } from '../services/socket';
import { useSyncTimer } from '../hooks/useSyncTimer';
import { useGameSocket } from '../hooks/useGameSocket';
import { useCountdown } from '../hooks/useCountdown';
import { streakMessage } from '../services/liveExtras';
import { describeKey } from '../services/answers';
import { explanationText } from '../services/explanation';

export const usePlayerGame = () => {
  const { pin } = useParams<{ pin: string }>();

  const navigate = useNavigate();
  const phase = useGameStore((s) => s.phase);
  const currentQuestion = useGameStore((s) => s.currentQuestion);
  const myAnswer = useGameStore((s) => s.myAnswer);
  const pending = useGameStore(s => s.pending);
  const isLocked = useGameStore((s) => s.isLocked);
  const correctOptionIndex = useGameStore((s) => s.correctOptionIndex);
  const correctAnswer = useGameStore((s) => s.correctAnswer);
  const explanation = explanationText(useGameStore((s) => s.explanation));
  const myScore = useGameStore((s) => s.myScore);
  const myNickname = useGameStore((s) => s.myNickname);
  const myPlayerId = useGameStore((s) => s.myPlayerId);
  const leaderboard = useGameStore((s) => s.leaderboard);
  const finalLeaderboard = useGameStore((s) => s.finalLeaderboard);
  const mode = useGameStore((s) => s.mode);
  const heist = useGameStore((s) => s.heist);
  const haul = useGameStore((s) => s.haul);
  const openChest = useGameStore((s) => s.openChest);
  const stealFrom = useGameStore((s) => s.stealFrom);
  const submitAnswer = useGameStore((s) => s.submitAnswer);
  const teamCount = useGameStore((s) => s.teamCount);
  const assignments = useGameStore((s) => s.assignments);
  const teams = useGameStore((s) => s.teams);
  const setPin = useGameStore((s) => s.setPin);
  const setMyPlayer = useGameStore((s) => s.setMyPlayer);
  const setPhase = useGameStore((s) => s.setPhase);

  const [countdownDeadline, setCountdownDeadline] = useState<number | null>(null);
  const countdown = useCountdown(countdownDeadline);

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
    // The clock is measured only now: a message sent before the connection is open waits in a queue, and the time it waited
    // would count as clock difference. From far away that closed every question too early.
    const rejoin = () => {
      socket.emit('rejoin_room', { playerId, pin, resumeToken });
      socket.emit('sync_time', { t0: Date.now() });
    };
    socket.on('connect', rejoin);
    if (socket.connected) rejoin();

    // The deadline comes from the backend, so every phone counts down to the same moment.
    socket.on('show_countdown', ({ tDeadline }) => setCountdownDeadline(tDeadline));

    // The host closed the lobby before starting: there is no game to wait for any more.
    socket.on('game_closed', () => {
      sessionStorage.removeItem(`player:${pin}`);
      navigate('/play', { replace: true, state: { notice: 'The host closed this game.' } });
    });

    // The host removed this player. The credential is kept for the whole browser, so joining this game again from any tab
    // of it is refused. The server checks removal per game, so a later game that gets the same PIN is not affected.
    socket.on('removed_from_game', () => {
      try { localStorage.setItem(`removed:${pin}`, resumeToken); } catch { /* storage may be off; the tab still has it */ }
      navigate('/play', { replace: true, state: { notice: 'The host removed you from this game.' } });
    });

    setPhase('lobby');

    return () => {
      socket.off('connect', rejoin);
      socket.off('show_countdown');
      socket.off('removed_from_game');
      socket.off('game_closed');
      disconnectSocket();
      useGameStore.getState().resetGame();
    };
  }, [pin, navigate, setPin, setMyPlayer, setPhase]);

  const wasCorrect = useGameStore((s) => s.myCorrect);
  const correctOptionText = currentQuestion
    ? describeKey(currentQuestion.type, currentQuestion.options, correctOptionIndex, correctAnswer) : null;

  // This player's team (null when teams are off or not placed yet) and their streak line after a round.
  const myTeamIndex = myPlayerId !== null && teamCount > 0 ? assignments[myPlayerId] ?? null : null;
  const myEntry = leaderboard.find(entry => entry.playerId === myPlayerId);
  const streakText = streakMessage(myEntry?.streak, myEntry?.bonus);

  // What the practice list needs to find this player's mistakes once the game is over.
  const practiceSource = useMemo(() => {
    if (phase !== 'game_over' || !pin) return null;
    try {
      const { resumeToken } = JSON.parse(sessionStorage.getItem(`player:${pin}`) ?? '{}') as { resumeToken?: unknown };
      return typeof resumeToken === 'string' ? { from: 'game' as const, code: pin, token: resumeToken } : null;
    } catch { return null; }
  }, [phase, pin]);

  return {
    practiceSource,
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
    mode, heist, haul, openChest, stealFrom,
    timeRemaining,
    wasCorrect,
    correctOptionText,
    countdown,
    teams,
    myTeamIndex,
    streakText,
    explanation
  };
};
