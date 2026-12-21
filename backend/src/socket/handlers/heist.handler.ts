import { logger } from '../../services/logger';
import { announce } from '../../services/audience';
import { closeHeist, heistProgress, hurryHeist, openChest, setMode, stealFrom } from '../../services/heist';
import { hostRoom } from '../../services/presence';
import { GameNamespace, GameSocket, HeistReceipt } from '../../types';

export async function endHeist(namespace: GameNamespace, pin: string, sessionId: number, nextIndex: number) {
  const result = await closeHeist(sessionId, nextIndex);
  if (result) announce(namespace, pin, 'heist_end', { questionIndex: nextIndex - 1, ...result });
}

export function handleHeist(namespace: GameNamespace, socket: GameSocket) {
  socket.on('set_mode', async ({ pin, mode }) => {
    const host = socket.data.host;
    try {
      if (!host || host.pin !== pin || host.expiresAt <= Date.now() || !await setMode(pin, host.userId, mode)) {
        socket.emit('error', 'Only the host can change the game, and only in the lobby.');
        return;
      }
      namespace.to(pin).emit('mode_updated', { mode });
    } catch (error) {
      logger.error('set_mode_failed', { err: error });
      socket.emit('error', 'Could not change the game.');
    }
  });

  // Both moves: check the player, make the move, answer the player, then tell the host screens if it finished a chest.
  const play = async (payload: { pin: string; questionIndex: number }, acknowledge: ((receipt: Omit<HeistReceipt, 'moved'>) => void) | undefined,
    move: (sessionId: number, playerId: number) => Promise<HeistReceipt>) => {
    const membership = socket.data.playerSession;
    if (!membership || membership.pin !== payload.pin) { socket.emit('error', 'You are not registered in this game.'); return; }
    const { sessionId, playerId, pin } = membership;
    try {
      const { moved, ...receipt } = await move(sessionId, playerId);
      if (moved && receipt.chest) {
        const progress = await heistProgress(sessionId, payload.questionIndex);
        // Only the host screens show the running commentary, so it is not sent to every player.
        namespace.to(hostRoom(pin)).emit('heist_move', {
          nickname: socket.data.nickname ?? '', victim: receipt.chest.victim, amount: receipt.chest.gained + receipt.chest.stolen, ...progress,
        });
        if (progress.finished >= progress.chests) await hurryHeist(sessionId, payload.questionIndex);
      }
      acknowledge?.(receipt);
    } catch (error) {
      logger.error('heist_move_failed', { sessionId, participantId: playerId, err: error });
      socket.emit('error', 'That did not work. Try again.');
    }
  };
  socket.on('open_chest', (payload, acknowledge) => play(payload, acknowledge, (s, p) => openChest(s, p, payload.questionIndex, payload.box)));
  socket.on('steal_from', (payload, acknowledge) => play(payload, acknowledge, (s, p) => stealFrom(s, p, payload.questionIndex, payload.playerId)));
}
