import { withAccessKey } from './api.js';

/**
 * Sinkronisasi library Steam: pemanggil API, jadwal sync otomatis, dan penyaringan game yang
 * sengaja dihapus pengguna. Dipakai bersama oleh modal sync manual dan sync otomatis di App.
 */

/** Jarak minimum antar sync otomatis yang berhasil. */
export const STEAM_AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000;
/** Jeda sebelum mencoba lagi setelah gagal karena jaringan / server Steam (5xx). */
export const STEAM_RETRY_COOLDOWN_MS = 10 * 60 * 1000;
/** Jeda setelah gagal karena konfigurasi (key kosong/salah, profil privat): percuma diulang cepat. */
export const STEAM_CONFIG_RETRY_COOLDOWN_MS = 60 * 60 * 1000;
/** Seberapa sering tab yang tetap terbuka memeriksa apakah sudah waktunya sync. */
export const STEAM_AUTO_SYNC_CHECK_MS = 5 * 60 * 1000;

export class SteamSyncError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'SteamSyncError';
    this.status = status;
  }
}

/** Galat 4xx dari endpoint berarti pengaturan perlu diperbaiki pengguna, bukan gangguan sesaat. */
export function retryCooldownFor(status) {
  return status === 400 || status === 401 || status === 403 || status === 404
    ? STEAM_CONFIG_RETRY_COOLDOWN_MS
    : STEAM_RETRY_COOLDOWN_MS;
}

/**
 * Memanggil /api/steam-library. `apiKey` boleh kosong: server memakai STEAM_API_KEY miliknya.
 * Melempar SteamSyncError (status 0 untuk gangguan jaringan).
 */
export async function fetchSteamLibrary({
  steamIdOrUrl,
  apiKey = '',
  accessKey = '',
  includeFree = true,
  fetchImpl,
}) {
  const doFetch = fetchImpl || globalThis.fetch.bind(globalThis);
  const body = { steamIdOrUrl: String(steamIdOrUrl || '').trim(), includeFree: includeFree !== false };
  const trimmedKey = String(apiKey || '').trim();
  if (trimmedKey) body.apiKey = trimmedKey;

  let response;
  try {
    response = await doFetch('/api/steam-library', {
      method: 'POST',
      headers: withAccessKey({ 'Content-Type': 'application/json' }, accessKey),
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new SteamSyncError(err?.message || 'Tidak dapat menghubungi server.', 0);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new SteamSyncError(
      data?.error || `Gagal sinkronisasi Steam (HTTP ${response.status}).`,
      response.status
    );
  }
  return data;
}

/** Bentuk respons endpoint menjadi daftar record yang dimengerti mergeIntoLibrary. */
export function toIncomingSteamGames(data) {
  return (data?.games || []).map((g) => ({
    title: g.name,
    platforms: ['steam'],
    steam: g,
    playtimeMinutes: g.playtimeMinutes,
    lastPlayed: g.lastPlayed,
    headerImage: g.headerImage,
  }));
}

function toMillis(value) {
  if (value === null || value === undefined || value === '') return NaN;
  if (typeof value === 'number') return value;
  return Date.parse(value);
}

/**
 * Apakah sync otomatis perlu dijalankan sekarang?
 * - mati / belum ada SteamID tersimpan -> tidak;
 * - baru saja gagal (masih dalam masa tunggu) -> tidak;
 * - belum pernah sync, tanggal rusak, atau tanggal di masa depan (jam perangkat bergeser) -> ya;
 * - selain itu ya bila sudah lewat `interval`.
 */
export function isAutoSyncDue({
  enabled = true,
  steamId,
  lastSyncAt,
  lastAttemptAt,
  now = Date.now(),
  interval = STEAM_AUTO_SYNC_INTERVAL_MS,
  cooldown = STEAM_RETRY_COOLDOWN_MS,
}) {
  if (!enabled || !String(steamId || '').trim()) return false;

  const attempt = toMillis(lastAttemptAt);
  if (Number.isFinite(attempt) && now >= attempt && now - attempt < cooldown) return false;

  const last = toMillis(lastSyncAt);
  if (!Number.isFinite(last)) return true;
  if (last > now) return true;
  return now - last >= interval;
}

function steamAppIdOf(game) {
  const id = Number(game?.steam?.appid);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Buang game Steam yang sengaja dihapus pengguna agar tidak kembali pada sync berikutnya.
 * Pengecualian: bila game itu memang sudah ada di library (mis. ditambahkan ulang), tetap
 * diperbarui seperti biasa (waktu bermain dst.).
 */
export function pickSteamIncoming(games, incoming, dismissedIds = []) {
  const dismissed = new Set((dismissedIds || []).map(Number));
  if (dismissed.size === 0) return incoming;

  const inLibrary = new Set();
  for (const g of games) {
    const id = steamAppIdOf(g);
    if (id) inLibrary.add(id);
  }
  return incoming.filter((item) => {
    const id = steamAppIdOf(item);
    return !id || !dismissed.has(id) || inLibrary.has(id);
  });
}

/** Gabungkan appid Steam dari `games` ke daftar yang disembunyikan (tanpa duplikat). */
export function addDismissedSteamIds(current, games) {
  const set = new Set((current || []).map(Number));
  for (const g of games) {
    const id = steamAppIdOf(g);
    if (id) set.add(id);
  }
  return [...set];
}

/** Judul game dari Steam yang belum ada di library (berdasar appid), tanpa duplikat. */
export function newSteamTitles(games, incoming) {
  const inLibrary = new Set();
  for (const g of games) {
    const id = steamAppIdOf(g);
    if (id) inLibrary.add(id);
  }
  const seen = new Set();
  const titles = [];
  for (const item of incoming) {
    const id = steamAppIdOf(item);
    if (!id || inLibrary.has(id) || seen.has(id)) continue;
    seen.add(id);
    titles.push(item.title);
  }
  return titles;
}

/** Ringkas daftar judul untuk toast: "A, B, C dan 4 lainnya". */
export function summarizeTitles(titles, max = 3) {
  if (titles.length <= max) return titles.join(', ');
  return `${titles.slice(0, max).join(', ')} dan ${titles.length - max} lainnya`;
}
