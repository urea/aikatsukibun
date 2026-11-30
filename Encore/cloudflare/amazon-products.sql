CREATE TABLE IF NOT EXISTS encore_amazon_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload TEXT,
  fetched_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE IF NOT EXISTS encore_amazon_clicks_daily (
  date_jst TEXT PRIMARY KEY NOT NULL,
  clicks INTEGER NOT NULL CHECK (clicks >= 0)
) STRICT;
