-- Players the host removed from a game. The credential is kept so that the same browser cannot join that game again.
CREATE TABLE IF NOT EXISTS removed_players (
  session_id        INTEGER NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  resume_token_hash TEXT NOT NULL,
  PRIMARY KEY (session_id, resume_token_hash)
);
