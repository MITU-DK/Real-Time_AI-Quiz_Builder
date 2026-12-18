-- Heist mode: a right answer opens one of three chests, holding points or a theft from another player.

ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'classic';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'game_sessions_mode_check' AND conrelid = 'game_sessions'::regclass) THEN
    ALTER TABLE game_sessions ADD CONSTRAINT game_sessions_mode_check CHECK (mode IN ('classic', 'heist'));
  END IF;
END $$;

-- One chest set per right answer. A theft is a single row (participant_id took `stolen` points from victim_id), so the two
-- sides of it cannot disagree: whatever one player gains here is exactly what the other loses.
CREATE TABLE IF NOT EXISTS heist_chests (
  id             SERIAL PRIMARY KEY,
  session_id     INTEGER NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  question_id    INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  boxes          JSONB NOT NULL,                       -- [{kind: 'points' | 'steal', amount}], three of them, already mixed
  picked         SMALLINT CHECK (picked BETWEEN 0 AND 2),
  gained         INTEGER NOT NULL DEFAULT 0 CHECK (gained >= 0),   -- new points from the box
  stolen         INTEGER NOT NULL DEFAULT 0 CHECK (stolen >= 0),   -- points moved over from the victim
  victim_id      INTEGER REFERENCES participants(id) ON DELETE CASCADE,
  done_at        TIMESTAMPTZ,
  UNIQUE (participant_id, question_id),
  CONSTRAINT heist_one_outcome CHECK (gained = 0 OR stolen = 0),
  CONSTRAINT heist_theft_has_victim CHECK ((victim_id IS NOT NULL) = (stolen > 0)),
  CONSTRAINT heist_not_self CHECK (victim_id <> participant_id)
);
CREATE INDEX IF NOT EXISTS idx_heist_chests_victim ON heist_chests(victim_id) WHERE victim_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_heist_chests_round ON heist_chests(session_id, question_id);

-- The one definition of a player's score during a game. It is always calculated from the records, never stored and added to.
CREATE OR REPLACE VIEW participant_scores AS
SELECT p.id AS participant_id, p.session_id,
       (COALESCE((SELECT SUM(r.points_awarded) FROM responses r WHERE r.participant_id = p.id), 0)
      + COALESCE((SELECT SUM(c.gained + c.stolen) FROM heist_chests c WHERE c.participant_id = p.id), 0)
      - COALESCE((SELECT SUM(v.stolen) FROM heist_chests v WHERE v.victim_id = p.id), 0))::int AS score
  FROM participants p;
