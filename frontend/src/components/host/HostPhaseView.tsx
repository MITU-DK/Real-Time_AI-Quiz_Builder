// What the host sees at each phase of a live game. The host page uses it with controls; the projector view uses the
// same screens read-only (no Start button, no moving players) for a classroom display.

import LobbyView from './LobbyView';
import QuestionView from './QuestionView';
import ResultsView from './ResultsView';
import LeaderboardView from './LeaderboardView';
import GameOverView from './GameOverView';
import ReactionLayer from '../shared/ReactionLayer';
import type { useHostGame } from '../../pages/useHostGame';

type HostGame = ReturnType<typeof useHostGame>;

const HostPhaseView = ({ game, readOnly }: { game: HostGame; readOnly: boolean }) => {
  const { pin, phase, players, totalPlayers, currentQuestion, correctOptionIndex, leaderboard, finalLeaderboard, countdown,
    answerCount, timeRemaining, teamCount, assignments, teams, handleStartGame, setTeams, movePlayer } = game;

  let screen;
  if (countdown !== null) {
    screen = (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-600 to-indigo-700">
        <div className="text-center animate-countdown" key={countdown}>
          <p className="text-9xl font-bold text-white font-[Outfit] drop-shadow-xl">{countdown}</p>
          <p className="text-xl text-white/70 mt-4">Get ready!</p>
        </div>
      </div>
    );
  } else if (phase === 'idle' || phase === 'lobby') {
    screen = (
      <LobbyView pin={pin ?? ''} players={players} totalPlayers={totalPlayers} teamCount={teamCount} assignments={assignments}
        readOnly={readOnly} onStart={handleStartGame} onSetTeams={setTeams} onMovePlayer={movePlayer} />
    );
  } else if (phase === 'question' && currentQuestion) {
    screen = <QuestionView question={currentQuestion} timeRemaining={timeRemaining} answerCount={answerCount} totalPlayers={currentQuestion.playerCount} />;
  } else if (phase === 'results' && currentQuestion) {
    screen = <ResultsView question={currentQuestion} correctOptionIndex={correctOptionIndex} />;
  } else if (phase === 'leaderboard') {
    screen = <LeaderboardView leaderboard={leaderboard} teams={teams} />;
  } else if (phase === 'game_over') {
    screen = <GameOverView finalLeaderboard={finalLeaderboard} teams={teams} />;
  } else {
    screen = (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-slate-400 animate-pulse-slow">Connecting…</p>
      </div>
    );
  }
  return <>{screen}<ReactionLayer /></>;
};

export default HostPhaseView;
