import { BlobPreconditionFailedError, get, list, put } from '@vercel/blob';
import { resolveAccess } from './cloud-library-store.js';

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
 * Akses file mengikuti env BLOB_ACCESS, sama seperti library cloud lengkap:
 *  - kosong / "public" : store Public. File `epic-library.json` dibaca lewat list + fetch.
 *  - "private"         : store Private. File dibaca lewat get() memakai token server dan ditulis
 *                        dengan access "private" (menulis "public" ke store Private akan ditolak Blob).
 * Nama file SENGAJA tetap `epic-library.json` di kedua mode supaya data lama tidak yatim.
 *
 * Dependensi bisa disuntik agar mudah diuji tanpa layanan Vercel sungguhan.
 */
export function createBlobStore({
  access = resolveAccess(),
  listBlobs = list,
  putBlob = put,
  getBlob = get,
  fetchImpl = (...args) => fetch(...args),
  isPreconditionError = (err) => err instanceof BlobPreconditionFailedError,
} = {}) {
  /** Mengembalikan { text, etag } atau null bila file belum ada. Melempar error bila ada tetapi tak terbaca. */
  async function readText() {
    if (access === 'private') {
      const result = await getBlob(BLOB_PATH, { access: 'private', useCache: false });
      if (!result) return null;
      if (result.statusCode !== 200 || !result.stream) {
        throw new Error(`Gagal membaca library Epic dari Blob (status ${result.statusCode}).`);
      }
      return { text: await new Response(result.stream).text(), etag: result.blob?.etag || null };
    }

    const { blobs } = await listBlobs({ prefix: BLOB_PATH, limit: 10 });
    const target = blobs.find((b) => b.pathname === BLOB_PATH);
    if (!target) return null;

    const url = new URL(target.url);
    url.searchParams.set('t', String(Date.now()));

    const resp = await fetchImpl(url.toString(), { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`Gagal membaca library Epic dari Blob (HTTP ${resp.status}).`);
    }
    return { text: await resp.text(), etag: target.etag || null };
  }

  return {
    async read() {
      const raw = await readText();
      if (!raw) return { exists: false, games: [], updatedAt: null, etag: null };

      let data;
      try {
        data = JSON.parse(raw.text);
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
        etag: raw.etag,
      };
    },

    async write(games, etag) {
      const updatedAt = new Date().toISOString();
      try {
        await putBlob(
          BLOB_PATH,
          JSON.stringify({ updatedAt, total: games.length, games }),
          {
            access,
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
