-- The UNIQUE constraint on game_sessions.pin already provides this index.
DROP INDEX IF EXISTS idx_game_sessions_pin;

-- Stored answer options must be exactly four JSON strings, matching what the API accepts.
-- NOT VALID enforces the rule for every new or changed row without rejecting legacy rows;
-- the validation below promotes it to a fully trusted constraint when existing data conforms.
CREATE OR REPLACE FUNCTION quiz_options_valid(options jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_typeof(options) = 'array' AND jsonb_array_length(options) = 4
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(options) e
                     WHERE jsonb_typeof(e) <> 'string' OR btrim(e #>> '{}') = '')
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'questions_options_shape' AND conrelid = 'questions'::regclass) THEN
    ALTER TABLE questions ADD CONSTRAINT questions_options_shape CHECK (quiz_options_valid(options)) NOT VALID;
  END IF;
  BEGIN
    ALTER TABLE questions VALIDATE CONSTRAINT questions_options_shape;
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'Legacy questions with malformed options exist; the constraint applies to new rows only.';
  END;
END $$;
