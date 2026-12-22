import { BlobPreconditionFailedError, list, put } from '@vercel/blob';

export const BLOB_PATH = 'epic-library.json';

/**
 * Dilempar ketika file di Blob sudah berubah sejak dibaca (penulisan bersyarat ETag gagal).
 */
export class ConflictError extends Error {
  constructor() {
    super('Library Epic di cloud baru saja diubah oleh proses lain.');
    this.name = 'ConflictError';
  }
}

/**
 * Store library Epic di atas Vercel Blob.
 *
 * read()  -> { exists, games, updatedAt, etag }.
 *            Melempar error bila blob ADA tetapi gagal dibaca / rusak. Jangan pernah
 *            menganggapnya "kosong", karena penulis berikutnya akan menimpa data asli.
 * write() -> menulis dengan ifMatch=etag sehingga tidak menimpa perubahan yang masuk di antaranya.
 *
 * Dependensi bisa disuntik agar mudah diuji tanpa layanan Vercel sungguhan.
 */
export function createBlobStore({
  listBlobs = list,
  putBlob = put,
  fetchImpl = (...args) => fetch(...args),
  isPreconditionError = (err) => err instanceof BlobPreconditionFailedError,
} = {}) {
  return {
    async read() {
      const { blobs } = await listBlobs({ prefix: BLOB_PATH, limit: 10 });
      const target = blobs.find((b) => b.pathname === BLOB_PATH);
      if (!target) {
        return { exists: false, games: [], updatedAt: null, etag: null };
      }

      const url = new URL(target.url);
      url.searchParams.set('t', String(Date.now()));

      const resp = await fetchImpl(url.toString(), { cache: 'no-store' });
      if (!resp.ok) {
        throw new Error(`Gagal membaca library Epic dari Blob (HTTP ${resp.status}).`);
      }

      let data;
      try {
        data = await resp.json();
      } catch {
        throw new Error('File library Epic di Blob rusak (bukan JSON yang valid).');
      }
      if (!data || !Array.isArray(data.games)) {
        throw new Error('Struktur file library Epic di Blob tidak dikenali.');
      }

      return {
        exists: true,
        games: data.games,
        updatedAt: data.updatedAt || null,
        etag: target.etag || null,
      };
    },

    async write(games, etag) {
      const updatedAt = new Date().toISOString();
      try {
        await putBlob(
          BLOB_PATH,
          JSON.stringify({ updatedAt, total: games.length, games }),
          {
            access: 'public',
            addRandomSuffix: false,
            allowOverwrite: true,
            contentType: 'application/json',
            cacheControlMaxAge: 60,
            ...(etag ? { ifMatch: etag } : {}),
          }
        );
      } catch (err) {
        if (isPreconditionError(err)) throw new ConflictError();
        throw err;
      }
      return { updatedAt };
    },
  };
}

export const blobStore = createBlobStore();
