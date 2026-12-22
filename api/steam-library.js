import { hasValidAccessKey } from './_lib/auth.js';
import {
  extractSteamIdentifier,
  httpsGetJson,
  readJsonBody,
  sendJson,
} from './_lib/http.js';

/**
 * POST /api/steam-library
 * Body JSON: { steamIdOrUrl: string, apiKey?: string, includeFree?: boolean }
 *
 * Menggunakan Steam Web API resmi (hanya Node.js stdlib, tanpa dependency eksternal):
 * 1) ISteamUser/ResolveVanityURL/v1 (jika input berupa custom URL)
 * 2) IPlayerService/GetOwnedGames/v1
 * 3) ISteamUser/GetPlayerSummaries/v2 (opsional, utk menampilkan nama profil)
 */
export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', 'POST, OPTIONS');
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, {
      error: 'Gunakan metode POST untuk sinkronisasi library Steam.',
    });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
    return;
  }

  const bodyKey = String(body.apiKey || '').trim();
  const serverKey = String(process.env.STEAM_API_KEY || '').trim();

  // Memakai key milik server hanya untuk pemegang Kunci Akses (jika ACCESS_KEY di-set).
  // Key yang diketik sendiri oleh pengguna di modal tetap boleh tanpa Kunci Akses.
  if (!bodyKey && serverKey && !hasValidAccessKey(req)) {
    sendJson(res, 401, {
      error:
        'Situs ini memakai Steam API Key milik server. Isi Kunci Akses di menu Data, atau ketik Steam Web API Key Anda sendiri.',
    });
    return;
  }

  const apiKey = bodyKey || serverKey;
  const steamInput = body.steamIdOrUrl || body.steamId || '';
  const includeFree = body.includeFree !== false;

  if (!apiKey) {
    sendJson(res, 400, {
      error:
        'Steam Web API Key belum diisi. Masukkan di modal Sync Steam atau set env STEAM_API_KEY di Vercel.',
    });
    return;
  }

  if (!/^[A-Fa-f0-9]{20,64}$/.test(apiKey)) {
    sendJson(res, 400, {
      error: 'Format Steam Web API Key tidak valid (seharusnya 32 karakter heksadesimal).',
    });
    return;
  }

  const identifier = extractSteamIdentifier(steamInput);
  if (identifier.type === 'invalid') {
    sendJson(res, 400, {
      error:
        'SteamID64 atau URL profil Steam tidak valid. Contoh: 76561198000000000 atau https://steamcommunity.com/id/namakamu',
    });
    return;
  }

  try {
    let steamId = identifier.value;

    if (identifier.type === 'vanity') {
      const vanityUrl = new URL('https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/');
      vanityUrl.searchParams.set('key', apiKey);
      vanityUrl.searchParams.set('vanityurl', identifier.value);

      const vanityData = await httpsGetJson(vanityUrl.toString());
      const resolved = vanityData?.response;
      if (!resolved || resolved.success !== 1 || !resolved.steamid) {
        sendJson(res, 404, {
          error: `Custom URL Steam "${identifier.value}" tidak ditemukan.`,
        });
        return;
      }
      steamId = resolved.steamid;
    }

    const ownedUrl = new URL('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/');
    ownedUrl.searchParams.set('key', apiKey);
    ownedUrl.searchParams.set('steamid', steamId);
    ownedUrl.searchParams.set('include_appinfo', '1');
    ownedUrl.searchParams.set('include_played_free_games', includeFree ? '1' : '0');
    ownedUrl.searchParams.set('format', 'json');

    const summaryUrl = new URL('https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/');
    summaryUrl.searchParams.set('key', apiKey);
    summaryUrl.searchParams.set('steamids', steamId);

    const [ownedData, summaryData] = await Promise.all([
      httpsGetJson(ownedUrl.toString()),
      httpsGetJson(summaryUrl.toString()).catch(() => null),
    ]);

    const player = summaryData?.response?.players?.[0] || null;
    const rawGames = ownedData?.response?.games;

    if (!Array.isArray(rawGames)) {
      sendJson(res, 403, {
        error:
          'Daftar game kosong atau tertutup. Pastikan pengaturan privasi Steam "Game details" diset ke Public.',
      });
      return;
    }

    const games = rawGames
      .filter((g) => g && g.appid && g.name)
      .map((g) => ({
        appid: Number(g.appid),
        name: String(g.name).trim(),
        playtimeMinutes: Number(g.playtime_forever || 0),
        playtime2WeeksMinutes: Number(g.playtime_2weeks || 0),
        lastPlayed: g.rtime_last_played
          ? new Date(Number(g.rtime_last_played) * 1000).toISOString()
          : null,
        iconUrl: g.img_icon_url
          ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.img_icon_url}.jpg`
          : '',
        headerImage: `https://cdn.akamai.steamstatic.com/steam/apps/${g.appid}/header.jpg`,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    sendJson(res, 200, {
      steamId,
      profile: player
        ? {
            personaName: player.personaname || '',
            avatar: player.avatarmedium || player.avatar || '',
            profileUrl: player.profileurl || '',
          }
        : null,
      count: games.length,
      games,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    const msg = String(err.message || 'Gagal menghubungi Steam Web API.');
    const status = msg.includes('403') || msg.includes('401') ? 401 : 502;
    sendJson(res, status, {
      error:
        status === 401
          ? 'Steam Web API Key ditolak oleh server Steam (401/403). Periksa kembali key Anda.'
          : msg,
    });
  }
}
