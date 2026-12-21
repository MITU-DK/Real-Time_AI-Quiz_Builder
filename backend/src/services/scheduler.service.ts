import pool from '../db/pool';
import { GameNamespace } from '../types';
import { announce } from './audience';
import { loadFinalStandings } from './standings';
import { endQuestion } from '../socket/handlers/endQuestion';
import { endHeist } from '../socket/handlers/heist.handler';
import { advanceToQuestion } from '../socket/handlers/advanceToQuestion';
import { cleanupGame } from './cleanup.service';
import { reapAbandonedLobbies } from './lobbyReaper';
import { logger } from './logger';
import { increment, observe, setGauge } from './metrics';
import { INSTANCE_ID, SCHEDULER_LEASE_MS } from '../config/instance';

// Several backend instances run this scheduler against one database. A short lease on each due session
// (claimed_by / claim_until) makes one instance handle a transition at a time, which avoids duplicated work
// and contention. Correctness does NOT depend on the lease: closeRound and advanceToQuestion are conditional
// UPDATEs, so a late takeover after the lease expired cannot apply a transition twice.
export type DueSession = { id: number; pin: string; phase: string; current_question_index: number; late_ms: number };
export type SchedulerOptions = { instanceId?: string; leaseMs?: number };

// Claims up to 100 due sessions that nobody holds a live lease on, in one statement. SKIP LOCKED means
// two instances polling at the same moment get disjoint sets instead of waiting on each other.
export async function claimDueSessions(instanceId: string, leaseMs: number): Promise<DueSession[]> {
  const claimed = await pool.query<DueSession>(
    `UPDATE game_sessions AS s
        SET claimed_by = $1, claim_until = clock_timestamp() + ($2::int * interval '1 millisecond')
       FROM (SELECT id, due_at FROM game_sessions
              WHERE due_at <= clock_timestamp()
                AND (claim_until IS NULL OR claim_until < clock_timestamp())
              ORDER BY due_at LIMIT 100
              FOR UPDATE SKIP LOCKED) AS due
      WHERE s.id = due.id
      RETURNING s.id, s.pin, s.phase, s.current_question_index,
                GREATEST(0, EXTRACT(EPOCH FROM clock_timestamp() - due.due_at) * 1000)::int AS late_ms`,
    [instanceId, leaseMs]);
  return claimed.rows;
}

// Frees a lease right after its transition, so the next phase (which can be due sooner than the lease length)
// is not blocked. Only the holder may release; after a crash the lease simply expires.
export async function releaseClaim(sessionId: number, instanceId: string): Promise<void> {
  await pool.query(
    'UPDATE game_sessions SET claimed_by = NULL, claim_until = NULL WHERE id = $1 AND claimed_by = $2',
    [sessionId, instanceId]);
}

// Consecutive failed attempts per session. A session that keeps failing is a stalled game,
// so it is surfaced in logs and in the scheduler.stalled_sessions gauge.
const failedAttempts = new Map<number, number>();
const STALLED_AFTER_ATTEMPTS = 50; // about five seconds at the polling interval
const isPowerOfTwo = (n: number) => (n & (n - 1)) === 0;

export async function runDueTransitions(namespace: GameNamespace, options: SchedulerOptions = {}) {
  const instanceId = options.instanceId ?? INSTANCE_ID;
  const claimed = await claimDueSessions(instanceId, options.leaseMs ?? SCHEDULER_LEASE_MS);
  if (claimed.length) increment('scheduler.claims', claimed.length);
  const dueIds = new Set<number>(claimed.map(row => row.id));
  for (const id of failedAttempts.keys()) if (!dueIds.has(id)) failedAttempts.delete(id);

  await Promise.all(claimed.map(async ({ id, pin, phase, current_question_index: index, late_ms: lateMs }) => {
    const startedAt = Date.now();
    try {
      if (phase === 'question') {
        await endQuestion(namespace, pin, id, index);
      } else if (phase === 'heist') {
        await endHeist(namespace, pin, id, index);
      } else if (phase === 'final') {
        const final = await loadFinalStandings(id);
        // Delivery is replayable after a crash. Clients replace their final standings.
        announce(namespace, pin, 'game_over', final);
        await cleanupGame(pin, final.finalLeaderboard.map(row => row.playerId));
        await pool.query("UPDATE game_sessions SET due_at = NULL WHERE id = $1 AND phase = 'final'", [id]);
      } else {
        await advanceToQuestion(namespace, pin, id, index);
      }
      failedAttempts.delete(id);
      increment(`scheduler.transitions.${phase}`);
      observe('scheduler.lateness_ms', lateMs);
      observe('scheduler.transition_ms', Date.now() - startedAt);
      if (lateMs > 1000) logger.warn('transition_late', { sessionId: id, phase, questionIndex: index, lateMs });
    } catch (error) {
      const attempt = (failedAttempts.get(id) ?? 0) + 1;
      failedAttempts.set(id, attempt);
      increment('scheduler.transition_failures');
      if (attempt > 1) increment('scheduler.transition_retries');
      // Logging every 100 ms retry would bury the cause, so log the first failure and then at doubling attempts.
      if (isPowerOfTwo(attempt) || attempt === STALLED_AFTER_ATTEMPTS) {
        logger[attempt >= STALLED_AFTER_ATTEMPTS ? 'error' : 'warn'](
          attempt >= STALLED_AFTER_ATTEMPTS ? 'transition_stalled' : 'transition_failed',
          { sessionId: id, phase, questionIndex: index, attempt, err: error });
      }
    } finally {
      // Success or failure, free the lease so a retry or the next phase is not delayed by it.
      await releaseClaim(id, instanceId).catch(error => logger.warn('claim_release_failed', { sessionId: id, err: error }));
    }
  }));
  setGauge('scheduler.stalled_sessions', [...failedAttempts.values()].filter(n => n >= STALLED_AFTER_ATTEMPTS).length);
}

const POLL_MS = 100;
const MAX_BACKOFF_MS = 5000;
const REAP_EVERY_MS = 60_000;

export type SchedulerHandle = { stop: () => Promise<void> };

export function startScheduler(namespace: GameNamespace, options: SchedulerOptions = {}): SchedulerHandle {
  let stopped = false;
  let delay = POLL_MS;
  let lastReap = 0;
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> = Promise.resolve();

  // Ticks never overlap: the next one is scheduled only after the previous settles.
  // While a dependency is down the poll interval backs off and one line is logged per outage.
  async function tick() {
    try {
      await runDueTransitions(namespace, options);
      if (Date.now() - lastReap >= REAP_EVERY_MS) {
        lastReap = Date.now();
        const reaped = await reapAbandonedLobbies();
        if (reaped) { increment('lobbies.reaped', reaped); logger.info('lobbies_reaped', { count: reaped }); }
      }
      if (delay !== POLL_MS) logger.info('scheduler_recovered');
      delay = POLL_MS;
    } catch (error) {
      increment('scheduler.poll_failures');
      if (delay === POLL_MS) logger.error('scheduler_poll_failed', { err: error });
      delay = Math.min(delay * 2, MAX_BACKOFF_MS);
    }
    if (!stopped) timer = setTimeout(() => { inFlight = tick(); }, delay);
  }

  inFlight = tick();
  return {
    // Stops scheduling and waits for the tick in progress, so shutdown never abandons a transition mid-write.
    stop: async () => { stopped = true; clearTimeout(timer); await inFlight; },
  };
}
