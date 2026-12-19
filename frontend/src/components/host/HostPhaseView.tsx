// What the host sees at each phase of a live game. The host page uses it with controls; the projector view uses the
// same screens read-only (no Start button, no moving players) for a classroom display.

import LobbyView from './LobbyView';
import QuestionView from './QuestionView';
import ResultsView from './ResultsView';
import HeistView from './HeistView';
import LeaderboardView from './LeaderboardView';
import GameOverView from './GameOverView';
import ReactionLayer from '../shared/ReactionLayer';
import PlayersPanel from './PlayersPanel';
import type { useHostGame } from '../../pages/useHostGame';

type HostGame = ReturnType<typeof useHostGame>;

const HostPhaseView = ({ game, readOnly }: { game: HostGame; readOnly: boolean }) => {
  const { pin, phase, players, totalPlayers, currentQuestion, correctOptionIndex, correctAnswer, leaderboard, finalLeaderboard, countdown,
    answerCount, timeRemaining, teamCount, assignments, teams, mode, heist, setMode, handleStartGame, setTeams, movePlayer, removePlayer, closeLobby } = game;

  let screen;
  if (countdown !== null) {
    screen = (
      <div className="live on-ink flex items-center justify-center bg-sun !text-ink">
        <div className="animate-countdown text-center" key={countdown}>
          <p className="font-display text-[clamp(10rem,40vw,26rem)] font-extrabold leading-none">{countdown}</p>
          <p className="font-display text-3xl font-bold">Get ready</p>
        </div>
      </div>
    );
  } else if (phase === 'idle' || phase === 'lobby') {
    screen = (
      <LobbyView pin={pin ?? ''} players={players} totalPlayers={totalPlayers} teamCount={teamCount} assignments={assignments}
        readOnly={readOnly} mode={mode} onSetMode={setMode} onStart={handleStartGame} onSetTeams={setTeams} onMovePlayer={movePlayer} onRemovePlayer={removePlayer} onClose={closeLobby} />
    );
  } else if (phase === 'question' && currentQuestion) {
    screen = <QuestionView question={currentQuestion} timeRemaining={timeRemaining} answerCount={answerCount} totalPlayers={currentQuestion.playerCount} />;
  } else if (phase === 'heist' && heist) {
    screen = <HeistView heist={heist} timeRemaining={timeRemaining} />;
  } else if (phase === 'results' && currentQuestion) {
    screen = <ResultsView question={currentQuestion} correctOptionIndex={correctOptionIndex} correctAnswer={correctAnswer} />;
  } else if (phase === 'leaderboard') {
    screen = <LeaderboardView leaderboard={leaderboard} teams={teams} />;
  } else if (phase === 'game_over') {
    screen = <GameOverView finalLeaderboard={finalLeaderboard} teams={teams} />;
  } else {
    screen = (
      <div className="live flex items-center justify-center">
        <p className="hint animate-pulse-slow text-xl">Connecting…</p>
      </div>
    );
  }
  // During the game the host can still remove someone; the projector never shows this.
  const playing = !readOnly && countdown === null && ['question', 'heist', 'results', 'leaderboard'].includes(phase);
  return <>{screen}{playing && <PlayersPanel players={players} onRemove={removePlayer} />}<ReactionLayer /></>;
};

export default HostPhaseView;
