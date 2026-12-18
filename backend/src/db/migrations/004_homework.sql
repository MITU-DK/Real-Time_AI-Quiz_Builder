-- Homework mode: a host assigns a quiz with a deadline; students play alone, one server-timed question at a time.
CREATE TABLE IF NOT EXISTS assignments (
  id         SERIAL PRIMARY KEY,
  quiz_id    INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  host_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code       CHAR(8) NOT NULL UNIQUE,
  deadline   TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_assignments_host ON assignments (host_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_assignments_quiz ON assignments (quiz_id);

-- One attempt per name per assignment. question_started_at is stamped when a question is first served and
-- is never reset, so refreshing the page cannot extend the timer. Only a hash of the token is stored.
CREATE TABLE IF NOT EXISTS assignment_attempts (
  id                     SERIAL PRIMARY KEY,
  assignment_id          INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  nickname               VARCHAR(50) NOT NULL,
  resume_token_hash      TEXT NOT NULL,
  current_question_index INTEGER NOT NULL DEFAULT 0,
  question_started_at    TIMESTAMPTZ,
  score                  INTEGER NOT NULL DEFAULT 0,
  status                 VARCHAR(20) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'finished')),
  started_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at            TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_attempt_name ON assignment_attempts (assignment_id, lower(nickname));
CREATE UNIQUE INDEX IF NOT EXISTS uq_attempt_token ON assignment_attempts (resume_token_hash);

-- Accepted answers only. A late or missed question has no row.
CREATE TABLE IF NOT EXISTS attempt_answers (
  id                    SERIAL PRIMARY KEY,
  attempt_id            INTEGER NOT NULL REFERENCES assignment_attempts(id) ON DELETE CASCADE,
  question_id           INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected_option_index INTEGER NOT NULL CHECK (selected_option_index BETWEEN 0 AND 3),
  is_correct            BOOLEAN NOT NULL,
  response_time_ms      INTEGER NOT NULL,
  points_awarded        INTEGER NOT NULL DEFAULT 0,
  submitted_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (attempt_id, question_id)
);
