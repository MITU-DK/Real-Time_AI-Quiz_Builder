import { randomInt } from 'node:crypto';
import { PoolClient } from 'pg';
import pool from '../db/pool';
import { GameMode, HeistChest, HeistMove, HeistReceipt, HeistTarget, LeaderboardEntry, TeamStanding } from '../types';
import { readStandings, storeFinalRanks, teamsFor } from './standings';

// Heist mode. After a question, everyone who was right picks one of three closed chests: points, more points, or a theft.

export const HEIST_SECONDS = 15;
type Box = { kind: 'points' | 'steal'; amount: number };
type ChestRow = { id: number; boxes: Box[]; picked: number | null; gained: number; stolen: number; victim: string | null; done: boolean };

// The same three boxes for everyone, in a random order: a quarter of the question's points, half of them, or a theft of up to half.
export function dealBoxes(points: number): Box[] {
  const boxes: Box[] = [
    { kind: 'points', amount: Math.floor(points / 4) }, { kind: 'points', amount: Math.floor(points / 2) }, { kind: 'steal', amount: Math.floor(points / 2) },
  ];
  for (let i = boxes.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [boxes[i], boxes[j]] = [boxes[j], boxes[i]];
  }
  return boxes;
}

// What a player may know about their own chests: nothing about the boxes until one is picked.
const shown = (row: ChestRow): HeistChest => ({
  picked: row.picked, boxes: row.picked === null ? null : row.boxes, gained: row.gained, stolen: row.stolen, victim: row.victim, done: row.done,
});

// Called inside the transaction that closes a round. Returns null when nobody was right, so the heist is skipped.
export async function startHeist(client: PoolClient, sessionId: number, question: { id: number; points: number }) {
  const winners = await client.query<{ participant_id: number }>(
    'SELECT participant_id FROM responses WHERE session_id = $1 AND question_id = $2 AND is_correct ORDER BY participant_id', [sessionId, question.id]);
  if (!winners.rowCount) return null;
  await client.query(
    `INSERT INTO heist_chests (session_id, question_id, participant_id, boxes)
     SELECT $1, $2, * FROM unnest($3::int[], $4::jsonb[])`,
    [sessionId, question.id, winners.rows.map(w => w.participant_id), winners.rows.map(() => JSON.stringify(dealBoxes(question.points)))]);
  const phase = await client.query<{ due_at: Date }>(
    `UPDATE game_sessions SET phase = 'heist', due_at = date_trunc('milliseconds', clock_timestamp()) + $2::int * interval '1 second'
     WHERE id = $1 RETURNING due_at`, [sessionId, HEIST_SECONDS]);
  return { tDeadline: phase.rows[0].due_at.getTime(), chests: winners.rowCount! };
}

// The host's choice of game, in the lobby only. Returns false when refused.
export async function setMode(pin: string, hostId: number, mode: GameMode): Promise<boolean> {
  const changed = await pool.query(
    "UPDATE game_sessions SET mode = $3 WHERE pin = $1 AND host_id = $2 AND status = 'lobby_waiting'", [pin, hostId, mode]);
  return changed.rowCount === 1;
}

// Whom a player can rob: anyone in the game with points who is not on the same team.
const targetsFor = async (db: Pick<PoolClient, 'query'>, playerId: number): Promise<HeistTarget[]> => (await db.query<HeistTarget>(
  `SELECT p.id AS "playerId", p.nickname, s.score
     FROM participants me JOIN participants p ON p.session_id = me.session_id AND p.id <> me.id AND p.team_index IS DISTINCT FROM COALESCE(me.team_index, -1)
     JOIN participant_scores s ON s.participant_id = p.id
    WHERE me.id = $1 AND s.score > 0 ORDER BY s.score DESC, p.id LIMIT 100`, [playerId])).rows;

const CHEST = `SELECT c.id, c.boxes, c.picked, c.gained, c.stolen, c.done_at IS NOT NULL AS done,
  (SELECT nickname FROM participants v WHERE v.id = c.victim_id) AS victim FROM heist_chests c`;

