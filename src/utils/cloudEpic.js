import { normalizeTitle } from './normalize.js';

/**
 * Kunci pencocokan antara entri Epic cloud dan game di library lokal.
 */
export function epicCloudKey(title) {
  return normalizeTitle(title);
}

/**
 * Semua kunci judul yang diwakili sebuah game Epic di library.
 * Game non-Epic mengembalikan array kosong (Steam-only tidak menutupi entri cloud).
 *
 * cloudTitle adalah judul asli dari cloud saat pertama diimpor, supaya game yang judulnya
 * kemudian diedit pengguna tetap dikenali sebagai entri cloud yang sama.
 */
export function keysForEpicGame(game) {
  if (!game || !(game.epic || game.platforms?.includes('epic'))) return [];
  const keys = [
    game.epic?.cloudTitle ? epicCloudKey(game.epic.cloudTitle) : '',
    game.epic?.title ? epicCloudKey(game.epic.title) : '',
    game.normalizedKey || '',
  ].filter(Boolean);
  return [...new Set(keys)];
}

function toIncomingRecord(title, item) {
  return {
    title,
    platforms: ['epic'],
    epic: {
      title,
      cloudTitle: title,
      publisher: item.publisher || '',
      acquiredAt: item.acquiredAt || null,
      source: 'vercel-blob',
    },
  };
}

/**
 * Memilih entri Epic cloud yang BENAR-BENAR baru untuk library ini.
 *
 * Dilewati bila:
 *  - sudah ada game Epic di library dengan judul itu (termasuk hasil "Pisahkan" atau yang digabung
 *    lintas store). Tanpa ini, "Pisahkan" lalu muat ulang akan menggabungkannya kembali dan
 *    membuat duplikat;
 *  - sengaja dihapus pengguna (daftar `dismissedKeys`). Tanpa ini, "Hapus" dan "Kosongkan Library"
 *    batal sendiri setiap halaman dimuat ulang.
 */
export function pickNewCloudItems(games, cloudItems, dismissedKeys = []) {
  const dismissed = new Set(dismissedKeys);
  const known = new Set();
  for (const game of games) {
    for (const key of keysForEpicGame(game)) known.add(key);
  }

  const seen = new Set();
  const out = [];
  for (const item of cloudItems) {
    const title = String(item?.title || '').trim();
    if (!title) continue;
    const key = epicCloudKey(title);
    if (!key || dismissed.has(key) || known.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(toIncomingRecord(title, item));
  }
  return out;
}

/**
 * Gabungkan kunci baru ke daftar kunci yang disembunyikan (tanpa duplikat).
 */
export function addDismissedKeys(current, games) {
  const set = new Set(current || []);
  for (const game of games) {
    for (const key of keysForEpicGame(game)) set.add(key);
  }
  return [...set];
}
