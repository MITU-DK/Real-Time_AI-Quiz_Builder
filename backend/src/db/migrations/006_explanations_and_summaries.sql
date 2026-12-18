-- C2: an optional explanation per question (shown to players after the round) and C3: the cached weak-spots summary
-- of a finished game. Both are nullable, so existing rows are unchanged.
ALTER TABLE questions ADD COLUMN IF NOT EXISTS explanation TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'questions_explanation_length' AND conrelid = 'questions'::regclass) THEN
    ALTER TABLE questions ADD CONSTRAINT questions_explanation_length
      CHECK (explanation IS NULL OR char_length(explanation) BETWEEN 1 AND 500);
  END IF;
END $$;

-- Three bullet strings as a JSON array, and when they were written.
ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS weak_spots_summary JSONB;
ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS weak_spots_at TIMESTAMPTZ;