type Turn = { client: PoolClient; chest: ChestRow; save: (change: { picked?: number; gained?: number; stolen?: number; victimId?: number; done: boolean }) => Promise<HeistChest> };

// Runs one move. Locks are always taken in the same order (session, own chest, victim), and each move locks at most one victim,
// so moves cannot deadlock. The shared session lock makes the end of the phase wait for moves already under way.
async function takeTurn(sessionId: number, playerId: number, questionIndex: number, move: (turn: Turn) => Promise<HeistReceipt>): Promise<HeistReceipt> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const open = await client.query<{ question_id: number }>(
      `SELECT q.id AS question_id FROM game_sessions gs JOIN questions q ON q.quiz_id = gs.quiz_id AND q.question_order = $2
        WHERE gs.id = $1 AND gs.phase = 'heist' AND gs.current_question_index = $2 + 1 AND gs.due_at >= statement_timestamp() FOR SHARE OF gs`,
      [sessionId, questionIndex]);
    const found = open.rowCount
      ? await client.query<ChestRow>(`${CHEST} WHERE c.participant_id = $1 AND c.question_id = $2 FOR UPDATE OF c`, [playerId, open.rows[0].question_id]) : null;
    if (!found?.rowCount) { await client.query('ROLLBACK'); return { status: 'closed' }; }
    const chest = found.rows[0];
    const receipt = await move({
      client, chest,
      save: async change => {
        await client.query(
          `UPDATE heist_chests SET picked = COALESCE($2, picked), gained = $3, stolen = $4, victim_id = $5,
                  done_at = CASE WHEN $6 THEN clock_timestamp() END WHERE id = $1`,
          [chest.id, change.picked ?? null, change.gained ?? 0, change.stolen ?? 0, change.victimId ?? null, change.done]);
        return shown((await client.query<ChestRow>(`${CHEST} WHERE c.id = $1`, [chest.id])).rows[0]);
      },
    });
    await client.query('COMMIT');
    return receipt;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const smallPrize = (boxes: Box[]) => Math.min(...boxes.filter(b => b.kind === 'points').map(b => b.amount));

export const openChest = (sessionId: number, playerId: number, questionIndex: number, box: number) =>
  takeTurn(sessionId, playerId, questionIndex, async ({ client, chest, save }) => {
    if (chest.done) return { status: 'open', chest: shown(chest) };
    if (chest.picked !== null) return { status: 'open', chest: shown(chest), targets: await targetsFor(client, playerId) };
    const { kind, amount } = chest.boxes[box];
    if (kind === 'points') return { status: 'open', chest: await save({ picked: box, gained: amount, done: true }), moved: true };
    const targets = await targetsFor(client, playerId);
    if (!targets.length) return { status: 'open', chest: await save({ picked: box, gained: smallPrize(chest.boxes), done: true }), moved: true };
    return { status: 'open', chest: await save({ picked: box, done: false }), targets };
  });

export const stealFrom = (sessionId: number, playerId: number, questionIndex: number, victimId: number) =>
  takeTurn(sessionId, playerId, questionIndex, async ({ client, chest, save }) => {
    if (chest.done) return { status: 'open', chest: shown(chest) };
    const box = chest.picked === null ? null : chest.boxes[chest.picked];
    const victim = box?.kind === 'steal' && await client.query(
      `SELECT p.id FROM participants p JOIN participants me ON me.id = $2 AND me.session_id = p.session_id
        WHERE p.id = $1 AND p.id <> me.id AND p.team_index IS DISTINCT FROM COALESCE(me.team_index, -1) FOR NO KEY UPDATE OF p`, [victimId, playerId]);
    if (!box || !victim || !victim.rowCount) return { status: 'refused', chest: shown(chest) };
    // This must be its own statement. It starts after the lock is ours, so it sees every theft that finished while we waited;
    // a balance read in the locking statement would be the one from before the wait.
    const { score } = (await client.query<{ score: number }>('SELECT score FROM participant_scores WHERE participant_id = $1', [victimId])).rows[0];
    const stolen = Math.min(box.amount, score);
    if (stolen > 0) return { status: 'open', chest: await save({ stolen, victimId, done: true }), moved: true };
    const targets = await targetsFor(client, playerId);
    if (targets.length) return { status: 'empty', chest: shown(chest), targets };
    return { status: 'open', chest: await save({ gained: smallPrize(chest.boxes), done: true }), moved: true };
  });

