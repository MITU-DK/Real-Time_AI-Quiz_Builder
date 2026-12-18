// ─── PlayerGamePage ───────────────────────────────────────────────────────────
// Orchestrates the player side of a live quiz game.
// Reconnects to the socket, restores credentials from localStorage, then
// delegates rendering to focused sub-components based on the current game phase.

import { usePlayerGame } from './usePlayerGame';

// ─── Sub-views
import WaitingView     from '../components/player/WaitingView';
import BuzzerView      from '../components/player/BuzzerView';
import LockedView      from '../components/player/LockedView';
import ResultView      from '../components/player/ResultView';
import LeaderboardView from '../components/player/LeaderboardView';
import GameOverView    from '../components/player/GameOverView';
import ReactionBar     from '../components/player/ReactionBar';

const PlayerGamePage = () => {
  const {
    phase,
    currentQuestion,
    myAnswer,
    isLocked, pending,
    myScore,
    myNickname,
    myPlayerId,
    leaderboard,
    finalLeaderboard,
    submitAnswer,
    timeRemaining,
    wasCorrect,
    correctOptionText,
    countdown,
    teams,
    myTeamIndex,
    streakText
  } = usePlayerGame();

  if (countdown !== null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-purple-600 to-indigo-700">
        <div className="text-center animate-countdown" key={countdown}>
          <p className="text-9xl font-bold text-white font-[Outfit] drop-shadow-xl">{countdown}</p>
          <p className="text-xl text-white/70 mt-4">Get ready!</p>
        </div>
      </div>
    );
  }

  // Phase-based rendering. Reactions are offered everywhere except while the player is choosing an answer.
  let screen;
  let reactions = true;

  if (phase === 'idle' || phase === 'lobby') {
    screen = <WaitingView nickname={myNickname} teamIndex={myTeamIndex} />;
  } else if (phase === 'question' && currentQuestion) {
    if (isLocked) {
      screen = <LockedView myAnswer={myAnswer!} question={currentQuestion} />;
    } else {
      screen = <BuzzerView pending={pending} question={currentQuestion} timeRemaining={timeRemaining} onAnswer={submitAnswer} />;
      reactions = false;
    }
  } else if (phase === 'results') {
    screen = (
      <ResultView
        wasCorrect={wasCorrect}
        correctOptionText={correctOptionText}
        myScore={myScore}
        streakText={streakText}
      />
    );
  } else if (phase === 'leaderboard') {
    screen = <LeaderboardView leaderboard={leaderboard} myPlayerId={myPlayerId} teams={teams} myTeamIndex={myTeamIndex} />;
  } else if (phase === 'game_over') {
    screen = (
      <GameOverView
        finalLeaderboard={finalLeaderboard}
        myPlayerId={myPlayerId}
        myNickname={myNickname}
        myScore={myScore}
        teams={teams}
        myTeamIndex={myTeamIndex}
      />
    );
  } else {
    // Connecting fallback
    screen = (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <p className="text-slate-400 animate-pulse-slow">Connecting…</p>
      </div>
    );
    reactions = false;
  }

  return <>{screen}{reactions && <ReactionBar />}</>;
};

export default PlayerGamePage;
