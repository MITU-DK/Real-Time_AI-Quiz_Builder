// Reading the public library. Every query here starts from published, unarchived quizzes; nothing else can be reached.

export const MAX_SEARCH = 100;
const LISTED = 'q.published_at IS NOT NULL AND q.archived_at IS NULL';
const COPIES = `(SELECT COUNT(DISTINCT c.host_id)::int FROM quizzes c WHERE c.copied_from = q.id AND c.host_id <> q.host_id) AS copies`;

// Where the previous page ended: whether its last quiz matched by title (1) or only by topic (0), when it was published, its id.
export type LibraryCursor = [number, number, number];
export type LibrarySearch = { words: string[]; difficulty: string | null; limit: number; cursor: LibraryCursor | null };

// Only letters and digits are kept, so nothing a visitor types can act as search syntax.
export const searchWords = (text: string) => (text.match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).slice(0, 8);

export const writeCursor = (row: { tier: number; published_at: Date; id: number }) =>
  Buffer.from(JSON.stringify([row.tier, row.published_at.getTime(), row.id])).toString('base64url');

export function readCursor(raw: string): LibraryCursor | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString());
    if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isSafeInteger)) return null;
    const [tier, ms, id] = value as LibraryCursor;
    return (tier === 0 || tier === 1) && ms > 0 && ms < Date.UTC(2100, 0) && id > 0 && id <= 2147483647 ? [tier, ms, id] : null;
  } catch { return null; }
}

// One page, newest first. In a search, quizzes whose title matches come before those where only the topic does. The page
// starts after the last quiz seen rather than at a row number, so a quiz published meanwhile cannot shift it.
export function libraryPage({ words, difficulty, limit, cursor }: LibrarySearch): { text: string; values: unknown[] } {
  const values: unknown[] = [];
  const param = (value: unknown) => `$${values.push(value)}`;
  const where = [LISTED];
  let tier = '', order = 'q.published_at DESC, q.id DESC';
  if (words.length) {
    const query = `to_tsquery('simple', ${param(words.map(word => `'${word}':*`).join(' & '))})`;
    where.push(`quiz_words(q.title || ' ' || q.topic) @@ ${query}`);
    tier = `(quiz_words(q.title) @@ ${query})::int`;
    order = `${tier} DESC, ${order}`;
  }
  if (difficulty) where.push(`q.difficulty = ${param(difficulty)}`);
  if (cursor) {
    const [lastTier, ms, id] = cursor;
    const last = `${param(new Date(ms).toISOString())}::timestamptz, ${param(id)}::int`;
    where.push(tier ? `(${tier}, q.published_at, q.id) < (${param(lastTier)}::int, ${last})` : `(q.published_at, q.id) < (${last})`);
  }
  // The page is cut first, so the counts are only worked out for the quizzes on it.
  const text = `
    SELECT q.id, q.title, q.topic, q.difficulty, q.published_at, u.display_name AS author, q.tier,
           (SELECT COUNT(*)::int FROM questions x WHERE x.quiz_id = q.id) AS question_count, ${COPIES}
      FROM (SELECT q.*, ${tier || '0'} AS tier FROM quizzes q WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${param(limit + 1)}) q
      JOIN users u ON u.id = q.host_id
     ORDER BY q.tier DESC, q.published_at DESC, q.id DESC`;
  return { text, values };
}

// What anyone may see of a published quiz. Answers and explanations are left out: players can open the library too.
export const PREVIEW = `
  SELECT q.id, q.title, q.topic, q.difficulty, q.published_at, u.display_name AS author, ${COPIES},
         (SELECT COALESCE(json_agg(json_build_object('id', x.id, 'type', x.type, 'question_text', x.question_text, 'options', x.options,
                   'image_id', x.image_id, 'time_limit_seconds', x.time_limit_seconds, 'points', x.points) ORDER BY x.question_order, x.id), '[]')
            FROM questions x WHERE x.quiz_id = q.id) AS questions
    FROM quizzes q JOIN users u ON u.id = q.host_id WHERE q.id = $1 AND ${LISTED}`;
