import { hasValidAccessKey, hasValidSyncSecret } from './auth.js';
import { ConflictError } from './epic-store.js';
import { readJsonBody, sendJson } from './http.js';

const MAX_INCOMING = 5000;
const MAX_ATTEMPTS = 3;

/**
 * Kunci untuk mencocokkan judul. Mendukung huruf non-Latin (Jepang, Korea, Cina, Cyrillic, dll.)
 * dan aksen. Versi lama menghapus semua selain a-z0-9 sehingga judul non-Latin menjadi kunci
 * kosong dan DIBUANG diam-diam saat disimpan.
 */
export function normalizeKey(title) {
  return String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * Menggabungkan daftar game masuk ke daftar yang sudah ada. Tidak pernah menghapus entri.
 * Mengembalikan { games, added, changed }.
 */
export function mergeEpicGames(existing, incoming) {
  const map = new Map();
  for (const item of existing) {
    const key = normalizeKey(item?.title);
    if (key) map.set(key, item);
  }

  let added = 0;
  let changed = false;

  for (const raw of incoming) {
    const title = String(raw?.title || '').trim().slice(0, 200);
    const key = normalizeKey(title);
    if (!key) continue;

    const publisher = String(raw?.publisher || '').trim().slice(0, 200);
    const acquiredAt = raw?.acquiredAt || null;

    if (!map.has(key)) {
      map.set(key, { title, publisher, platform: 'epic', acquiredAt });
      added += 1;
      changed = true;
    } else {
      const prev = map.get(key);
      if (!prev.publisher && publisher) {
        prev.publisher = publisher;
        changed = true;
      }
      if (acquiredAt && (!prev.acquiredAt || acquiredAt < prev.acquiredAt)) {
        prev.acquiredAt = acquiredAt;
        changed = true;
      }
    }
  }

  const games = Array.from(map.values()).sort((a, b) =>
    String(a.title).localeCompare(String(b.title))
  );
  return { games, added, changed };
}

export function createLibraryHandler(store) {
  return async function epicLibraryHandler(req, res) {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    if (!hasValidAccessKey(req)) {
      sendJson(res, 401, { error: 'Kunci akses diperlukan atau salah.' });
      return;
    }

    try {
      const lib = await store.read();
      sendJson(res, 200, {
        updatedAt: lib.updatedAt,
        total: lib.games.length,
        games: lib.games,
      });
    } catch (err) {
      console.error('epic-library error:', err);
      sendJson(res, 500, { error: err?.message || 'Internal error' });
    }
  };
}

export function createSyncHandler(store) {
  return async function epicSyncHandler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    if (!hasValidSyncSecret(req)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }

    const incoming = Array.isArray(body?.games) ? body.games : [];
    if (incoming.length > MAX_INCOMING) {
      sendJson(res, 413, { error: `Terlalu banyak game dalam satu permintaan (maks ${MAX_INCOMING}).` });
      return;
    }

    try {
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        // Jika pembacaan gagal, store melempar error dan KITA BERHENTI di sini tanpa menulis.
        const lib = await store.read();
        const { games, added, changed } = mergeEpicGames(lib.games, incoming);

        if (lib.exists && !changed) {
          sendJson(res, 200, { ok: true, added: 0, total: games.length, updatedAt: lib.updatedAt });
          return;
        }

        try {
          const { updatedAt } = await store.write(games, lib.etag);
          sendJson(res, 200, { ok: true, added, total: games.length, updatedAt });
          return;
        } catch (err) {
          if (err instanceof ConflictError && attempt < MAX_ATTEMPTS) continue;
          if (err instanceof ConflictError) {
            sendJson(res, 409, { error: err.message + ' Coba lagi.' });
            return;
          }
          throw err;
        }
      }
    } catch (err) {
      console.error('epic-sync error:', err);
      sendJson(res, 500, { error: err?.message || 'Internal error' });
    }
  };
}
