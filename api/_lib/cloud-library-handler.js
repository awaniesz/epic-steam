import { hasValidAccessKey } from './auth.js';
import { CloudConflictError } from './cloud-library-store.js';
import { readJsonBody, sendJson } from './http.js';

export const MAX_GAMES = 5000;
export const MAX_BODY_BYTES = 4 * 1024 * 1024; // di bawah batas body 4,5 MB milik fungsi Vercel
const MAX_LIST_ITEMS = 5000;

export class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ValidationError';
    this.status = status;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cleanList(value, type, max = MAX_LIST_ITEMS) {
  if (!Array.isArray(value)) return undefined;
  const out = [];
  for (const item of value.slice(0, max)) {
    if (type === 'string' && typeof item === 'string' && item.length <= 300) out.push(item);
    if (type === 'int' && Number.isInteger(item) && item > 0) out.push(item);
  }
  return out;
}

/**
 * Memeriksa bentuk data dari klien dan hanya meneruskan pengaturan yang memang boleh disinkronkan.
 * Kunci Akses (accessKey) tidak pernah ikut tersimpan di cloud.
 */
export function sanitizeLibraryData(input) {
  if (!isPlainObject(input)) throw new ValidationError('Data library tidak valid.');
  if (!Array.isArray(input.games)) throw new ValidationError('Daftar game tidak valid.');
  if (input.games.length > MAX_GAMES) {
    throw new ValidationError(`Terlalu banyak game untuk cloud (maks ${MAX_GAMES}).`, 413);
  }

  const seen = new Set();
  input.games.forEach((game, index) => {
    if (!isPlainObject(game) || typeof game.id !== 'string' || !game.id || game.id.length > 120) {
      throw new ValidationError(`Game ke-${index + 1} tidak punya id yang valid.`);
    }
    if (typeof game.title !== 'string' || !game.title.trim() || game.title.length > 300) {
      throw new ValidationError(`Game ke-${index + 1} tidak punya judul yang valid.`);
    }
    if (seen.has(game.id)) throw new ValidationError(`Ada id game ganda: ${game.id}.`);
    seen.add(game.id);
  });

  const raw = isPlainObject(input.settings) ? input.settings : {};
  const settings = {};
  const dismissedEpic = cleanList(raw.dismissedEpic, 'string');
  if (dismissedEpic) settings.dismissedEpic = dismissedEpic;
  const dismissedSteam = cleanList(raw.dismissedSteam, 'int');
  if (dismissedSteam) settings.dismissedSteam = dismissedSteam;
  const notDuplicates = cleanList(raw.notDuplicates, 'string');
  if (notDuplicates) settings.notDuplicates = notDuplicates;
  if (typeof raw.lastSteamId === 'string' && raw.lastSteamId.length <= 200) settings.lastSteamId = raw.lastSteamId;
  if (typeof raw.steamIncludeFree === 'boolean') settings.steamIncludeFree = raw.steamIncludeFree;
  if (typeof raw.autoSteamSync === 'boolean') settings.autoSteamSync = raw.autoSteamSync;
  if (typeof raw.lastSteamSyncAt === 'string' && raw.lastSteamSyncAt.length <= 40) {
    settings.lastSteamSyncAt = raw.lastSteamSyncAt;
  }

  const data = { version: 1, games: input.games, settings };
  if (Buffer.byteLength(JSON.stringify(data)) > MAX_BODY_BYTES) {
    throw new ValidationError('Library terlalu besar untuk disimpan di cloud (maks sekitar 4 MB).', 413);
  }
  return data;
}

/**
 * GET /api/library : baca library cloud.   PUT /api/library : simpan (bersyarat ETag).
 *
 * Berbeda dari endpoint Epic, ACCESS_KEY di sini WAJIB. Tanpa itu siapa pun yang tahu alamat situs
 * bisa membaca bahkan menimpa library pribadi, jadi endpoint menolak bekerja (503) sampai diatur.
 */
export function createCloudLibraryHandler(store) {
  return async function libraryHandler(req, res) {
    if (req.method !== 'GET' && req.method !== 'PUT') {
      res.setHeader('Allow', 'GET, PUT');
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    if (!process.env.ACCESS_KEY) {
      sendJson(res, 503, {
        code: 'NOT_CONFIGURED',
        error: 'ACCESS_KEY belum diatur di Vercel, jadi penyimpanan library di cloud dinonaktifkan.',
      });
      return;
    }
    if (!hasValidAccessKey(req)) {
      sendJson(res, 401, { code: 'UNAUTHORIZED', error: 'Kunci Akses diperlukan atau salah.' });
      return;
    }

    try {
      if (req.method === 'GET') {
        const lib = await store.read();
        if (!lib.exists) {
          sendJson(res, 200, { exists: false });
          return;
        }
        sendJson(res, 200, { exists: true, etag: lib.etag, updatedAt: lib.updatedAt, data: lib.data });
        return;
      }

      let body;
      try {
        body = await readJsonBody(req, { maxBytes: MAX_BODY_BYTES + 64 * 1024 });
      } catch (err) {
        sendJson(res, 400, { error: err.message });
        return;
      }

      let data;
      try {
        data = sanitizeLibraryData(body?.data);
      } catch (err) {
        if (err instanceof ValidationError) {
          sendJson(res, err.status, { code: 'INVALID', error: err.message });
          return;
        }
        throw err;
      }

      const ifMatch = typeof body?.ifMatch === 'string' && body.ifMatch ? body.ifMatch : null;

      // Tanpa ifMatch berarti klien mengira cloud masih kosong. Pastikan memang kosong, jangan menimpa.
      if (!ifMatch) {
        const current = await store.read();
        if (current.exists) {
          sendJson(res, 409, {
            code: 'CONFLICT',
            error: 'Library di cloud sudah ada. Muat ulang lalu gabungkan dulu.',
          });
          return;
        }
      }

      const { updatedAt, etag } = await store.write(data, ifMatch);
      sendJson(res, 200, { ok: true, etag, updatedAt, total: data.games.length });
    } catch (err) {
      if (err instanceof CloudConflictError) {
        sendJson(res, 409, { code: 'CONFLICT', error: err.message });
        return;
      }
      console.error('library error:', err);
      sendJson(res, 500, { code: 'SERVER_ERROR', error: err?.message || 'Internal error' });
    }
  };
}
