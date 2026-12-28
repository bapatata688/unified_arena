const RAW_API_BASE = import.meta.env.VITE_API_URL || '';
const API_BASE = RAW_API_BASE.replace(/\/+$/, '');

export const ARENA_WRITE_KEY_STORAGE = 'arena_write_key';

const responseCache = new Map();
const inFlightRequests = new Map();
let cacheEpoch = 0;
let fullResetEpoch = 0;

function normalizeCachePath(path) {
  if (!path) return '/';
  if (/^https?:\/\//i.test(path)) {
    try {
      const parsed = new URL(path);
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return path;
    }
  }
  return path.startsWith('/') ? path : `/${path}`;
}

function resolveInvalidationPrefixes(path) {
  const normalized = normalizeCachePath(path).split('?')[0];
  if (normalized.startsWith('/api/curriculum/reload')) {
    return null;
  }
  if (normalized.startsWith('/api/submit')) {
    return ['/api/telemetry', '/api/roadmap', '/api/tracks', '/api/progress/state'];
  }
  if (normalized.startsWith('/api/quiz/submit')) {
    return [
      '/api/quizzes',
      '/api/telemetry',
      '/api/roadmap',
      '/api/tracks',
      '/api/progress/state',
      '/api/modules/',
    ];
  }
  if (normalized.startsWith('/api/modules/progress')) {
    return ['/api/modules/', '/api/telemetry', '/api/roadmap', '/api/progress/state'];
  }
  if (normalized.startsWith('/api/roadmap/milestone')) {
    return ['/api/roadmap', '/api/progress/state'];
  }
  if (normalized.startsWith('/api/sessions')) {
    return ['/api/sessions', '/api/progress/state'];
  }
  if (normalized.startsWith('/api/progress/sync')) {
    return ['/api/progress/state', '/api/roadmap'];
  }
  return [];
}

export function invalidateApiCache(prefixes = null) {
  cacheEpoch += 1;
  if (prefixes == null) {
    fullResetEpoch = cacheEpoch;
    responseCache.clear();
    inFlightRequests.clear();
    return;
  }
  const list = Array.isArray(prefixes) ? prefixes : [prefixes];
  if (list.length === 0) return;
  const normalizedPrefixes = list.map((prefix) => normalizeCachePath(prefix));
  for (const key of responseCache.keys()) {
    if (normalizedPrefixes.some((prefix) => key.startsWith(prefix))) {
      responseCache.delete(key);
    }
  }
  for (const key of inFlightRequests.keys()) {
    if (normalizedPrefixes.some((prefix) => key.startsWith(prefix))) {
      inFlightRequests.delete(key);
    }
  }
}

