-- A short lease lets several backend instances share the scheduler without repeating work.
-- claimed_by names the instance, claim_until is when another instance may take over.
ALTER TABLE game_sessions
  ADD COLUMN IF NOT EXISTS claimed_by TEXT,
  ADD COLUMN IF NOT EXISTS claim_until TIMESTAMPTZ;
