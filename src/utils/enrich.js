import { normalizeGenres } from './dedup.js';

export const ENRICH_BATCH_SIZE = 12;

const steamHeaderUrl = (appid) =>
  `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`;

/**
 * Apakah game ini masih perlu dilengkapi cover/genre dari Steam Store?
 *  - Game Steam: belum punya genre atau cover.
 *  - Game Epic-only: belum punya cover, ATAU sudah dicocokkan ke Steam (steamMatchAppId)
 *    tetapi genre-nya belum terambil (mis. permintaan detail sempat gagal).
 */
export function isEnrichable(game, missedIds) {
  if (missedIds.has(game.id)) return false;
  const noGenres = !game.genres || game.genres.length === 0;
  if (game.steam?.appid) return noGenres || !game.headerImage;
  if (game.platforms?.includes('epic')) {
    return !game.headerImage || (Boolean(game.steamMatchAppId) && noGenres);
  }
  return false;
}

/**
 * Mengambil sebanyak-banyaknya `size` game berikutnya (Epic-only dulu, lalu Steam), dengan
 * melewati game yang sudah dicoba pada proses ini supaya satu proses tidak berputar tanpa akhir.
 */
export function pickEnrichBatch(games, missedIds, attemptedIds, size = ENRICH_BATCH_SIZE) {
  const epic = [];
  const steam = [];
  for (const game of games) {
    if (attemptedIds.has(game.id) || !isEnrichable(game, missedIds)) continue;
    (game.steam?.appid ? steam : epic).push(game);
  }
  return [...epic, ...steam].slice(0, size);
}

async function postJson(fetchImpl, url, body) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

/**
 * Memproses satu batch: cari appid Steam untuk game Epic, lalu ambil genre/tahun/cover resmi.
 *
 * Membedakan tiga hasil per game:
 *  - berhasil          -> masuk `patches`
 *  - Steam menjawab "tidak ada" -> masuk `missedIds` (tidak dicoba lagi pada sesi ini)
 *  - Steam gagal dihubungi      -> dihitung di `transient` (BUKAN missed, bisa diulang nanti)
 *
 * Melempar Error bila pencarian judul gagal total (mis. Steam tidak terjangkau dari server).
 */
export async function enrichBatch(batch, { fetchImpl = (...args) => fetch(...args) } = {}) {
  const patches = new Map();
  const missedIds = [];
  let transient = 0;
  const nowIso = new Date().toISOString();

  // 1) Cari appid untuk game Epic yang belum pernah dicocokkan
  const needSearch = batch.filter((g) => !g.steam?.appid && !g.steamMatchAppId);
  const searchMatch = new Map();

  if (needSearch.length > 0) {
    const titles = [...new Set(needSearch.map((g) => g.title.trim()))];
    const { ok, data } = await postJson(fetchImpl, '/api/steam-search', { titles });
    if (!ok) throw new Error(data.error || 'Gagal mencari game Epic di Steam Store.');

    const matches = data.matches || {};
    const failedTitles = new Set(data.failed || []);
    const lowerMatches = new Map(
      Object.entries(matches).map(([k, v]) => [k.trim().toLowerCase(), v])
    );

    for (const game of needSearch) {
      const key = game.title.trim();
      if (failedTitles.has(key)) {
        transient += 1;
        continue;
      }
      const match = matches[key] ?? lowerMatches.get(key.toLowerCase());
      if (match?.appid) searchMatch.set(game.id, match);
      else missedIds.push(game.id);
    }
  }

  const appidFor = (game) =>
    game.steam?.appid || game.steamMatchAppId || searchMatch.get(game.id)?.appid || null;

  // 2) Ambil detail resmi (genre, tahun, header_image)
  const appids = [...new Set(batch.map(appidFor).filter(Boolean).map(Number))].slice(
    0,
    ENRICH_BATCH_SIZE
  );

  let details = {};
  const failedAppids = new Set();
  let detailsRequestFailed = false;

  if (appids.length > 0) {
    try {
      const { ok, data } = await postJson(fetchImpl, '/api/steam-details', { appids });
      if (ok) {
        details = data.details || {};
        (data.failed || []).forEach((id) => failedAppids.add(String(id)));
      } else {
        detailsRequestFailed = true;
      }
    } catch {
      detailsRequestFailed = true;
    }
  }

  // 3) Susun patch
  for (const game of batch) {
    const appid = appidFor(game);
    if (!appid) continue; // belum ada kecocokan: sudah dihitung di langkah 1

    const isEpicOnly = !game.steam?.appid;
    const info = details[String(appid)];
    const isTransient = detailsRequestFailed || failedAppids.has(String(appid));

    if (!info) {
      if (isTransient) transient += 1;
      else missedIds.push(game.id);
    }

    // Game Steam tanpa detail: tidak ada yang bisa diubah.
    if (!info && !isEpicOnly) continue;

    patches.set(game.id, {
      ...(isEpicOnly ? { steamMatchAppId: Number(appid) } : {}),
      headerImage:
        game.headerImage ||
        info?.headerImage ||
        searchMatch.get(game.id)?.headerImage ||
        steamHeaderUrl(appid),
      genres: info?.genres?.length
        ? normalizeGenres([...(game.genres || []), ...info.genres])
        : game.genres || [],
      releaseYear: game.releaseYear || info?.releaseYear || null,
      updatedAt: nowIso,
    });
  }

  return { patches, missedIds, transient };
}
