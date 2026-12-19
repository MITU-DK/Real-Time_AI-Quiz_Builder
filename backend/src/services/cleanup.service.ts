import { logger } from './logger';
import { redis } from '../config/redis';

// cleanupGame
//
// Called once when GAME_OVER.
// Deletes all transient Redis keys associated with the game so memory is not leaked between game sessions.
//
// Keys deleted:
//   session:{pin}:state      - the active question state hash
//   session:{pin}:leaderboard - the sorted set of player scores
//   room:{pin}:presence       - the set of connected playerIds
//   player:{playerId}:meta    - nickname lookup hash for each player
//
// We do NOT delete socket:{socketId} hashes here because sockets may still be connected and 
// those keys are cleaned up by disconnect.handler.ts.

export const cleanupGame = async (pin: string, playerIds: number[]): Promise<void> => {

  const keysToDelete: string[] = [
    `session:${pin}:state`, `session:${pin}:leaderboard`, `room:${pin}:presence`, `room:${pin}:connections`, `room:${pin}:left`, // one key per player
    ...playerIds.map((id) => `player:${id}:meta`),
  ];

  await Promise.all([redis.del(...keysToDelete), redis.zrem('game_updates', pin)]);

  logger.debug('redis_cleanup', { keys: keysToDelete.length });
};
