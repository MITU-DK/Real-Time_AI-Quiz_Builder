import pool from '../db/pool';
import { cleanupGame } from './cleanup.service';

const ABANDONED_AFTER_HOURS = 12;

// A host who creates a game and never starts it leaves a lobby row, its participants and
// Redis presence behind. No scoring or history exists for such a session, so it is removed.
export async function reapAbandonedLobbies(): Promise<number> {
  const removed = await pool.query<{ pin: string }>(
    `DELETE FROM game_sessions WHERE status = 'lobby_waiting' AND phase IS NULL
       AND created_at < NOW() - make_interval(hours => $1) RETURNING pin`, [ABANDONED_AFTER_HOURS]
  );
  for (const { pin } of removed.rows) await cleanupGame(pin, []);
  return removed.rowCount ?? 0;
}
