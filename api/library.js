import { createCloudLibraryHandler } from './_lib/cloud-library-handler.js';
import { cloudLibraryStore } from './_lib/cloud-library-store.js';

/**
 * GET /api/library : membaca seluruh library + pengaturan sinkron dari Vercel Blob.
 * PUT /api/library : menyimpan (body: { data, ifMatch }).
 * Wajib: env ACCESS_KEY di Vercel dan header "x-access-key" dari klien.
 */
export default createCloudLibraryHandler(cloudLibraryStore);
