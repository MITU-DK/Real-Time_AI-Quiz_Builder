import { Namespace, Socket } from 'socket.io';
import {
  ServerToClientEvents,
  ClientToServerEvents,
  SocketData,
} from '../../types';
import { handleStartGame } from './startGame';
import { handleSubmitAnswer } from './submitAnswer';
import { advanceToQuestion } from './advanceToQuestion';
import { handleReaction } from './reaction.handler';
import { handleTeams } from './teams.handler';
import { handleHeist } from './heist.handler';
import { handleRemovePlayer } from './removePlayer.handler';
import { handleCloseLobby } from './closeLobby.handler';

type GameNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;

// Re-export advanceToQuestion so existing imports don't break
export { advanceToQuestion };

// handleGame
//
// Registers the two main game events on a socket:
//   - start_game:   host triggers the game to begin
//   - submit_answer: player submits their choice for the current question
export const handleGame = (namespace: GameNamespace, socket: GameSocket): void => {
  handleStartGame(namespace, socket);
  handleRemovePlayer(namespace, socket);
  handleCloseLobby(namespace, socket);
  handleSubmitAnswer(namespace, socket);
  handleReaction(namespace, socket);
  handleTeams(namespace, socket);
  handleHeist(namespace, socket);
};
