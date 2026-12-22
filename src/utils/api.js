/**
 * Menambahkan header Kunci Akses (x-access-key) bila pengguna sudah mengisinya.
 * Nilai header harus ASCII; karakter lain dilewati agar fetch tidak melempar TypeError
 * (server akan menjawab 401 dan pengguna melihat pesan "kunci salah").
 */
export function withAccessKey(headers = {}, accessKey = '') {
  const key = String(accessKey || '').trim();
  if (!key || /[^\x20-\x7E]/.test(key)) return headers;
  return { ...headers, 'x-access-key': key };
}
