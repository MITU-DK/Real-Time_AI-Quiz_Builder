import pool from '../db/pool';

// Stores the answers of a live round. Each commit waits for the disk, so a class answering in the same instant used to
// queue for one disk write per player. Now the answers that arrive while one write is under way go together in the next
// one, in a single transaction. An answer that arrives alone is written at once.

type Entry = { playerId: number; given: string; choice: number | null; arrivedAt: number;
  resolve: (questionId: number | null) => void; reject: (error: unknown) => void };

const MAX_BATCH = 500;
const queues = new Map<string, Entry[]>();

// The shared row lock orders accepted responses before the exclusive round close.
// Scoring uses the database clock and immutable question settings. The time an answer waited here is taken off, so
// answers that reached the server together score the same whichever write they were in.
// An answer that does not fit the question grades as NULL and is not stored, so it costs the player nothing.
// A run of consecutive correct answers adds +50 per answer after the first, capped at +150. The bonus is
// folded into points_awarded (so every score sum stays right) and kept in streak/streak_bonus for reproducibility.
const STORE = `
  WITH active AS (
    SELECT gs.id, q.id AS question_id, q.quiz_id, q.points, q.type, q.correct_option_index, q.answer, q.options, q.time_limit_seconds,
           q.time_limit_seconds * 1000 - FLOOR(EXTRACT(EPOCH FROM gs.due_at - statement_timestamp()) * 1000)::int AS elapsed
    FROM game_sessions gs JOIN questions q ON q.quiz_id = gs.quiz_id AND q.question_order = $2
    WHERE gs.id = $1 AND gs.phase = 'question' AND gs.current_question_index = $2
      AND gs.due_at >= statement_timestamp() FOR SHARE OF gs
  ), scored AS MATERIALIZED (
    SELECT a.id, a.question_id, a.points, a.time_limit_seconds, e.player_id, e.given, e.choice,
           GREATEST(0, a.elapsed - e.waited) AS elapsed,
           grade_answer(a.type, a.correct_option_index, a.answer, a.options, e.given) AS correct,
           COALESCE((SELECT r.streak FROM responses r JOIN questions pq ON pq.id = r.question_id
                      WHERE r.participant_id = e.player_id AND pq.quiz_id = a.quiz_id AND pq.question_order = $2 - 1
                        AND r.is_correct), 0) AS previous_streak
    FROM active a CROSS JOIN unnest($3::int[], $4::jsonb[], $5::int[], $6::int[]) AS e(player_id, given, choice, waited)
  )
  INSERT INTO responses (session_id, participant_id, question_id, selected_option_index, given,
                         is_correct, response_time_ms, points_awarded, streak, streak_bonus)
  SELECT id, player_id, question_id, choice, CASE WHEN choice IS NULL THEN given END, correct, elapsed,
         CASE WHEN correct THEN FLOOR(points * (1 - elapsed / (2000.0 * time_limit_seconds))) + LEAST(150, 50 * previous_streak) ELSE 0 END,
         CASE WHEN correct THEN previous_streak + 1 ELSE 0 END,
         CASE WHEN correct THEN LEAST(150, 50 * previous_streak) ELSE 0 END
  FROM scored WHERE correct IS NOT NULL ON CONFLICT (participant_id, question_id) DO NOTHING
  RETURNING participant_id, question_id`;

async function write(sessionId: number, questionIndex: number, entries: Entry[]): Promise<Map<number, number>> {
  const now = performance.now();
  const stored = await pool.query<{ participant_id: number; question_id: number }>(STORE, [sessionId, questionIndex,
    entries.map(e => e.playerId), entries.map(e => e.given), entries.map(e => e.choice), entries.map(e => Math.floor(now - e.arrivedAt))]);
  return new Map(stored.rows.map(row => [row.participant_id, row.question_id]));
}

// One row can be refused by the database, for example when the host removed that player a moment ago.
const isAboutOneRow = (error: unknown) => /^2[23]/.test((error as { code?: string }).code ?? '');

async function settle(sessionId: number, questionIndex: number, entries: Entry[]): Promise<void> {
  try {
    const stored = await write(sessionId, questionIndex, entries);
    for (const entry of entries) entry.resolve(stored.get(entry.playerId) ?? null);
  } catch (error) {
    if (entries.length > 1 && isAboutOneRow(error)) {
      for (const entry of entries) await settle(sessionId, questionIndex, [entry]);
      return;
    }
    for (const entry of entries) entry.reject(error);
  }
}

// A second answer from the same player stays in the queue: it must find the first one stored to be told it is a duplicate.
function takeBatch(queue: Entry[]): Entry[] {
  const batch: Entry[] = [];
  const later: Entry[] = [];
  const players = new Set<number>();
  for (const entry of queue) {
    if (batch.length < MAX_BATCH && !players.has(entry.playerId)) { batch.push(entry); players.add(entry.playerId); }
    else later.push(entry);
  }
  queue.splice(0, queue.length, ...later);
  return batch;
}

async function drain(key: string, queue: Entry[], sessionId: number, questionIndex: number): Promise<void> {
  while (queue.length) await settle(sessionId, questionIndex, takeBatch(queue));
  queues.delete(key);
}

// Resolves with the question's id once the answer is committed, or null when it was not accepted (too late, already
// answered, or it does not fit the question). `given` is the answer as JSON.
export function storeAnswer(sessionId: number, questionIndex: number, playerId: number, given: string, choice: number | null): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const entry: Entry = { playerId, given, choice, arrivedAt: performance.now(), resolve, reject };
    const key = `${sessionId}:${questionIndex}`;
    const queue = queues.get(key);
    if (queue) { queue.push(entry); return; }
    const fresh = [entry];
    queues.set(key, fresh);
    void drain(key, fresh, sessionId, questionIndex);
  });
}
