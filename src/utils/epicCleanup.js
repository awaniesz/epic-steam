import { buildGameRecord } from './dedup.js';

/**
 * True bila game tercatat di Steam DAN Epic (yang tampil di filter "Steam + Epic (Overlap)").
 */
export function hasBothStores(game) {
  return Boolean(game?.steam && (game.epic || game.platforms?.includes('epic')));
}

/**
 * Melepas sisi Epic dari game-game terpilih, misalnya game yang sebenarnya hanya ada di Steam tetapi
 * ikut tercatat di Epic karena daftar Epic-nya salah. Game TIDAK dihapus: id, status, rating, catatan,
 * genre, playtime, dan data Steam tetap; hanya `epic` dan label platform Epic yang dilepas.
 *
 * Hanya game yang benar-benar tercatat di kedua toko yang diubah. Game Epic-only / Steam-only yang
 * ikut terpilih diabaikan. `updatedAt` diperbarui agar perubahan menang saat sinkron ke cloud.
 *
 * Mengembalikan { games, detached } ; `detached` berisi record ASLI (sebelum diubah) untuk mencatat
 * kunci judul yang harus disembunyikan dari muat ulang Epic cloud (lihat addDismissedKeys).
 */
export function detachEpicFromGames(games, ids, now = new Date().toISOString()) {
  const wanted = new Set(ids);
  const detached = [];
  const next = games.map((game) => {
    if (!wanted.has(game.id) || !hasBothStores(game)) return game;
    detached.push(game);
    return buildGameRecord({
      ...game,
      platforms: ['steam'],
      epic: null,
      preferredPlatform: 'steam',
      updatedAt: now,
    });
  });
  return { games: next, detached };
}
