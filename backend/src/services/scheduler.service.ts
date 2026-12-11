import pool from '../db/pool';
import { GameNamespace, LeaderboardEntry } from '../types';
import { endQuestion } from '../socket/handlers/endQuestion';
import { advanceToQuestion } from '../socket/handlers/advanceToQuestion';
import { cleanupGame } from './cleanup.service';

export async function runDueTransitions(namespace: GameNamespace) {
  const due = await pool.query(
    'SELECT id, pin, phase, current_question_index FROM game_sessions WHERE due_at <= NOW() ORDER BY due_at LIMIT 100'
  );
  await Promise.all(due.rows.map(async ({ id, pin, phase, current_question_index: index }) => {
    try {
      if (phase === 'question') {
        await endQuestion(namespace, pin, id, index);
      } else if (phase === 'final') {
        const scores = await pool.query<LeaderboardEntry>(
          'SELECT id AS "playerId", nickname, score FROM participants WHERE session_id = $1 ORDER BY final_rank', [id]
        );
        // Delivery is replayable after a crash. Clients replace their final standings.
        namespace.to(pin).emit('game_over', { finalLeaderboard: scores.rows });
        await cleanupGame(pin, scores.rows.map(row => row.playerId));
        await pool.query("UPDATE game_sessions SET due_at = NULL WHERE id = $1 AND phase = 'final'", [id]);
      } else {
        await advanceToQuestion(namespace, pin, id, index);
      }
    } catch (error) {
      console.error('[Scheduler] Could not advance session', id, error);
    }
  }));
}

export function startScheduler(namespace: GameNamespace) {
  async function tick() {
    try { await runDueTransitions(namespace); }
    catch (error) { console.error('[Scheduler] Deadline lookup failed:', error); }
    finally { setTimeout(tick, 100); }
  }
  void tick();
}