export const heistProgress = async (sessionId: number, questionIndex: number): Promise<{ finished: number; chests: number }> => (await pool.query(
  `SELECT COUNT(c.done_at)::int AS finished, COUNT(*)::int AS chests
     FROM heist_chests c JOIN questions q ON q.id = c.question_id WHERE c.session_id = $1 AND q.question_order = $2`, [sessionId, questionIndex])).rows[0];

// Every chest is finished: no need to wait for the clock, but leave the last player a moment to see what they got.
export const hurryHeist = (sessionId: number, questionIndex: number) => pool.query(
  `UPDATE game_sessions SET due_at = LEAST(due_at, clock_timestamp() + interval '2 seconds')
    WHERE id = $1 AND phase = 'heist' AND current_question_index = $2 + 1`, [sessionId, questionIndex]);

// Ends the phase exactly once, however many schedulers try. `nextIndex` is the
// session's current_question_index, which already points past the question the heist belongs to.
export async function closeHeist(sessionId: number, nextIndex: number): Promise<{ leaderboard: LeaderboardEntry[]; teams: TeamStanding[]; moves: HeistMove[] } | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const claimed = await client.query(
      `UPDATE game_sessions SET phase = 'results', due_at = clock_timestamp() + interval '5 seconds'
        WHERE id = $1 AND status = 'in_progress' AND phase = 'heist' AND current_question_index = $2
        RETURNING team_count, (SELECT q.id FROM questions q WHERE q.quiz_id = game_sessions.quiz_id AND q.question_order = $2 - 1) AS question_id,
          NOT EXISTS (SELECT 1 FROM questions q WHERE q.quiz_id = game_sessions.quiz_id AND q.question_order >= $2) AS last`, [sessionId, nextIndex]);
    if (!claimed.rowCount) { await client.query('ROLLBACK'); return null; }
    const { team_count, question_id, last } = claimed.rows[0];
    const leaderboard = await readStandings(client, sessionId, question_id);
    const moves = await client.query<HeistMove>(
      `SELECT participant_id AS "playerId", victim_id AS "victimId", gained + stolen AS amount FROM heist_chests
        WHERE session_id = $1 AND question_id = $2 AND done_at IS NOT NULL ORDER BY gained + stolen DESC, id`, [sessionId, question_id]);
    if (last) {
      await storeFinalRanks(client, sessionId);
      await client.query("UPDATE game_sessions SET status = 'game_finished', phase = 'final', finished_at = NOW() WHERE id = $1", [sessionId]);
    }
    await client.query('COMMIT');
    return { leaderboard, teams: teamsFor(leaderboard, team_count), moves: moves.rows };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// For a screen that connects in the middle of a heist.
export async function heistSnapshot(sessionId: number, questionIndex: number, playerId?: number) {
  const [progress, mine] = await Promise.all([
    heistProgress(sessionId, questionIndex),
    pool.query<ChestRow>(`${CHEST} JOIN questions q ON q.id = c.question_id WHERE c.session_id = $1 AND q.question_order = $2 AND c.participant_id = $3`,
      [sessionId, questionIndex, playerId ?? null]),
  ]);
  const chest = mine.rows[0];
  const choosing = chest && chest.picked !== null && !chest.done;
  return { ...progress, mine: chest ? shown(chest) : null, targets: choosing ? await targetsFor(pool, playerId!) : [] };
}
