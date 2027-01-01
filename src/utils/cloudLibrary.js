import { SAMPLE_LIBRARY } from '../data/sampleLibrary.js';
import { mergeTwoRecords } from './dedup.js';
import { hashValue } from './hash.js';
import { normalizeTitle } from './normalize.js';

/**
 * Logika sinkron library lengkap ke cloud (Vercel Blob) tanpa saling menimpa antar browser.
 *
 * Dasarnya merge TIGA ARAH: lokal (yang ada di browser ini), remote (yang ada di cloud sekarang),
 * dan base (kondisi cloud saat browser ini terakhir sinkron). Base-lah yang membedakan
 * "game ini dihapus" dari "game ini baru", jadi tidak perlu catatan penghapusan terpisah.
 *
 * Aturan per game (id yang sama):
 *   sama di dua sisi                  -> ambil
 *   hanya satu sisi yang berubah      -> ambil sisi yang berubah
 *   dua-duanya berubah                -> yang updatedAt-nya lebih baru (seri: lokal)
 * Game hanya di satu sisi:
 *   tidak ada di base (baru)          -> ditambahkan
 *   ada di base (sisi lain menghapus) -> dihapus, KECUALI sudah diedit setelahnya (edit mengalahkan hapus)
 */

export const SYNCED_SETTING_KEYS = [
  'dismissedEpic',
  'dismissedSteam',
  'notDuplicates',
  'lastSteamId',
  'steamIncludeFree',
  'autoSteamSync',
  'lastSteamSyncAt',
];

export const MASS_DELETE_MIN = 10;
export const MASS_DELETE_RATIO = 0.5;

const BASE_KEY = 'game-library-hub:v1:cloud';

// ---------- data contoh ----------

const sampleKey = (g) =>
  `${String(g?.title || '').toLowerCase()}|${g?.steam?.appid || ''}|${g?.epic?.appName || g?.epic?.catalogItemId || ''}`;
const SAMPLE_KEYS = new Set(SAMPLE_LIBRARY.map(sampleKey));

/**
 * True bila library kosong atau hanya berisi data contoh bawaan. Browser baru selalu mulai dari
 * data contoh; itu tidak boleh dianggap library pengguna (tidak diunggah, tidak dianggap "menghapus").
 */
export function isSampleOnly(games) {
  return games.every((g) => SAMPLE_KEYS.has(sampleKey(g)));
}

// ---------- hash & payload ----------

export function recordHash(game) {
  return hashValue(game);
}

export function hashRecords(games) {
  const out = {};
  for (const g of games) out[g.id] = recordHash(g);
  return out;
}

const sortedUnique = (list, numeric) =>
  [...new Set(list)].sort(numeric ? (a, b) => a - b : undefined);

/** Ambil hanya pengaturan yang disinkronkan (tanpa Kunci Akses), dengan daftar yang terurut. */
export function pickSyncedSettings(settings = {}) {
  const out = {};
  for (const key of SYNCED_SETTING_KEYS) {
    if (settings[key] === undefined || settings[key] === null) continue;
    if (key === 'dismissedEpic' || key === 'notDuplicates') out[key] = sortedUnique(settings[key].map(String), false);
    else if (key === 'dismissedSteam') out[key] = sortedUnique(settings[key].map(Number), true);
    else out[key] = settings[key];
  }
  return out;
}

export function buildPayload(games, settings) {
  return { version: 1, games, settings: pickSyncedSettings(settings) };
}

export function payloadHash(games, settings) {
  return hashValue({ games, settings: pickSyncedSettings(settings) });
}

// ---------- base (kondisi cloud saat sinkron terakhir) ----------

