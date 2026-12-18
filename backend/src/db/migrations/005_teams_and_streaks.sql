-- Team mode and the streak bonus. Both are optional per game and default to "off", so existing rows are unchanged.

-- 0 means no teams; otherwise 2 to 4 teams named Team 1..Team 4.
ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS team_count SMALLINT NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'game_sessions_team_count_check' AND conrelid = 'game_sessions'::regclass) THEN
    ALTER TABLE game_sessions ADD CONSTRAINT game_sessions_team_count_check CHECK (team_count = 0 OR team_count BETWEEN 2 AND 4);
  END IF;
END $$;

-- Zero-based team number of a participant, NULL when the game has no teams.
ALTER TABLE participants ADD COLUMN IF NOT EXISTS team_index SMALLINT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'participants_team_index_check' AND conrelid = 'participants'::regclass) THEN
    ALTER TABLE participants ADD CONSTRAINT participants_team_index_check CHECK (team_index IS NULL OR team_index BETWEEN 0 AND 3);
  END IF;
END $$;

-- Consecutive correct answers up to and including this one (0 for a wrong answer) and the bonus it earned.
-- points_awarded already includes the bonus, so every existing score sum stays correct.
ALTER TABLE responses ADD COLUMN IF NOT EXISTS streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE responses ADD COLUMN IF NOT EXISTS streak_bonus INTEGER NOT NULL DEFAULT 0;
