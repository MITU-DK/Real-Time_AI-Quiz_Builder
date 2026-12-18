import dotenv from 'dotenv';
import { logger } from './services/logger';
import { redis } from './config/redis';
import { startGenerationWorker } from './services/generationWorker';
import { closeGeneration } from './config/generationQueue';

dotenv.config();

// Standalone generation worker: `npm run worker`. Set RUN_WORKER=false on the API processes when using this.
const worker = startGenerationWorker();
logger.info('generation_worker_started');

let stopping = false;
const stop = async (signal: string) => {
  if (stopping) return;
  stopping = true;
  logger.info('generation_worker_stopping', { signal });
  setTimeout(() => process.exit(1), 10_000).unref();
  await worker.close();
  await closeGeneration();
  redis.disconnect();
  process.exit(0);
};
process.on('SIGTERM', () => void stop('SIGTERM'));
process.on('SIGINT', () => void stop('SIGINT'));
