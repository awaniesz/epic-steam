import { createLibraryHandler } from './_lib/epic-handlers.js';
import { blobStore } from './_lib/epic-store.js';

/**
 * GET /api/epic-library
 * Mengembalikan library Epic yang tersimpan di Vercel Blob.
 * Jika env ACCESS_KEY di-set, wajib mengirim header "x-access-key".
 */
export default createLibraryHandler(blobStore);
