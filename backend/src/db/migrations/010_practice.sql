-- Smart practice: the questions a student got wrong come back after 1, 3 and 7 days.

-- A student has no account. A list belongs to whoever holds its token; only the token's hash is stored, and no name.
CREATE TABLE IF NOT EXISTS practice_lists (
  id           SERIAL PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_practice_lists_unused ON practice_lists (last_used_at);

-- step counts the right answers in a row: 0, 1 or 2 is waiting for due_on, 3 is learned and does not come back.
-- due_on is a date where the student is, which is why it is not a point in time.
CREATE TABLE IF NOT EXISTS practice_cards (
  id          SERIAL PRIMARY KEY,
  list_id     INTEGER NOT NULL REFERENCES practice_lists(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  step        SMALLINT NOT NULL DEFAULT 0 CHECK (step BETWEEN 0 AND 3),
  due_on      DATE,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (list_id, question_id),
  CHECK ((step = 3) = (due_on IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_practice_cards_due ON practice_cards (list_id, due_on, id);
CREATE INDEX IF NOT EXISTS idx_practice_cards_question ON practice_cards (question_id);
