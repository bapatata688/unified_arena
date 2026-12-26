const RAW_API_BASE = import.meta.env.VITE_API_URL || '';
const API_BASE = RAW_API_BASE.replace(/\/+$/, '');

export const ARENA_WRITE_KEY_STORAGE = 'arena_write_key';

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
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function clearArenaWriteKey() {
  try {
    localStorage.removeItem(ARENA_WRITE_KEY_STORAGE);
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
  return fetch(apiUrl(path), {
    ...options,
    headers,
  });
}