export function loadCloudBase() {
  try {
    const raw = localStorage.getItem(BASE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.hashes && typeof parsed.hashes === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCloudBase(games, settings) {
  try {
    localStorage.setItem(
      BASE_KEY,
      JSON.stringify({
        v: 1,
        syncedAt: new Date().toISOString(),
        hashes: hashRecords(games),
        settings: pickSyncedSettings(settings),
      })
    );
  } catch {
    // Gagal menyimpan base hanya berarti sinkron berikutnya memakai gabungan penuh (aman).
  }
}

export function clearCloudBase() {
  try {
    localStorage.removeItem(BASE_KEY);
  } catch {
    // abaikan
  }
}

// ---------- merge pengaturan ----------

function mergeSet(local = [], remote = [], base = []) {
  const L = new Set(local);
  const R = new Set(remote);
  const B = new Set(base);
  const out = new Set();
  // Dipertahankan bila kedua sisi punya, atau baru ditambahkan oleh sisi itu (tidak ada di base).
  // Yang ada di base tetapi hilang di salah satu sisi berarti sengaja dihapus (mis. "Pulihkan").
  for (const v of L) if (R.has(v) || !B.has(v)) out.add(v);
  for (const v of R) if (L.has(v) || !B.has(v)) out.add(v);
  return [...out];
}

function mergeScalar(local, remote, base) {
  if (local === remote) return local;
  if (remote === base) return local; // hanya lokal yang berubah
  if (local === base) return remote; // hanya remote yang berubah
  return local; // dua-duanya berubah: lokal menang
}

export function mergeSettings({ local = {}, remote = {}, base = null }) {
  const b = base || {};
  const out = {};

  const epic = mergeSet(local.dismissedEpic, remote.dismissedEpic, b.dismissedEpic);
  const steam = mergeSet(local.dismissedSteam, remote.dismissedSteam, b.dismissedSteam);
  if (epic.length || local.dismissedEpic || remote.dismissedEpic) out.dismissedEpic = epic;
  if (steam.length || local.dismissedSteam || remote.dismissedSteam) out.dismissedSteam = steam;
  const notDup = mergeSet(local.notDuplicates, remote.notDuplicates, b.notDuplicates);
  if (notDup.length || local.notDuplicates || remote.notDuplicates) out.notDuplicates = notDup;

  for (const key of ['lastSteamId', 'steamIncludeFree', 'autoSteamSync']) {
    const value = mergeScalar(local[key], remote[key], b[key]);
    if (value !== undefined) out[key] = value;
  }

  // Waktu sync Steam: ambil yang terbaru, sehingga sync di satu browser menunda sync di browser lain.
  const times = [local.lastSteamSyncAt, remote.lastSteamSyncAt]
    .filter((t) => Number.isFinite(Date.parse(t)))
    .sort((a, b2) => Date.parse(a) - Date.parse(b2));
  if (times.length) out.lastSteamSyncAt = times[times.length - 1];

  return pickSyncedSettings(out);
}

// ---------- merge library ----------

const time = (g) => {
  const t = Date.parse(g?.updatedAt);
  return Number.isFinite(t) ? t : 0;
};

const titleKey = (g) => g?.normalizedKey || normalizeTitle(g?.title || '');

/** Game yang HANYA ada di Epic (tanpa sisi Steam). */
function isEpicOnly(g) {
  return (
    !g?.steam &&
    Array.isArray(g?.platforms) &&
    g.platforms.includes('epic') &&
    !g.platforms.includes('steam')
  );
}

/**
 * Dua game Epic dianggap produk berbeda bila keduanya punya ID Epic dan nilainya tidak sama
 * (mis. dua edisi yang dibeli terpisah). Tanpa ID di salah satunya, judul yang sama dianggap game yang sama.
 */
function isDistinctEpicProduct(a, b) {
  const ea = a.epic || {};
  const eb = b.epic || {};
  if (ea.catalogItemId && eb.catalogItemId && ea.catalogItemId !== eb.catalogItemId) return true;
  if (ea.appName && eb.appName && ea.appName !== eb.appName) return true;
  return false;
}

function sameEntity(a, b) {
  const sa = a.steam?.appid;
  const sb = b.steam?.appid;
  if (sa && sb && Number(sa) === Number(sb)) return true;
  const ea = a.epic;
  const eb = b.epic;
  if (ea && eb) {
    if (ea.catalogItemId && ea.catalogItemId === eb.catalogItemId) return true;
    if (ea.appName && ea.appName === eb.appName) return true;
  }
  // Game Epic dari daftar Epic cloud dibuat dengan id ACAK di setiap browser, jadi dua browser yang
  // sama-sama memuat daftar itu punya game yang sama dengan id berbeda. Epic-only berjudul sama
  // dianggap satu game. Hanya Epic-only: pasangan hasil "Pisahkan" (Steam-only + Epic-only) tidak
  // tergabung lagi, dan produk Steam berbeda yang judulnya mirip tetap terpisah.
  if (isEpicOnly(a) && isEpicOnly(b)) {
    const key = titleKey(a);
    if (key && key === titleKey(b) && !isDistinctEpicProduct(a, b)) return true;
  }
  return false;
}

/** Urutan memilih game yang dipertahankan: data pengguna terbanyak, terbaru, lalu id terkecil (deterministik). */
function keepOrder(a, b) {
  const score = (g) =>
    (g.status && g.status !== 'unplayed' ? 1 : 0) +
    (g.rating !== null && g.rating !== undefined ? 1 : 0) +
    (String(g.notes || '').trim() ? 1 : 0) +
    (g.manualPlaytimeMinutes != null ? 1 : 0);
  return (
    score(b) - score(a) ||
    (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) ||
    String(a.id).localeCompare(String(b.id))
  );
}

/**
 * Merapikan game Epic-only berjudul sama yang SUDAH terlanjur dobel (di cloud maupun lokal).
 * Pemenang dipilih deterministik sehingga semua browser sampai pada hasil yang sama.
 * Mengembalikan daftar baru (atau daftar yang sama bila tidak ada yang dobel).
 */
export function collapseEpicDuplicates(games, stats = null) {
  const groups = new Map();
  for (const g of games) {
    if (!isEpicOnly(g)) continue;
    const key = titleKey(g);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(g);
  }

  const dropped = new Set();
  const replaced = new Map();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const ordered = [...members].sort(keepOrder);
    let keep = ordered[0];
    let changed = false;
    for (const other of ordered.slice(1)) {
      if (isDistinctEpicProduct(keep, other)) continue;
      keep = mergeTwoRecords(keep, other);
      dropped.add(other.id);
      changed = true;
      if (stats) stats.collapsed += 1;
    }
    if (changed) replaced.set(ordered[0].id, keep);
  }

  if (dropped.size === 0) return games;
  return games.filter((g) => !dropped.has(g.id)).map((g) => replaced.get(g.id) || g);
}

/**
 * Gabungkan library lokal dan remote. `base` boleh null (belum pernah sinkron): hasilnya gabungan
 * penuh tanpa ada yang dihapus.
 *
 * Mengembalikan { games, settings, stats, guard }. `guard` terisi bila gabungan akan membuang
 * banyak game sekaligus (kemungkinan tidak disengaja) sehingga pemanggil harus meminta konfirmasi.
 */
export function mergeLibraries({ local, remote, base = null }) {
  const baseHashes = base?.hashes || {};
  const L = new Map(local.games.map((g) => [g.id, g]));
  const R = new Map(remote.games.map((g) => [g.id, g]));

  const stats = {
    addedFromRemote: 0,
    updatedFromRemote: 0,
    removedByRemote: 0,
    addedFromLocal: 0,
    updatedFromLocal: 0,
    removedByLocal: 0,
    keptEditedOverDelete: 0,
    collapsed: 0,
  };

  const out = [];
  const newRemote = [];
  const newLocal = [];

  // Urutan: urutan remote dulu (stabil antar browser), lalu game yang hanya ada di lokal.
  const ids = [...R.keys(), ...[...L.keys()].filter((id) => !R.has(id))];
  for (const id of ids) {
    const l = L.get(id);
    const r = R.get(id);
    const baseHash = baseHashes[id];

    if (l && r) {
      const lh = recordHash(l);
      const rh = recordHash(r);
      if (lh === rh || baseHash === rh) {
        out.push(l);
        if (lh !== rh) stats.updatedFromLocal += 1;
      } else if (baseHash === lh) {
        out.push(r);
        stats.updatedFromRemote += 1;
      } else if (time(r) > time(l)) {
        out.push(r);
        stats.updatedFromRemote += 1;
      } else {
        out.push(l);
        stats.updatedFromLocal += 1;
      }
    } else if (l) {
      if (baseHash === undefined) newLocal.push(l);
      else if (recordHash(l) !== baseHash) {
        out.push(l); // diedit di sini, dihapus di cloud: edit menang
        stats.keptEditedOverDelete += 1;
      } else stats.removedByRemote += 1;
    } else if (r) {
      if (baseHash === undefined) newRemote.push(r);
      else if (recordHash(r) !== baseHash) {
        out.push(r); // dihapus di sini, diedit di cloud: edit menang
        stats.keptEditedOverDelete += 1;
      } else stats.removedByLocal += 1;
    }
  }

  // Game baru dari remote masuk apa adanya (di cloud sudah rapi). Game baru dari lokal dicocokkan
  // dengan identitas kuat (Steam appid / ID Epic) agar tidak dobel bila dua browser sama-sama
  // menarik game yang sama. Sengaja TIDAK mencocokkan lewat judul: itu akan menggabungkan lagi
  // pasangan hasil "Pisahkan".
  for (const r of newRemote) {
    out.push(r);
    stats.addedFromRemote += 1;
  }
  for (const l of newLocal) {
    const index = out.findIndex((existing) => sameEntity(existing, l));
    if (index === -1) {
      out.push(l);
      stats.addedFromLocal += 1;
    } else {
      out[index] = mergeTwoRecords(out[index], l);
      stats.collapsed += 1;
    }
  }

  // Rapikan duplikat Epic-only yang sudah ada (mis. hasil gabungan dua browser sebelum perbaikan ini).
  const games = collapseEpicDuplicates(out, stats);

  const settings = mergeSettings({ local: local.settings, remote: remote.settings, base: base?.settings });

  const remoteCount = remote.games.length;
  let guard = null;
  if (stats.removedByLocal >= MASS_DELETE_MIN && stats.removedByLocal > remoteCount * MASS_DELETE_RATIO) {
    guard = { kind: 'local', count: stats.removedByLocal };
  } else if (
    stats.removedByRemote >= MASS_DELETE_MIN &&
    stats.removedByRemote > local.games.length * MASS_DELETE_RATIO
  ) {
    guard = { kind: 'remote', count: stats.removedByRemote };
  }

  return { games, settings, stats, guard };
}
