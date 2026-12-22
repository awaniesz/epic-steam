import { httpsGetJson, mapLimit, readJsonBody, sendJson } from './_lib/http.js';

/**
 * POST /api/steam-details
 * Body JSON: { appids: number[] }  (maksimal 12 appid per request agar ramah rate-limit Steam Store)
 *
 * Mengambil genre, tahun rilis, dan gambar header resmi dari Steam Store API (Node stdlib only).
 */
export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', 'POST, OPTIONS');
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Gunakan metode POST.' });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
    return;
  }

  const inputIds = Array.isArray(body.appids) ? body.appids : [];
  const appids = [...new Set(
    inputIds
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0)
  )].slice(0, 12);

  if (appids.length === 0) {
    sendJson(res, 400, { error: 'Daftar appids kosong atau tidak valid.' });
    return;
  }

  const results = {};
  const failed = [];

  await mapLimit(appids, 4, async (appid) => {
    try {
      const storeUrl = new URL('https://store.steampowered.com/api/appdetails');
      storeUrl.searchParams.set('appids', String(appid));
      storeUrl.searchParams.set('l', 'english');
      storeUrl.searchParams.set('filters', 'genres,release_date,header_image');

      const data = await httpsGetJson(storeUrl.toString(), 9000);
      const entry = data?.[String(appid)];
      if (!entry || !entry.success || !entry.data) {
        results[String(appid)] = null; // Steam menjawab: tidak ada data untuk app ini
        return;
      }

      const genres = Array.isArray(entry.data.genres)
        ? entry.data.genres.map((g) => String(g.description || '').trim()).filter(Boolean)
        : [];

      const rawDate = String(entry.data.release_date?.date || '');
      const yearMatch = rawDate.match(/\b(19\d{2}|20\d{2})\b/);

      results[String(appid)] = {
        genres,
        releaseYear: yearMatch ? Number(yearMatch[1]) : null,
        headerImage:
          entry.data.header_image ||
          `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`,
      };
    } catch {
      // Gagal menghubungi Steam (bukan "tidak ada data"): laporkan agar bisa dicoba lagi.
      results[String(appid)] = null;
      failed.push(appid);
    }
  });

  if (failed.length === appids.length) {
    sendJson(res, 502, {
      error: 'Steam Store tidak dapat dihubungi dari server. Coba lagi beberapa saat lagi.',
      details: results,
      failed,
    });
    return;
  }

  sendJson(res, 200, { details: results, failed });
}
