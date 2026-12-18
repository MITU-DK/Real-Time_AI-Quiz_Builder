-- The public library: a teacher can publish a quiz, and others can find it and copy it into their own account.

-- NULL means private, which is what every existing quiz stays. Kept to whole milliseconds so that a page cursor is exact.
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS copied_from INTEGER REFERENCES quizzes(id) ON DELETE SET NULL;

-- Newest first, for browsing and for reading the next page.
CREATE INDEX IF NOT EXISTS idx_quizzes_published ON quizzes (published_at DESC, id DESC) WHERE published_at IS NOT NULL AND archived_at IS NULL;
-- The words of a text, for the index and for the search alike. 'simple' does not assume a language; searches match the start
-- of a word instead of its stem. Punctuation becomes a space first: the parser would otherwise keep "node.js" as one host
-- name and read "1914-1918" as 1914 and minus 1918.
CREATE OR REPLACE FUNCTION quiz_words(words TEXT) RETURNS tsvector LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT to_tsvector('simple'::regconfig, translate(words, $p$!"#$%&'()*+,-./:;<=>?@[\]^_`{|}~$p$, repeat(' ', 32)))
$$;
CREATE INDEX IF NOT EXISTS idx_quizzes_search ON quizzes USING GIN (quiz_words(title || ' ' || topic))
  WHERE published_at IS NOT NULL AND archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_quizzes_copied_from ON quizzes (copied_from) WHERE copied_from IS NOT NULL;
