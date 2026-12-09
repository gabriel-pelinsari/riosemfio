-- photos: one upload each. Public only once status = 'generated'.
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  ip_hash TEXT NOT NULL,
  is_test INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued', -- queued | classified | generated | rejected | failed
  is_rio INTEGER,
  ok INTEGER,            -- safe to show (no faces in focus, no nudity, no text spam)
  score_wires INTEGER,   -- 0-10 exposed electrical wires
  score_chaos INTEGER,   -- 0-10 visual chaos
  score_beauty INTEGER,  -- 0-10 how striking the photo is
  caption TEXT,
  error TEXT,
  generated_key TEXT,
  generated_at INTEGER
);
CREATE INDEX IF NOT EXISTS photos_status ON photos (status, is_test);
CREATE INDEX IF NOT EXISTS photos_gallery ON photos (status, generated_at);

-- counters: per-day budgets (gen:YYYY-MM-DD, upload:YYYY-MM-DD, classify:...).
CREATE TABLE IF NOT EXISTS counters (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 0
);
