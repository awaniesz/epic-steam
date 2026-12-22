import { httpsGetJson, mapLimit, readJsonBody, sendJson } from './_lib/http.js';

const EXTRA_NON_GAME_WORDS = [
  'soundtrack',
  'ost',
  'artbook',
  'demo',
  'beta',
  'playtest',
  'server',
  'sdk',
  'dlc',
  'expansion',
];

function normalizeForMatch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[™®©]/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripEditionSuffix(str) {
  return str
    .replace(
      /\b(?:(?:standard|complete|definitive|deluxe|ultimate|gold|premium|enhanced|remastered|special|goty|game of the year)\s+edition|game of the year|goty|directors cut)\s*$/g,
      ''
    )
    .trim();
}

function hasWord(text, word) {
  return new RegExp(`\\b${word}\\b`).test(text);
}

function pickBestMatch(rawTitle, items) {
  const q = normalizeForMatch(rawTitle);
  const qBase = stripEditionSuffix(q);
  if (!q || !Array.isArray(items) || items.length === 0) return null;

  const qTokens = new Set((qBase || q).split(' ').filter(Boolean));
  let bestItem = null;
  let bestScore = 0;

  for (const item of items) {
    const appid = Number(item?.id);
    if (!Number.isInteger(appid) || appid <= 0) continue;

    const name = normalizeForMatch(item?.name);
    if (!name) continue;

    // Lewati soundtrack, demo, DLC, dll. kecuali judul asli memang menyebutnya
    const isExcludedExtra = EXTRA_NON_GAME_WORDS.some(
      (word) => hasWord(name, word) && !hasWord(q, word)
    );
    if (isExcludedExtra) continue;

    const nameBase = stripEditionSuffix(name);
    let score = 0;

    if (name === q) {
      score = 100;
    } else if (qBase && nameBase === qBase) {
      score = 92;
    } else {
      const nTokens = new Set((nameBase || name).split(' ').filter(Boolean));
      let intersection = 0;
      for (const token of qTokens) {
        if (nTokens.has(token)) intersection += 1;
      }
      const union = qTokens.size + nTokens.size - intersection;
      const jaccard = union > 0 ? intersection / union : 0;

      // Ambang ketat agar tidak salah cocok antar seri (mis. Innocence vs Requiem)
      if (jaccard >= 0.65) {
        score = Math.round(jaccard * 85);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  if (!bestItem) return null;

  const appid = Number(bestItem.id);
  return {
    appid,
    matchedName: String(bestItem.name || '').trim(),
    headerImage: `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`,
    tinyImage: bestItem.tiny_image || null,
    confidence: bestScore,
  };
}

async function searchSteamStore(term) {
  const searchUrl = new URL('https://store.steampowered.com/api/storesearch/');
  searchUrl.searchParams.set('term', term);
  searchUrl.searchParams.set('l', 'english');
  searchUrl.searchParams.set('cc', 'US');

  const data = await httpsGetJson(searchUrl.toString(), 9000);
  return Array.isArray(data?.items) ? data.items : [];
}

/**
 * POST /api/steam-search
 * Body JSON: { titles: string[] }  (maksimal 12 judul per request)
 *
 * Mencari appid Steam dan URL cover header dari judul game (mis. hasil import Epic).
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

  const inputTitles = Array.isArray(body.titles) ? body.titles : [];
  const titles = [...new Set(
    inputTitles.map((t) => String(t || '').trim()).filter(Boolean)
  )].slice(0, 12);

  if (titles.length === 0) {
    sendJson(res, 400, { error: 'Daftar titles kosong atau tidak valid.' });
    return;
  }

  const matches = {};
  const failed = [];

  // Paralel dengan batas 4 agar 12 judul selesai jauh sebelum fungsi serverless time out.
  await mapLimit(titles, 4, async (rawTitle) => {
    try {
      const cleaned = rawTitle.replace(/[™®©]/g, '').trim();
      let items = await searchSteamStore(cleaned);
      let match = pickBestMatch(rawTitle, items);

      // Fallback: coba ulang tanpa akhiran edisi jika pencarian awal tidak cocok
      if (!match) {
        const stripped = stripEditionSuffix(normalizeForMatch(cleaned));
        if (stripped && stripped !== normalizeForMatch(cleaned)) {
          items = await searchSteamStore(stripped);
          match = pickBestMatch(rawTitle, items);
        }
      }

      matches[rawTitle] = match;
    } catch {
      // Gagal menghubungi Steam BUKAN berarti "tidak ada di Steam": laporkan terpisah.
      matches[rawTitle] = null;
      failed.push(rawTitle);
    }
  });

  if (failed.length === titles.length) {
    sendJson(res, 502, {
      error: 'Steam Store tidak dapat dihubungi dari server. Coba lagi beberapa saat lagi.',
      matches,
      failed,
    });
    return;
  }

  sendJson(res, 200, { matches, failed });
}