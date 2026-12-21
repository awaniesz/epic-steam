import { STATUS_LABELS, buildGameRecord } from './dedup.js';
import { formatPlaytimeHours } from './format.js';

function escapeCsvCell(value) {
  const str = value == null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dateStamp() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Ekspor daftar game ke CSV (RFC 4180 + UTF-8 BOM agar rapi saat dibuka di Microsoft Excel).
 */
export function exportLibraryToCsv(games, filenamePrefix = 'game-library-steam-egs') {
  const headers = [
    'Judul',
    'Platform',
    'Status Main',
    'Genre',
    'Playtime (Jam)',
    'Steam AppID',
    'Epic AppName',
    'Tahun Rilis',
    'Rating (1-10)',
    'Platform Utama',
    'Terakhir Main',
    'Catatan',
  ];

  const rows = games.map((g) => [
    g.title,
    g.platforms.map((p) => (p === 'steam' ? 'Steam' : 'Epic')).join(' + '),
    STATUS_LABELS[g.status] || g.status,
    (g.genres || []).join('; '),
    formatPlaytimeHours(g.playtimeMinutes, false),
    g.steam?.appid || '',
    g.epic?.appName || '',
    g.releaseYear || '',
    g.rating ?? '',
    g.preferredPlatform === 'steam'
      ? 'Steam'
      : g.preferredPlatform === 'epic'
        ? 'Epic'
        : '',
    g.lastPlayed ? String(g.lastPlayed).slice(0, 10) : '',
    g.notes || '',
  ]);

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];

  const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  triggerDownload(blob, `${filenamePrefix}-${dateStamp()}.csv`);
}

/**
 * Membuat object JSON backup ber-versi agar mudah di-restore di perangkat lain.
 */
export function createBackupPayload(games) {
  return {
    app: 'game-library-hub',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    totalGames: games.length,
    games,
  };
}

/**
 * Mengunduh backup JSON lengkap.
 */
export function exportLibraryToJson(games, filenamePrefix = 'game-library-backup') {
  const payload = createBackupPayload(games);
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  triggerDownload(blob, `${filenamePrefix}-${dateStamp()}.json`);
}

/**
 * Memvalidasi & mem-parsing file JSON backup sebelum proses Restore.
 */
export function parseBackupJson(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('File backup bukan format JSON yang valid.');
  }

  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.games)
      ? parsed.games
      : null;

  if (!list) {
    throw new Error('Struktur JSON tidak sesuai (tidak ditemukan array "games").');
  }

  const normalized = list
    .filter((item) => item && typeof item === 'object' && (item.title || item.steam?.name || item.epic?.title))
    .map((item) => buildGameRecord(item));

  return {
    exportedAt: parsed?.exportedAt || null,
    schemaVersion: parsed?.schemaVersion || 1,
    games: normalized,
  };
}
