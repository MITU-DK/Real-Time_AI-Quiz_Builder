-- The quiz builder: five question types, question images, and versions of a quiz that was already played.

ALTER TABLE questions ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'single';
-- The key of a type that has no single correct option: multi [0,2], order [2,0,1] (the right sequence of the stored
-- options), text ["paris"] (accepted answers). NULL for single and true_false, which keep correct_option_index.
ALTER TABLE questions ADD COLUMN IF NOT EXISTS answer JSONB;
ALTER TABLE questions ALTER COLUMN correct_option_index DROP NOT NULL;

-- Images live in the database so that every backend instance can serve them. Their random id is their address.
CREATE TABLE IF NOT EXISTS question_images (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mime       TEXT NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
  bytes      BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_question_images_host ON question_images (host_id, created_at);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS image_id UUID REFERENCES question_images(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_questions_image ON questions (image_id) WHERE image_id IS NOT NULL;

-- Set on the archived copy that keeps the questions past games were played with; points at the live quiz.
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS version_of INTEGER REFERENCES quizzes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_quizzes_version_of ON quizzes (version_of) WHERE version_of IS NOT NULL;

-- What a player sent when it is not one option number: [0,2], [2,0,1] or "Paris".
ALTER TABLE responses ADD COLUMN IF NOT EXISTS given JSONB;
ALTER TABLE responses ALTER COLUMN selected_option_index DROP NOT NULL;
ALTER TABLE attempt_answers ADD COLUMN IF NOT EXISTS given JSONB;
ALTER TABLE attempt_answers ALTER COLUMN selected_option_index DROP NOT NULL;

-- True when `list` is a JSON array of different whole numbers from 0 to size - 1.
CREATE OR REPLACE FUNCTION distinct_option_numbers(list jsonb, size integer) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF list IS NULL OR jsonb_typeof(list) <> 'array' THEN RETURN false; END IF;
  RETURN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(list) e
                     WHERE CASE WHEN jsonb_typeof(e) = 'number' THEN (e #>> '{}')::numeric % 1 <> 0 OR (e #>> '{}')::numeric NOT BETWEEN 0 AND size - 1 ELSE true END)
     AND (SELECT count(*) = count(DISTINCT e) FROM jsonb_array_elements(list) e);
END $$;

-- How typed answers are compared: case, outer and repeated spaces, and full-width letters do not matter.
CREATE OR REPLACE FUNCTION plain_answer(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(btrim(regexp_replace(normalize(value, NFKC), '\s+', ' ', 'g')))
$$;

-- The one place an answer is judged, used by live games and homework. NULL means the answer does not fit the question
-- (wrong shape, an option that does not exist, nothing chosen) and must not be stored.
CREATE OR REPLACE FUNCTION grade_answer(type text, correct_option_index integer, answer jsonb, options jsonb, given jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE size integer := jsonb_array_length(options);
BEGIN
  IF given IS NULL THEN RETURN NULL; END IF;
  IF type IN ('single', 'true_false') THEN
    IF NOT distinct_option_numbers(jsonb_build_array(given), size) THEN RETURN NULL; END IF;
    RETURN (given #>> '{}')::numeric = correct_option_index;
  ELSIF type = 'multi' THEN
    IF NOT distinct_option_numbers(given, size) OR jsonb_array_length(given) = 0 THEN RETURN NULL; END IF;
    RETURN given @> answer AND answer @> given;
  ELSIF type = 'order' THEN
    IF NOT distinct_option_numbers(given, size) OR jsonb_array_length(given) <> size THEN RETURN NULL; END IF;
    RETURN given = answer;
  ELSIF type = 'text' THEN
    IF jsonb_typeof(given) <> 'string' OR char_length(given #>> '{}') > 100 OR btrim(given #>> '{}') = '' THEN RETURN NULL; END IF;
    RETURN EXISTS (SELECT 1 FROM jsonb_array_elements_text(answer) accepted WHERE plain_answer(accepted) = plain_answer(given #>> '{}'));
  END IF;
  RETURN NULL;
END $$;

-- A question must be gradable: its options and key have to match its type. The search path is pinned because a restored
-- dump checks constraints with an empty one, and this function calls another of ours.
CREATE OR REPLACE FUNCTION question_gradable(type text, options jsonb, correct_option_index integer, answer jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path FROM CURRENT AS $$
DECLARE size integer;
BEGIN
  IF jsonb_typeof(options) <> 'array' THEN RETURN false; END IF;
  size := jsonb_array_length(options);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(options) e WHERE jsonb_typeof(e) <> 'string' OR btrim(e #>> '{}') = '') THEN RETURN false; END IF;
  IF type IN ('single', 'true_false') THEN
    RETURN answer IS NULL AND size BETWEEN 2 AND (CASE type WHEN 'single' THEN 4 ELSE 2 END) AND COALESCE(correct_option_index BETWEEN 0 AND size - 1, false);
  END IF;
  IF correct_option_index IS NOT NULL OR answer IS NULL OR jsonb_typeof(answer) <> 'array' THEN RETURN false; END IF;
  IF type = 'text' THEN
    RETURN size = 0 AND jsonb_array_length(answer) BETWEEN 1 AND 5
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(answer) e WHERE jsonb_typeof(e) <> 'string' OR btrim(e #>> '{}') = '');
  END IF;
  IF NOT distinct_option_numbers(answer, size) THEN RETURN false; END IF;
  IF type = 'multi' THEN RETURN size BETWEEN 2 AND 4 AND jsonb_array_length(answer) >= 1; END IF;
  IF type = 'order' THEN RETURN size BETWEEN 3 AND 4 AND jsonb_array_length(answer) = size; END IF;
  RETURN false;
END $$;

-- As in migration 002: enforced for every new or changed row, and promoted to trusted when the stored rows conform.
DO $$
BEGIN
  ALTER TABLE questions DROP CONSTRAINT IF EXISTS questions_options_shape;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'questions_gradable' AND conrelid = 'questions'::regclass) THEN
    ALTER TABLE questions ADD CONSTRAINT questions_gradable CHECK (question_gradable(type, options, correct_option_index, answer)) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'responses_has_answer' AND conrelid = 'responses'::regclass) THEN
    ALTER TABLE responses ADD CONSTRAINT responses_has_answer CHECK (selected_option_index IS NOT NULL OR given IS NOT NULL);
    ALTER TABLE attempt_answers ADD CONSTRAINT attempt_answers_has_answer CHECK (selected_option_index IS NOT NULL OR given IS NOT NULL);
  END IF;
  BEGIN
    ALTER TABLE questions VALIDATE CONSTRAINT questions_gradable;
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'Legacy questions with malformed options exist; the constraint applies to new rows only.';
  END;
END $$;
