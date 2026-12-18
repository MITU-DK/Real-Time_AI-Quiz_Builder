import dotenv from 'dotenv';
dotenv.config();

import http from 'http';
import { logger } from './services/logger';
import app from './app';
import pool, { verifyDatabaseConnection } from './db/pool';
import { redis } from './config/redis';
import { assertAuthConfig } from './controllers/auth/utils';
import { initSocket } from './socket';
import { startGenerationWorker } from './services/generationWorker';
import { closeGeneration } from './config/generationQueue';
import { startScheduler } from './services/scheduler.service';

const PORT = process.env.PORT || 3001;


const startServer = async (): Promise<void> => {

  logger.info('server_starting');

  // Step 1: Refuse to start with a broken configuration or unreachable dependency.
  assertAuthConfig();
  await verifyDatabaseConnection();
  await Promise.race([
    redis.ping(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Redis did not answer within 5s.')), 5000).unref()),
  ]);

  // Step 2: Create a raw HTTP server from the Express app.
  //         Socket.IO needs a reference to this HTTP server. so it can intercept the WebSocket upgrade handshake.
  const httpServer = http.createServer(app);

  // Step 3: Attach Socket.IO to the HTTP server
  const io = initSocket(httpServer);

  // Step 4: Start the background game scheduler.
  // This 100ms polling loop watches for question deadlines in Redis and triggers question_end when time runs out (the timeout path).
  const gameNamespace = io.of('/game');
  const scheduler = startScheduler(gameNamespace);

  // AI generation jobs run in this process unless a separate `npm run worker` process takes them.
  if (process.env.RUN_WORKER !== 'false') startGenerationWorker();

  // Step 5: Start the HTTP server (Socket.IO rides on the same port as Express)

  httpServer.listen(PORT, () => {
    logger.info('server_listening', { port: Number(PORT), env: process.env.NODE_ENV ?? 'development' });
  });


  // Graceful shutdown: stop accepting work, let the in-flight transition finish, then release connections.
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('server_shutting_down', { signal });
    setTimeout(() => process.exit(1), 10_000).unref();
    try {
      await scheduler.stop();
      await closeGeneration();
      await new Promise<void>(resolve => io.close(() => resolve()));
      await pool.end();
      redis.disconnect();
      process.exit(0);
    } catch (error) {
      logger.error('server_shutdown_failed', { err: error });
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
};

startServer().catch((error) => {
  logger.error('server_fatal_startup_error', { err: error });
  process.exit(1);
});
