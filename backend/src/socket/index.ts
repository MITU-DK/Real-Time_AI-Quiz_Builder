import { logger } from '../services/logger';
import { allowedOrigin } from '../config/origins';
import { listenForAnnouncements } from '../services/audience';
import { validateEvents } from './validateEvent';
import { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { createAdapter } from '@socket.io/redis-streams-adapter';
import { redis } from '../config/redis';
import { ServerToClientEvents, ClientToServerEvents, SocketData, } from '../types';
import { handleConnection } from './handlers/connection.handler';
import { handleDisconnect } from './handlers/disconnect.handler';
import { handleReconnect } from './handlers/reconnect.handler';
import { handleSync } from './handlers/sync.handler';
import { handleGame } from './handlers/game.handler';

export const initSocket = (httpServer: HttpServer): SocketIOServer => {

  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents, {}, SocketData>(httpServer, {

    cors: {
      origin: (origin, callback) => callback(null, allowedOrigin(origin)),
      methods: ['GET', 'POST'],
      credentials: true,
    },
    // PERFORMANCE: Disable per-message compression.
    // Real-time quiz payloads are tiny (<500 bytes). Running deflate compression
    // on thousands of small packets adds CPU overhead and increases latency.
    allowRequest: (req, callback) => callback(null, allowedOrigin(req.headers.origin)),
    maxHttpBufferSize: 8192,
    perMessageDeflate: false,
    // Redis Streams adapter: a broadcast from any backend instance reaches every connected client, and the
    // sessions needed for connection state recovery live in Redis, so a client that drops from one instance
    // can resume on another. The adapter duplicates this client for its own blocking reads.
    adapter: createAdapter(redis, { streamName: 'quizmat:sio', sessionKeyPrefix: 'quizmat:sio:session:' }),
    // Connection state recovery: if connection drops briefly, Socket.IO can
    // restore event history and room memberships automatically.
    connectionStateRecovery: {
      maxDisconnectionDuration: 30 * 1000, // 30 seconds
    },
  });

  // Create the dedicated /game namespace — isolates gameplay events from any future admin or monitoring namespaces.
  const gameNamespace = io.of('/game');

  listenForAnnouncements(gameNamespace);

  gameNamespace.on('connection', (socket) => {

    logger.debug('socket_connected', { socketId: socket.id });

    // Phase 3 handlers
    validateEvents(socket);
    handleConnection(gameNamespace, socket);  // join_room + join_as_host
    handleDisconnect(gameNamespace, socket);  // disconnect cleanup
    handleReconnect(gameNamespace, socket);   // rejoin_room reconciliation

    // Phase 4 handlers
    handleSync(socket);                       // sync_time NTP handshake
    handleGame(gameNamespace, socket);        // start_game + submit_answer

  });

  logger.info('socket_gateway_ready', { namespace: '/game' });

  return io;
};