export function apiUrl(path) {
  if (!path) return API_BASE || '';
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalizedPath}`;
}

export function getArenaWriteKey() {
  try {
    return localStorage.getItem(ARENA_WRITE_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setArenaWriteKey(key) {
  try {
    const trimmed = String(key || '').trim();
    if (trimmed) {
      localStorage.setItem(ARENA_WRITE_KEY_STORAGE, trimmed);
    } else {
      localStorage.removeItem(ARENA_WRITE_KEY_STORAGE);
    }
    invalidateApiCache(null);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function clearArenaWriteKey() {
  try {
    localStorage.removeItem(ARENA_WRITE_KEY_STORAGE);
    invalidateApiCache(null);
  } catch {
    // Ignore storage errors
  }
}

export function hasArenaWriteKey() {
  return Boolean(getArenaWriteKey());
}

export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const writeKey = getArenaWriteKey();
  if (writeKey && !headers.has('X-Arena-Key')) {
    headers.set('X-Arena-Key', writeKey);
  }
  const method = String(options.method || 'GET').toUpperCase();
  const res = await fetch(apiUrl(path), {
    ...options,
    headers,
  });
  if (res.ok && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const prefixes = resolveInvalidationPrefixes(path);
    if (prefixes === null) {
      invalidateApiCache(null);
    } else if (prefixes.length > 0) {
      invalidateApiCache(prefixes);
    }
  }
  return res;
}

export async function cachedApiJson(path, { ttlMs = 30_000, force = false } = {}) {
  const key = normalizeCachePath(path);
  const now = Date.now();

  if (!force && ttlMs > 0) {
    const cached = responseCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }
    if (cached) {
      responseCache.delete(key);
    }
  }

  if (!force && inFlightRequests.has(key)) {
    return inFlightRequests.get(key).promise;
  }

  const entry = {
    epoch: cacheEpoch,
    promise: null,
  };

  const requestPromise = (async () => {
    const res = await apiFetch(path);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    if (
      ttlMs > 0 &&
      inFlightRequests.get(key) === entry &&
      entry.epoch >= fullResetEpoch
    ) {
      responseCache.set(key, {
        data,
        expiresAt: Date.now() + ttlMs,
      });
    }
    return data;
  })().finally(() => {
    if (inFlightRequests.get(key) === entry) {
      inFlightRequests.delete(key);
    }
  });

  entry.promise = requestPromise;
  inFlightRequests.set(key, entry);
  return requestPromise;
}

export async function prefetchApiJson(path, { ttlMs = 30_000 } = {}) {
  try {
    await cachedApiJson(path, { ttlMs });
  } catch {
    // Silently swallow prefetch errors
  }
}

export async function fetchModuleFlow(arena, topicId) {
  if (!arena || !topicId) return null;
  return cachedApiJson(
    `/api/modules/${encodeURIComponent(arena)}/${encodeURIComponent(topicId)}/flow`,
    { ttlMs: 30_000 }
  );
}

export async function saveModuleProgress({
  arena,
  topicId,
  readingCompleted,
  videoCompleted,
}) {
  const body = { arena, topicId };
  if (typeof readingCompleted === 'boolean') body.readingCompleted = readingCompleted;
  if (typeof videoCompleted === 'boolean') body.videoCompleted = videoCompleted;

  const res = await apiFetch('/api/modules/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && res.status !== 401) {
    invalidateApiCache('/api/modules');
    invalidateApiCache('/api/telemetry');
    invalidateApiCache('/api/roadmap');
  }
  return {
    ok: res.ok,
    status: res.status,
    persisted: res.status === 401 ? false : Boolean(data.persisted ?? res.ok),
    ...data,
  };
}

export async function submitQuizAnswer({
  questionId,
  selectedOptionIds,
  notes = '',
  quizKind,
}) {
  const payload = {
    questionId,
    selectedOptionIds,
    ...(notes && notes.trim() ? { notes: notes.trim() } : {}),
    ...(quizKind ? { quizKind } : {}),
  };
  const res = await apiFetch('/api/quiz/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && res.status !== 401) {
    invalidateApiCache('/api/modules');
    invalidateApiCache('/api/telemetry');
    invalidateApiCache('/api/roadmap');
  }
  return {
    ok: res.ok,
    status: res.status,
    ...data,
  };
}

export function getChartUrl(chartType, format = 'svg', cacheBust = '') {
  const params = new URLSearchParams({ format });
  if (cacheBust !== '' && cacheBust !== null && cacheBust !== undefined) {
    params.set('t', String(cacheBust));
  }
  return apiUrl(`/api/analytics/charts/${encodeURIComponent(chartType)}?${params.toString()}`);
}

export function formatTime12h(hhmm) {
  if (hhmm == null) return '';
  const raw = String(hhmm).trim();
  if (!raw) return '';
  const ampmMatch = raw.match(/^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i);
  if (ampmMatch) {
    const h = Number(ampmMatch[1]);
    const m = ampmMatch[2];
    const suffix = ampmMatch[3].toUpperCase();
    return `${h === 0 ? 12 : h > 12 ? h - 12 : h}:${m} ${suffix}`;
  }
  const match = raw.match(/^([01]?\d|2[0-4]):([0-5]\d)$/);
  if (!match) return raw;
  const hours24 = Number(match[1]);
  const minutes = match[2];
  if (hours24 === 24 || hours24 === 0) return `12:${minutes} AM`;
  if (hours24 === 12) return `12:${minutes} PM`;
  if (hours24 > 12) return `${hours24 - 12}:${minutes} PM`;
  return `${hours24}:${minutes} AM`;
}

export function formatTextTimes12h(text) {
  if (!text) return '';
  return String(text).replace(
    /\b([01]?\d|2[0-4]):([0-5]\d)(?:\s*(AM|PM))?\b/gi,
    (_full, hStr, mStr, existingSuffix) => {
      if (existingSuffix) {
        return `${Number(hStr)}:${mStr} ${existingSuffix.toUpperCase()}`;
      }
      return formatTime12h(`${hStr.padStart(2, '0')}:${mStr}`);
    }
  );
}

export function extractYouTubeVideoId(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{6,20}$/.test(vParam)) return vParam;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const idx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (idx >= 0 && parts[idx + 1] && /^[a-zA-Z0-9_-]{6,20}$/.test(parts[idx + 1])) {
        return parts[idx + 1];
      }
    }
  } catch {
    const fallbackMatch = trimmed.match(/(?:v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{6,20})/);
    if (fallbackMatch) return fallbackMatch[1];
  }
  return null;
}
