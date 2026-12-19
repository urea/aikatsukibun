CREATE TABLE IF NOT EXISTS encore_youtube_dates (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  records TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(records)),
  retry_at INTEGER NOT NULL DEFAULT 0
) STRICT;
INSERT OR IGNORE INTO encore_youtube_dates(id) VALUES (1);
