import defaultIds from '../videos.json' with { type: 'json' };

const day = 86400000;
const activeSources = `
  SELECT source_id FROM encore_shared_videos
  UNION SELECT value FROM json_each(?1)
  EXCEPT SELECT source_id FROM encore_shared_videos WHERE withdrawn = 1`;

export async function fetchBatch(ids, key, fetchImpl = fetch) {
  const query = new URLSearchParams({ part: 'snippet', id: ids.join(','), fields: 'items(id,snippet/publishedAt)' });
  const response = await fetchImpl('https://www.googleapis.com/youtube/v3/videos?' + query, {
    headers: { 'X-Goog-Api-Key': key }, redirect: 'manual', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('YouTube dates HTTP ' + response.status);
  const { items } = await response.json();
  if (!Array.isArray(items)) throw new Error('Missing YouTube items');
  return new Map(items.map(item => [item.id, item.snippet?.publishedAt]));
}

export async function syncDates(env, now = Date.now(), fetchImpl = fetch) {
  if (!env.YOUTUBE_API_KEY) return;
  const db = env.ENCORE_DB;
  const row = await db.prepare('UPDATE encore_youtube_dates SET retry_at = ?1 WHERE id=1 AND retry_at <= ?2 RETURNING records')
    .bind(now + 300000, now).first();
  if (!row) return;
  const prior = JSON.parse(row.records);
  const { results } = await db.prepare(activeSources).bind(JSON.stringify(defaultIds)).all();
  // Remove stale and withdrawn items even if Google is unavailable.
  const records = Object.fromEntries(results.map(r => r.source_id)
    .filter(id => prior[id]?.checked > now - 29 * day).map(id => [id, prior[id]]));
  const pending = results.map(r => r.source_id).filter(id => !(records[id]?.checked > now - (records[id]?.date ? 28 : 1) * day))
    .sort((a,b) => (records[a]?.checked || 0) - (records[b]?.checked || 0));
  try {
    for (let i = 0; i < Math.min(1000, pending.length); i += 50) {
      const ids = pending.slice(i, i + 50);
      const dates = await fetchBatch(ids, env.YOUTUBE_API_KEY, fetchImpl);
      for (const id of ids) {
        const date = dates.get(id);
        records[id] = { checked: now, date: Number.isFinite(Date.parse(date)) ? date : null };
      }
    }
  } finally {
    await db.prepare('UPDATE encore_youtube_dates SET records=?1 WHERE id=1 AND retry_at=?2')
      .bind(JSON.stringify(records), now + 300000).run();
  }
}

export async function readDates(db, now = Date.now()) {
  const [snapshot, blocked] = await db.batch([
    db.prepare('SELECT records, retry_at FROM encore_youtube_dates WHERE id=1'),
    db.prepare('SELECT DISTINCT source_id FROM encore_shared_videos WHERE withdrawn=1'),
  ]);
  const row = snapshot.results[0];
  const records = JSON.parse(row.records);
  for (const {source_id} of blocked.results) delete records[source_id];
  const dates = {};
  for (const [id, entry] of Object.entries(records)) {
    if (entry.date && entry.checked > now - 29 * day) dates[id] = entry.date;
  }
  return { dates, syncDue: now >= row.retry_at };
}
