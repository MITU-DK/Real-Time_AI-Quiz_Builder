import { RedisStore } from 'rate-limit-redis';
import type { Store } from 'express-rate-limit';
import { redis } from '../config/redis';

// With several backend instances, counters kept in each process's memory would multiply every limit by the
// instance count. Redis keeps one shared counter per key. RATE_LIMIT_STORE=memory keeps the library's
// in-process default for tests and single-process development. Every limiter needs its own store, so each
// passes a distinct name, which also becomes its key prefix.
export const rateLimitStore = (name: string): Store | undefined => {
  if (process.env.RATE_LIMIT_STORE === 'memory') return undefined;
  return new RedisStore({
    sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<never>,
    prefix: `rl:${name}:`,
  });
};

// If Redis is unreachable the limiters let requests through rather than failing them: an outage must
// not take sign-in and quiz creation down with it. /ready already reports the Redis outage.
export const sharedLimiterOptions = (name: string) => ({
  store: rateLimitStore(name),
  passOnStoreError: true,
});
