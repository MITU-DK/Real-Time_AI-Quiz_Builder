import { redis } from '../../config/redis';
import { isReaction } from '../../config/reactions';
import { logger } from '../../services/logger';
import { hostRoom } from '../../services/presence';
import { GameNamespace, GameSocket } from '../../types';

const COOLDOWN_MS = 1000;

// A player sends one of five emoji; the host screens show it floating. Never stored. The cooldown lives in Redis,
// so it holds for a player however many backend instances the game's sockets are spread across.
export function handleReaction(namespace: GameNamespace, socket: GameSocket) {
  socket.on('send_reaction', async (payload) => {
    const membership = socket.data.playerSession;
    if (!membership || membership.pin !== payload?.pin || !isReaction(payload.emoji)) return;
    try {
      const allowed = await redis.set(`rx:${membership.pin}:${membership.playerId}`, '1', 'PX', COOLDOWN_MS, 'NX');
      if (allowed !== 'OK') return;
      namespace.to(hostRoom(membership.pin)).emit('reaction', { emoji: payload.emoji, nickname: socket.data.nickname ?? '' });
    } catch (error) {
      logger.warn('reaction_failed', { err: error });
    }
  });
}
