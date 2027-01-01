import https from 'node:https';
import { URL } from 'node:url';

/**
 * Mengambil query params dengan aman baik di Vercel Serverless maupun Vite dev server.
 */
export function parseQuery(req) {
  if (req.query && typeof req.query === 'object') {
    return req.query;
  }
  const url = new URL(req.url || '/', 'http://localhost');
  return Object.fromEntries(url.searchParams.entries());
}

/**
 * Membaca body JSON baik yang sudah di-parse oleh Vercel maupun stream mentah Node HTTP.
 */
export function readJsonBody(req, { maxBytes = 1024 * 1024 } = {}) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return Promise.resolve(JSON.parse(req.body));
    } catch {
      return Promise.reject(new Error('Format JSON pada body request tidak valid.'));
    }
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    const MAX_BYTES = maxBytes; // default 1 MB
    // Dekode UTF-8 per aliran: tanpa ini, huruf multibyte (Jepang, Korea, aksen) yang terbelah di batas
    // potongan data menjadi karakter rusak.
    if (typeof req.setEncoding === 'function') req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > MAX_BYTES) {
        reject(new Error('Ukuran request melebihi batas.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Format JSON pada body request tidak valid.'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Mengirim respons JSON yang kompatibel dengan Vercel dan Node http.ServerResponse.
 */
export function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

/**
 * Helper HTTPS GET berbasis stdlib node:https (tanpa axios/node-fetch).
 */
export function httpsGetJson(targetUrl, timeoutMs = 12000, redirectDepth = 0) {
  return new Promise((resolve, reject) => {
    if (redirectDepth > 3) {
      reject(new Error('Terlalu banyak pengalihan (redirect).'));
      return;
    }

    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      reject(new Error('URL tujuan tidak valid.'));
      return;
    }

    if (parsed.protocol !== 'https:') {
      reject(new Error('Hanya protokol HTTPS yang diizinkan.'));
      return;
    }

    const req = https.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'GameLibraryHub/1.0',
          Accept: 'application/json',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          resolve(httpsGetJson(nextUrl, timeoutMs, redirectDepth + 1));
          return;
        }

        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (status < 200 || status >= 300) {
            reject(new Error(`Upstream HTTP ${status}: ${text.slice(0, 180)}`));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch {
            reject(new Error('Respons dari server Steam bukan JSON yang valid.'));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Koneksi ke server Steam timeout.'));
    });
    req.on('error', reject);
    req.end();
  });
}

/**
 * Menjalankan fn untuk setiap item dengan paling banyak `limit` proses sekaligus.
 * Urutan hasil sama dengan urutan item. fn diharapkan menangani error-nya sendiri.
 */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index], index);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
  return results;
}

/**
 * Validasi input sederhana agar aman dari karakter injeksi URL.
 */
export function extractSteamIdentifier(input) {
  const clean = String(input || '').trim();
  if (!clean) return { type: 'invalid', value: '' };

  // Jika user menempel full URL profil Steam
  const profileMatch = clean.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
  if (profileMatch) {
    return { type: 'steamid64', value: profileMatch[1] };
  }
  const vanityMatch = clean.match(/steamcommunity\.com\/id\/([A-Za-z0-9_-]+)/i);
  if (vanityMatch) {
    return { type: 'vanity', value: vanityMatch[1] };
  }

  // Jika langsung SteamID64 (17 digit)
  if (/^\d{17}$/.test(clean)) {
    return { type: 'steamid64', value: clean };
  }

  // Selain itu anggap vanity URL name
  if (/^[A-Za-z0-9_-]{2,64}$/.test(clean)) {
    return { type: 'vanity', value: clean };
  }

  return { type: 'invalid', value: '' };
}
