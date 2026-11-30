import { fetchAmazonGroups } from './amazon-catalog.js';

const minute = 60_000;
const lifetime = 60 * minute;
const refreshAfter = 50 * minute;

function cached(row, now) {
  if (!row?.payload || now >= row.fetched_at + lifetime) return null;
  return { groups: JSON.parse(row.payload), fetchedAt: row.fetched_at, expiresAt: row.fetched_at + lifetime };
}

export async function getAmazonProducts(env, load = fetchAmazonGroups) {
  const db = env.ENCORE_DB;
  const now = Date.now();
  const read = () => db.prepare('SELECT payload, fetched_at FROM encore_amazon_cache WHERE id=1').first();
  const row = await read();
  const fresh = cached(row, now);
  if (fresh && now < row.fetched_at + refreshAfter) return fresh;
  if (!env.AMAZON_CREATORS_CLIENT_ID || !env.AMAZON_CREATORS_CLIENT_SECRET) return fresh;

  // All regions share one refresh. An expired lease cannot overwrite a newer result.
  const until = now + 90_000;
  const lease = await db.prepare(`
    INSERT INTO encore_amazon_cache (id, lease_until) VALUES (1, ?1)
    ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until,
      payload=CASE WHEN fetched_at>?2 THEN payload ELSE NULL END
    WHERE lease_until<=?3 AND retry_at<=?3 AND fetched_at<=?4 RETURNING failures
  `).bind(until, now - lifetime, now, now - refreshAfter).first();
  if (!lease) return cached(await read(), Date.now());
  try {
    const groups = await load(env);
    const saved = await db.prepare(`
      UPDATE encore_amazon_cache SET payload=?, fetched_at=?, lease_until=0, retry_at=0, failures=0
      WHERE id=1 AND lease_until=?
    `).bind(JSON.stringify(groups), now, until).run();
    if (!saved.meta.changes) return cached(await read(), Date.now());
    return { groups, fetchedAt: now, expiresAt: now + lifetime };
  } catch (error) {
    const delay = Math.max(error.retryDelay || 0, Math.min(30 * minute, minute * 2 ** Math.min(lease.failures, 5)));
    await db.prepare(`
      UPDATE encore_amazon_cache SET lease_until=0, retry_at=?, failures=failures+1
      WHERE id=1 AND lease_until=?
    `).bind(Date.now() + delay, until).run();
    console.warn('Amazon product refresh failed', Number(error.status) || 0);
    return cached(await read(), Date.now());
  }
}

export async function recordAmazonClick(db) {
  await db.prepare(`
    INSERT INTO encore_amazon_clicks_daily(date_jst, clicks) VALUES (date('now', '+9 hours'), 1)
    ON CONFLICT(date_jst) DO UPDATE SET clicks=clicks+1
  `).run();
}
