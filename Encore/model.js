import { normalizeAuthorUrl } from './youtube-author.js';
import { getControllerLayout } from './controller-layouts.js';

// 保存データとURLの境界処理。保存領域はstorage.jsで通常版と分離する。
export const DEFAULT_VIDEO_ID = null;
export const SETTINGS_KEY = 'aikatsu_settings_v2';
export const SHARED_BROWSE_CACHE_SECONDS = 300;
export const SHARED_STATUS_CACHE_SECONDS = 60;
export const SHARED_DAILY_LIMIT = 'daily_request_limit';
export const DEFAULT_SETTINGS = Object.freeze({ sound: true, soundVolume: 35, videoVolume: 70, muted: false, youtubeControls: true, vibration: true, effects: true, padLayout: 'aikatsu', controlSide: 'right', appearance: 'dark', shuffleCategory: 'all', libraryExcludeOther: false, libraryShowMisc: false, libraryCategory: 'encore' });
export const VIDEO_CATEGORIES = Object.freeze({ encore: 'アイカツE', other: 'その他アイカツ', misc: 'その他の動画' });
export const isVideoCategory = value => typeof value === 'string' && Object.hasOwn(VIDEO_CATEGORIES, value);
export const categoryLabel = value => isVideoCategory(value) ? VIDEO_CATEGORIES[value] : '未分類';
export const isVideoOrientation = value => value === 'standard' || value === 'portrait';

export function isPlayableVideo(video) {
  if (!video || typeof video !== 'object' || Array.isArray(video)) return false;
  return typeof video.playable === 'boolean' ? video.playable : video.category !== 'misc';
}

export const isVideoId = value => typeof value === 'string' && value.length === 11 && /^[\w-]{11}$/.test(value);
export const isEntryId = value => isVideoId(value) || (typeof value === 'string' && value.length === 37 && /^clip_[0-9a-f]{32}$/.test(value));
export const uniqueIds = values => [...new Set(Array.isArray(values) ? values.filter(isEntryId) : [])];

export function videoIdFor(id, data) {
  if (!isEntryId(id)) return null;
  if (isVideoId(id)) return data?.videoId === undefined || data.videoId === id ? id : null;
  return isVideoId(data?.videoId) ? data.videoId : null;
}

export function extractVideoId(input) {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (isVideoId(value)) return value;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    const host = url.hostname.toLowerCase();
    const parts = url.pathname.split('/').filter(Boolean);
    let id;
    if (['youtu.be', 'www.youtu.be'].includes(host)) id = parts[0];
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com', 'youtube-nocookie.com'].includes(host)) {
      id = url.pathname === '/watch' ? url.searchParams.get('v') : ['embed', 'shorts', 'live', 'v'].includes(parts[0]) ? parts[1] : null;
    }
    return isVideoId(id) ? id : null;
  } catch { return null; }
}

export function readSaved(storage, key, fallback) {
  try { const value = JSON.parse(storage.getItem(key)); return value ?? fallback; }
  catch { return fallback; }
}

export function normalizeCustomVideos(value) {
  const seen = new Set();
  if (!Array.isArray(value)) return [];
  return value.filter(item => item && videoIdFor(item.id, item) && !seen.has(item.id) && seen.add(item.id)).map(item => ({
    id: item.id, ...normalizeVideoMetadata(item),
    title: typeof item.title === 'string' ? item.title.slice(0, 500) : `追加した動画 (${item.id})`,
    ...(typeof item.revision === 'string' && /^[0-9a-f]{32}$/.test(item.revision) ? { revision: item.revision } : {}),
  }));
}

export function normalizeVideoMetadata(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const data = {};
  if (isVideoId(value.videoId)) data.videoId = value.videoId;
  if (isVideoCategory(value.category)) data.category = value.category;
  if (typeof value.playable === 'boolean') data.playable = value.playable;
  if (isVideoOrientation(value.orientation)) data.orientation = value.orientation;
  const limits = { title: 500, mode: 100, difficulty: 40, idol: 100, author: 200, authorHandle: 200 };
  for (const [key, limit] of Object.entries(limits)) {
    if (typeof value[key] === 'string') data[key] = value[key].slice(0, limit);
  }
  const authorUrl = normalizeAuthorUrl(value.authorUrl);
  if (authorUrl) data.authorUrl = authorUrl;
  if (['クリア', 'フルコンボ', 'オールパーフェクト'].includes(value.result)) data.result = value.result;
  const validStart = value.startSeconds === null || (Number.isSafeInteger(value.startSeconds) && value.startSeconds >= 0);
  const validEnd = value.endSeconds === null || (Number.isSafeInteger(value.endSeconds) && value.endSeconds > (value.startSeconds ?? 0));
  if (validStart && validEnd) {
    data.startSeconds = value.startSeconds;
    data.endSeconds = value.endSeconds;
  }
  return data;
}

export function normalizeSettings(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of ['sound', 'muted', 'youtubeControls', 'vibration', 'effects', 'libraryExcludeOther', 'libraryShowMisc']) if (typeof source[key] === 'boolean') settings[key] = source[key];
  if (source.shuffleCategory === 'all' || isVideoCategory(source.shuffleCategory)) settings.shuffleCategory = source.shuffleCategory;
  else if (source.shuffleExcludeOther === true) settings.shuffleCategory = 'encore';
  if (isVideoCategory(source.libraryCategory)) settings.libraryCategory = source.libraryCategory;
  else if (settings.libraryShowMisc) settings.libraryCategory = 'misc';
  for (const key of ['soundVolume', 'videoVolume']) if (typeof source[key] === 'number' && Number.isFinite(source[key])) settings[key] = Math.round(Math.max(0, Math.min(100, source[key])));
  settings.padLayout = getControllerLayout(source.padLayout).id;
  if (source.controlSide === 'left' || source.controlSide === 'right') settings.controlSide = source.controlSide;
  if (['dark', 'light', 'pink', 'system'].includes(source.appearance)) settings.appearance = source.appearance;
  return settings;
}

export function chooseRandom(ids, current, recent = [], random = Math.random) {
  const all = uniqueIds(ids);
  const others = all.filter(id => id !== current);
  const fresh = others.filter(id => !recent.includes(id));
  const candidates = fresh.length ? fresh : others.length ? others : all;
  return candidates.length ? candidates[Math.min(candidates.length - 1, Math.max(0, Math.floor(random() * candidates.length)))] : null;
}

export function formatTime(seconds) {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

export function displayTitle(title) {
  // 「アイカツ！INVITATION」などの曲名を保ち、区切り線がある作品名だけを省く。
  return title.trim().replace(/^【(?:\d+p|アイカツ[^】]*)】\s*/, '').replace(/^アイカツ[！!]?\s*[－—-]\s*/, '').trim() || title;
}
