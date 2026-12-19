import { redis } from '../config/redis';
import { logger } from './logger';

// How much AI work each teacher may ask for in a day, and the whole site with them. The provider key belongs to whoever
// runs the site and anyone can sign up, so one account must not be able to use it all. Days are UTC days.
export type AiWork = 'quiz' | 'rewrite' | 'summary';
export const DAILY: Record<AiWork, number> = { quiz: 20, rewrite: 40, summary: 20 };
const NAMES: Record<AiWork, string> = { quiz: 'AI quizzes', rewrite: 'question rewrites', summary: 'class summaries' };
const siteLimit = () => Number(process.env.AI_DAILY_SITE_LIMIT) || 200; // set it to what your provider plan allows
const KEPT_SECONDS = 2 * 24 * 60 * 60;

const today = () => new Date().toISOString().slice(0, 10);
const prefix = () => process.env.AI_QUOTA_PREFIX ?? 'ai';
const userKey = (userId: number, work: AiWork, day = today()) => `${prefix()}:${day}:${work}:${userId}`;
export const siteKey = (day = today()) => `${prefix()}:${day}:site`;

// Counts one piece of work for the user and for the site, or neither when either is over its limit.
const TAKE = `
  local mine = redis.call('INCR', KEYS[1])
  local all = redis.call('INCR', KEYS[2])
  redis.call('EXPIRE', KEYS[1], ARGV[3])
  redis.call('EXPIRE', KEYS[2], ARGV[3])
  if mine <= tonumber(ARGV[1]) and all <= tonumber(ARGV[2]) then return 0 end
  redis.call('DECR', KEYS[1])
  redis.call('DECR', KEYS[2])
  if mine > tonumber(ARGV[1]) then return 1 end
  return 2`;

export type Allowance = { ok: true; giveBack: () => Promise<void> } | { ok: false; message: string };

// Call when the work is about to be asked for. giveBack() undoes it when the request is refused for another reason.
// If Redis cannot count, the work is allowed: a counting failure must not stop teaching.
export async function takeAiWork(userId: number, work: AiWork): Promise<Allowance> {
  const day = today();
  const keys = [userKey(userId, work, day), siteKey(day)];
  const giveBack = async () => {
    await Promise.all(keys.map(key => redis.decr(key))).catch(error => logger.warn('ai_quota_refund_failed', { err: error }));
  };
  try {
    const result = Number(await redis.eval(TAKE, 2, ...keys, DAILY[work], siteLimit(), KEPT_SECONDS));
    if (result === 1) return { ok: false, message: `You have used all ${DAILY[work]} ${NAMES[work]} for today. You get more at midnight UTC.` };
    if (result === 2) return { ok: false, message: 'The AI has done as much as it can for everyone today. Try again after midnight UTC.' };
    return { ok: true, giveBack };
  } catch (error) {
    logger.error('ai_quota_unavailable', { err: error });
    return { ok: true, giveBack: async () => undefined };
  }
}

// What this teacher has used today, for the dashboard.
export async function aiUsage(userId: number) {
  const works = Object.keys(DAILY) as AiWork[];
  const used = await redis.mget(works.map(work => userKey(userId, work))).catch(() => works.map(() => null));
  return Object.fromEntries(works.map((work, i) => [work, { used: Number(used[i] ?? 0), limit: DAILY[work] }]));
}
