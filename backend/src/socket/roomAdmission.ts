import { GameSocket } from '../types';

const pending = new WeakSet<GameSocket>();

// A connection can resume its membership. Switching rooms requires a fresh socket.
export function roomAdmission<T extends { pin: string }>(socket: GameSocket, role: 'host' | 'player',
  handler: (payload: T) => Promise<void>) {
  return async (payload: T) => {
    const { host, playerSession } = socket.data;
    if (pending.has(socket) || (host && (role !== 'host' || host.pin !== payload.pin)) ||
        (playerSession && (role !== 'player' || playerSession.pin !== payload.pin ||
          !('playerId' in payload) || payload.playerId !== playerSession.playerId))) {
      socket.emit('error', 'Leave your current game before joining another.');
      return;
    }
    pending.add(socket);
    try { await handler(payload); }
    finally { pending.delete(socket); }
  };
}
