import { logger } from '../services/logger';
import Redis from 'ioredis';

const REDIS_HOST = process.env.REDIS_HOST || 'localhost';
const REDIS_PORT = parseInt(process.env.REDIS_PORT || '6379', 10);
const REDIS_PASSWORD = process.env.REDIS_PASSWORD;

export const redis = new Redis({
  host: REDIS_HOST,
  port: REDIS_PORT,
  password: REDIS_PASSWORD,
  lazyConnect: true, // Don't connect until first command
  retryStrategy: (times) => {
    // Retry with exponential backoff, max 30s
    const delay = Math.min(times * 500, 30000);
    logger.warn('redis_reconnecting', { attempt: times, delayMs: delay });
    return delay;
  },
});

redis.on('connect', () => logger.info('redis_connected'));
redis.on('error', (err) => logger.error('redis_error', { err }));
