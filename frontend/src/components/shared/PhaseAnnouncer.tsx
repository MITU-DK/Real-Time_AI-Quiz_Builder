import { useGameStore } from '../../store/useGameStore';

// One polite live region for the whole game. The text changes only when the phase (or question) does,
// so a screen reader announces each transition once instead of re-reading the timer or scoreboard.
const PhaseAnnouncer = () => {
  const phase = useGameStore((s) => s.phase);
  const questionIndex = useGameStore((s) => s.currentQuestion?.questionIndex);

  const message =
    phase === 'lobby' ? 'Waiting in the lobby.' :
    phase === 'countdown' ? 'The game is about to start.' :
    phase === 'question' ? `Question ${(questionIndex ?? 0) + 1} has started.` :
    phase === 'results' ? 'Time is up. Showing the correct answer.' :
    phase === 'heist' ? 'The heist has started.' :
    phase === 'leaderboard' ? 'Showing the leaderboard.' :
    phase === 'game_over' ? 'The game is over. Final standings are shown.' : '';

  return <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{message}</div>;
};

export default PhaseAnnouncer;
