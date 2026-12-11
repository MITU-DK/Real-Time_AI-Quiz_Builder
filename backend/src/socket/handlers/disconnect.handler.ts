import { GameNamespace, GameSocket } from '../../types';
import { leaveRoom } from '../../services/presence';

export function handleDisconnect(namespace: GameNamespace, socket: GameSocket) {
  socket.on('disconnect', () => {
    void leaveRoom(namespace, socket).catch(error => console.error('[Socket] Presence cleanup failed:', error));
  });
}
