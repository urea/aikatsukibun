import { syncDates, readDates } from './youtube-dates.js';
import { isEntryId } from '../model.js';
import defaultIds from '../videos.json' with { type: 'json' };

const productionOrigin = 'https://aikatsu-encore-kibun.vercel.app';
const localOrigin = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

// One statement increments all applicable counters, including separate clips of one source.
const increment = `
  WITH keys(key) AS (VALUES ('all'), (?1), (?2))
  INSERT INTO encore_metrics (key, first_day, visits, plays)
  SELECT key, ?1, ?2 IS NULL, ?2 IS NOT NULL FROM keys
  WHERE key IS NOT NULL AND (
    ?2 IS NULL OR (
      (?3 OR EXISTS (SELECT 1 FROM encore_shared_videos WHERE video_id = ?2))
      AND NOT EXISTS (SELECT 1 FROM encore_shared_videos
        WHERE withdrawn = 1 AND source_id = coalesce(
          (SELECT source_id FROM encore_shared_videos WHERE video_id = ?2), ?2))
    )
  )
  ON CONFLICT(key) DO UPDATE SET
    visits = visits + excluded.visits, plays = plays + excluded.plays
  RETURNING key, plays
`;

const publicCounts = `
  SELECT m.key, m.plays FROM encore_metrics m
  LEFT JOIN encore_shared_videos v ON v.video_id = m.key
  WHERE m.plays > 0 AND length(m.key) IN (11, 37)
    AND (v.video_id IS NOT NULL OR m.key IN (SELECT value FROM json_each(?1)))
    AND NOT EXISTS (SELECT 1 FROM encore_shared_videos
      WHERE withdrawn = 1 AND source_id = coalesce(v.source_id, m.key))
`;

export async function metrics(db, event, now = Date.now()) {
  const jstDay = offset => new Date(now + (9 + offset * 24) * 3600000).toISOString().slice(0, 10);
  const today = jstDay(0);
  const yesterday = jstDay(-1);
  const id = event?.id ?? null;
  const [counts, summary] = await db.batch([
    event ? db.prepare(increment).bind(today, id, Number(defaultIds.includes(id)))
      : db.prepare(publicCounts).bind(JSON.stringify(defaultIds)),
    db.prepare("SELECT * FROM encore_metrics WHERE key IN ('all', ?1, ?2)").bind(today, yesterday),
  ]);
  if (event && !counts.results.length) return null;
  const rows = new Map(summary.results.map(row => [row.key, row]));
  const all = rows.get('all');
  const previous = rows.get(yesterday);
  const trackedYesterday = all && all.first_day <= yesterday;
  const result = {
    asOf: new Date(now).toISOString(),
    firstDay: all?.first_day ?? null,
    today: rows.get(today)?.visits ?? 0,
    yesterday: trackedYesterday ? previous?.visits ?? 0 : null,
    total: all?.visits ?? 0,
    playsToday: rows.get(today)?.plays ?? 0,
    playsYesterday: trackedYesterday ? previous?.plays ?? 0 : null,
    plays: all?.plays ?? 0,
  };
  if (!event) result.byVideo = Object.fromEntries(counts.results.map(row => [row.key, row.plays]));
  if (id) {
    result.id = id;
    result.count = counts.results.find(row => row.key === id).plays;
  }
  return result;
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin');
    const url = new URL(request.url);
    if (url.pathname !== '/metrics') return new Response(null, { status: 404 });
    const local = localOrigin.test(url.origin) && localOrigin.test(origin);
    if (origin !== productionOrigin && !local && (origin || request.method !== 'GET')) {
      return new Response(null, { status: 403 });
    }
    const headers = {
      'Access-Control-Allow-Origin': origin || productionOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      'Cache-Control': 'no-store',
      'Vary': 'Origin',
    };
    const error = status => new Response(null, { status, headers });
    if (request.method === 'OPTIONS') return error(204);
    let event;
    if (request.method === 'POST') {
      if (!/^(application\/json|text\/plain)(;|$)/i.test(request.headers.get('Content-Type'))) return error(415);
      const length = Number(request.headers.get('Content-Length'));
      if (!length || length > 256) return error(413);
      event = await request.json().catch(() => null);
      const visit = event?.type === 'visit' && Object.keys(event).length === 1;
      const play = event?.type === 'play' && isEntryId(event.id) && Object.keys(event).length === 2;
      if (!visit && !play) return error(400);
    } else if (request.method !== 'GET') return error(405);
    try {
      if (!event) {
        const totals = env.TOTALS.get(env.TOTALS.idFromName('library'));
        const result = await totals.fetch('https://internal/metrics');
        return new Response(result.body, { status: result.status, headers: { ...headers, 'Content-Type': 'application/json' } });
      }
      const data = await metrics(env.ENCORE_DB, event);
      return data ? Response.json(data, { headers }) : error(404);
    } catch {
      return error(503);
    }
  },
};

const minute = 60_000;
// A single durable instance coordinates readers in every region. No per-client D1 fallback.
export class LibraryTotals {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch() {
    if (!this.pending) {
      this.pending = this.snapshot(Date.now()).finally(() => { this.pending = null; });
    }
    const data = await this.pending;
    return data ? Response.json(data) : new Response(null, { status: 503 });
  }

  async snapshot(now) {
    const { storage } = this.state;
    const env = this.env;
    const db = env.ENCORE_DB;
    const saved = await storage.get('snapshot') || {};
    let { counts, dates, datesAt = 0, retryAt = 0, failed = false } = saved;
    const expired = !counts || now - Date.parse(counts.asOf) >= 15 * minute;
    const datesDue = env.YOUTUBE_API_KEY && now - datesAt >= 5 * minute;
    if (now >= retryAt && (expired || datesDue)) {
      if (expired) {
        try {
          counts = await metrics(db, null, now);
          failed = false;
        } catch {
          failed = true;
          retryAt = now + 5 * minute;
          console.warn('Serving saved library totals after D1 failure');
        }
      }
      if (datesDue && !failed) {
        try {
          const result = await readDates(db, now);
          dates = result.dates;
          datesAt = now;
          if (result.syncDue) this.state.waitUntil(syncDates(env, now));
        } catch {
          retryAt = now + 5 * minute;
          console.warn('YouTube dates unavailable');
        }
      }
      if (now - datesAt >= 1440 * minute) dates = undefined;
      await storage.put('snapshot', { counts, dates, datesAt, retryAt, failed });
    }
    if (!counts) return null;
    return {
      ...counts, stale: failed || now - Date.parse(counts.asOf) >= 15 * minute,
      dates: now - datesAt < 1440 * minute ? dates : undefined,
    };
  }
}
