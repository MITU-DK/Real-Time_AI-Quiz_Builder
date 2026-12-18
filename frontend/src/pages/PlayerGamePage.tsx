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
import HeistView       from '../components/player/HeistView';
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
    mode, heist, haul, openChest, stealFrom,
    timeRemaining,
    wasCorrect,
    correctOptionText,
    countdown,
    teams,
    myTeamIndex,
    streakText,
    explanation,
    practiceSource
  } = usePlayerGame();

  if (countdown !== null) {
    return (
      <div className="live on-ink flex items-center justify-center bg-sun !text-ink">
        <div className="animate-countdown text-center" key={countdown}>
          <p className="font-display text-[clamp(9rem,50vw,20rem)] font-extrabold leading-none">{countdown}</p>
          <p className="font-display text-2xl font-bold">Get ready</p>
        </div>
      </div>
    );
  }

  // Phase-based rendering. Reactions are offered everywhere except while the player is choosing an answer.
  let screen;
  let reactions = true;

  if (phase === 'idle' || phase === 'lobby') {
    screen = <WaitingView nickname={myNickname} teamIndex={myTeamIndex} mode={mode} />;
  } else if (phase === 'heist' && heist) {
    screen = <HeistView heist={heist} pending={pending} timeRemaining={timeRemaining} onOpen={openChest} onSteal={stealFrom} />;
    reactions = !heist.mine || heist.mine.done;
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
        explanation={explanation}
      />
    );
  } else if (phase === 'leaderboard') {
    screen = <LeaderboardView leaderboard={leaderboard} myPlayerId={myPlayerId} teams={teams} myTeamIndex={myTeamIndex} haul={haul} />;
  } else if (phase === 'game_over') {
    screen = (
      <GameOverView
        finalLeaderboard={finalLeaderboard}
        myPlayerId={myPlayerId}
        myNickname={myNickname}
        myScore={myScore}
        teams={teams}
        myTeamIndex={myTeamIndex}
        practiceSource={practiceSource}
      />
    );
  } else {
    // Connecting fallback
    screen = (
      <div className="live flex items-center justify-center">
        <p className="hint animate-pulse-slow text-xl">Connecting…</p>
      </div>
    );
    reactions = false;
  }

  return <>{screen}{reactions && <ReactionBar />}</>;
};

export default PlayerGamePage;
