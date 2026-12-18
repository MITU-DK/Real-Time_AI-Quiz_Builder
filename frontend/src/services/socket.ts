//Socket.IO Client Service 
// Creates a singleton Socket.IO client connected to the /game namespace.

import { io, Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '../types/socket';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const rawUrl = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001';
const SOCKET_URL = rawUrl.endsWith('/game') ? rawUrl : `${rawUrl}/game`;

let socket: GameSocket | null = null;

export const getSocket = (): GameSocket => {
  if (!socket) {
    socket = io(SOCKET_URL, { autoConnect: false, transports: ['websocket'], });
    // we connect manually after the user joins
    // skip HTTP long-polling, go straight to WS
  }
  return socket;
};

export const connectSocket = (): GameSocket => {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
};

export const disconnectSocket = (): void => {
  socket?.disconnect();
  socket = null;
};
