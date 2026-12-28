import { withAccessKey } from './api.js';

/**
 * Klien tipis untuk /api/library. Semua galat dilempar sebagai CloudError dengan `code`:
 * NOT_CONFIGURED (ACCESS_KEY belum diatur di server), UNAUTHORIZED, CONFLICT, INVALID,
 * NETWORK (tidak bisa terhubung), atau SERVER_ERROR.
 */
export class CloudError extends Error {
  constructor(message, status = 0, code = 'SERVER_ERROR') {
    super(message);
    this.name = 'CloudError';
    this.status = status;
    this.code = code;
  }
}

async function request(method, { accessKey, body, fetchImpl }) {
  const doFetch = fetchImpl || globalThis.fetch.bind(globalThis);
  let response;
  try {
    response = await doFetch('/api/library', {
      method,
      cache: 'no-store',
      headers: withAccessKey(body ? { 'Content-Type': 'application/json' } : {}, accessKey),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (err) {
    throw new CloudError(err?.message || 'Tidak dapat menghubungi server.', 0, 'NETWORK');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new CloudError(
      data?.error || `Gagal menghubungi cloud (HTTP ${response.status}).`,
      response.status,
      data?.code || (response.status >= 500 ? 'SERVER_ERROR' : 'INVALID')
    );
  }
  return data;
}

const BAD_RESPONSE = 'Respons dari /api/library tidak dikenali. Pastikan endpoint tersedia di deployment ini.';

/**
 * -> { exists:false } atau { exists:true, etag, updatedAt, data:{ games, settings } }
 * Respons yang bentuknya tidak sesuai (mis. halaman HTML karena routing salah) ditolak, supaya
 * tidak disangka "cloud masih kosong" lalu salah mengira unggahan berhasil.
 */
export async function fetchCloudLibrary({ accessKey, fetchImpl } = {}) {
  const data = await request('GET', { accessKey, fetchImpl });
  if (typeof data?.exists !== 'boolean') throw new CloudError(BAD_RESPONSE, 200, 'BAD_RESPONSE');
  if (data.exists && !Array.isArray(data.data?.games)) {
    throw new CloudError(BAD_RESPONSE, 200, 'BAD_RESPONSE');
  }
  return data;
}

/** -> { ok, etag, updatedAt }. `ifMatch` null = membuat file baru. */
export async function pushCloudLibrary({ accessKey, data, ifMatch = null, fetchImpl }) {
  const result = await request('PUT', { accessKey, fetchImpl, body: { data, ifMatch } });
  if (result?.ok !== true) throw new CloudError(BAD_RESPONSE, 200, 'BAD_RESPONSE');
  return result;
}
