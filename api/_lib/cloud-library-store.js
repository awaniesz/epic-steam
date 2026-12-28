import { createHash } from 'node:crypto';
import { BlobPreconditionFailedError, get, list, put } from '@vercel/blob';

/**
 * Penyimpanan library lengkap (semua game + pengaturan sinkron) di Vercel Blob.
 *
 * Akses file:
 *  - BLOB_ACCESS=private : file `library.json` di store Blob bertipe Private (dibaca lewat token server).
 *  - selain itu (default)  : store Public, sama seperti library Epic. Karena URL public bisa dibuka siapa
 *    saja yang tahu alamatnya, nama file dibuat tak tertebak (diturunkan dari BLOB_READ_WRITE_TOKEN).
 *
 * read()  -> { exists, data, etag, updatedAt }. Melempar error bila blob ADA tetapi gagal dibaca/rusak;
 *            JANGAN pernah menganggapnya "kosong" karena penulis berikutnya akan menimpa data asli.
 * write() -> menulis dengan ifMatch=etag sehingga tidak menimpa perubahan yang masuk di antaranya.
 *
 * Dependensi disuntik agar mudah diuji tanpa layanan Vercel sungguhan.
 */

export class CloudConflictError extends Error {
  constructor(message = 'Library di cloud baru saja diubah dari perangkat lain.') {
    super(message);
    this.name = 'CloudConflictError';
  }
}

export function resolveAccess(env = process.env) {
  return String(env.BLOB_ACCESS || '').toLowerCase() === 'private' ? 'private' : 'public';
}

export function libraryPathname({ access, secret }) {
  if (access === 'private') return 'library.json';
  if (!secret) {
    throw new Error('BLOB_READ_WRITE_TOKEN belum diatur. Hubungkan Blob Store ke project di Vercel.');
  }
  const digest = createHash('sha256').update(`game-library-hub:library:${secret}`).digest('hex');
  return `library-${digest.slice(0, 32)}.json`;
}

export function createCloudLibraryStore({
  access = resolveAccess(),
  secret = process.env.BLOB_READ_WRITE_TOKEN,
  listBlobs = list,
  putBlob = put,
  getBlob = get,
  fetchImpl = (...args) => fetch(...args),
  isPreconditionError = (err) => err instanceof BlobPreconditionFailedError,
} = {}) {
  async function readText() {
    const pathname = libraryPathname({ access, secret });

    if (access === 'private') {
      const result = await getBlob(pathname, { access: 'private', useCache: false });
      if (!result) return null;
      if (result.statusCode !== 200 || !result.stream) {
        throw new Error(`Gagal membaca library dari Blob (status ${result.statusCode}).`);
      }
      return { text: await new Response(result.stream).text(), etag: result.blob?.etag || null };
    }

    const { blobs } = await listBlobs({ prefix: pathname, limit: 10 });
    const target = blobs.find((b) => b.pathname === pathname);
    if (!target) return null;

    const url = new URL(target.url);
    url.searchParams.set('t', String(Date.now()));
    const resp = await fetchImpl(url.toString(), { cache: 'no-store' });
    if (!resp.ok) throw new Error(`Gagal membaca library dari Blob (HTTP ${resp.status}).`);
    return { text: await resp.text(), etag: target.etag || null };
  }

  return {
    pathname: () => libraryPathname({ access, secret }),

    async read() {
      const raw = await readText();
      if (!raw) return { exists: false, data: null, etag: null, updatedAt: null };

      let parsed;
      try {
        parsed = JSON.parse(raw.text);
      } catch {
        throw new Error('File library di Blob rusak (bukan JSON yang valid).');
      }
      if (!parsed || !Array.isArray(parsed.games) || typeof parsed.settings !== 'object') {
        throw new Error('Struktur file library di Blob tidak dikenali.');
      }
      return {
        exists: true,
        data: { version: parsed.version || 1, games: parsed.games, settings: parsed.settings || {} },
        etag: raw.etag,
        updatedAt: parsed.updatedAt || null,
      };
    },

    async write(data, etag) {
      const updatedAt = new Date().toISOString();
      const pathname = libraryPathname({ access, secret });
      try {
        const result = await putBlob(pathname, JSON.stringify({ ...data, updatedAt }), {
          access,
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: 'application/json',
          cacheControlMaxAge: 60,
          ...(etag ? { ifMatch: etag } : {}),
        });
        return { updatedAt, etag: result?.etag || null };
      } catch (err) {
        if (isPreconditionError(err)) throw new CloudConflictError();
        throw err;
      }
    },
  };
}

export const cloudLibraryStore = createCloudLibraryStore();
