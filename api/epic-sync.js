import { createSyncHandler } from './_lib/epic-handlers.js';
import { blobStore } from './_lib/epic-store.js';

/**
 * POST /api/epic-sync   (Authorization: Bearer <SYNC_SECRET>)
 * Body JSON: { games: [{ title, publisher?, acquiredAt? }] }
 * Menggabungkan game ke library Epic di Vercel Blob (hanya menambah, tidak pernah menghapus).
 */
export default createSyncHandler(blobStore);
