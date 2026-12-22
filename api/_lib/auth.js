import { createHash, timingSafeEqual } from 'node:crypto';

function digest(value) {
  return createHash('sha256').update(String(value)).digest();
}

/**
 * Perbandingan string yang tahan timing-attack (kedua sisi di-hash dulu agar panjangnya sama).
 */
export function safeEqual(a, b) {
  return timingSafeEqual(digest(a), digest(b));
}

function readHeader(req, name) {
  const value = req?.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Kunci Akses (env ACCESS_KEY) untuk membatasi siapa yang boleh membaca library Epic
 * di cloud dan memakai STEAM_API_KEY milik server.
 *
 * Jika ACCESS_KEY tidak di-set, perilaku lama dipertahankan (terbuka) supaya deploy
 * yang sudah berjalan tidak tiba-tiba rusak. Set ACCESS_KEY di Vercel untuk mengaktifkan.
 */
export function hasValidAccessKey(req) {
  const expected = process.env.ACCESS_KEY;
  if (!expected) return true;
  return safeEqual(readHeader(req, 'x-access-key') || '', expected);
}

/**
 * Rahasia untuk menulis ke /api/epic-sync (env SYNC_SECRET), dikirim sebagai "Authorization: Bearer ...".
 */
export function hasValidSyncSecret(req) {
  const secret = process.env.SYNC_SECRET;
  if (!secret) return false;
  return safeEqual(readHeader(req, 'authorization') || '', `Bearer ${secret}`);
}
