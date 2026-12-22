import { withAccessKey } from './api.js';
import { cleanDisplayTitle } from './normalize.js';

/**
 * Pola kata yang umum menandakan non-game (DLC, soundtrack, server tool, artbook, dll.)
 */
const NON_GAME_REGEX = /\b(dlc|soundtrack|ost\b|artbook|art book|digital extras|bonus content|mod kit|dedicated server|sdk|public test|ptr\b|beta test|closed beta|open beta|demo\b|trial\b|starter pack|upgrade pack|season pass|expansion pass|character pack|skin pack|wallpaper|digital comic)\b/i;

export function looksLikeNonGame(title) {
  return NON_GAME_REGEX.test(String(title || ''));
}

/**
 * Membersihkan entri mentah Epic menjadi format seragam untuk pipeline deduplikasi.
 */
function toEpicEntry(rawTitle, meta = {}, filterNonGames = true) {
  const title = cleanDisplayTitle(rawTitle);
  if (!title || title.length < 2) return null;
  if (filterNonGames && looksLikeNonGame(title)) return null;

  const genres = Array.isArray(meta.genres)
    ? meta.genres.filter(Boolean)
    : [];

  return {
    title,
    platforms: ['epic'],
    epic: {
      appName: meta.appName ? String(meta.appName).trim() : '',
      namespace: meta.namespace ? String(meta.namespace).trim() : '',
      catalogItemId: meta.catalogItemId ? String(meta.catalogItemId).trim() : '',
      title,
      source: meta.source || 'manual',
    },
    genres,
    releaseYear: meta.releaseYear || null,
    status: meta.status || 'unplayed',
    playtimeMinutes: Number(meta.playtimeMinutes || 0),
    notes: meta.notes || '',
  };
}

function extractYear(rawDate) {
  if (!rawDate) return null;
  const match = String(rawDate).match(/\b(19\d{2}|20\d{2})\b/);
  return match ? Number(match[1]) : null;
}

function extractCategories(item) {
  const out = [];
  if (Array.isArray(item.genres)) {
    out.push(...item.genres.map((g) => (typeof g === 'string' ? g : g?.name || g?.path || '')));
  }
  const cats = item.metadata?.categories || item.categories;
  if (Array.isArray(cats)) {
    for (const c of cats) {
      const path = String(c?.path || c?.name || c || '').toLowerCase();
      if (path.startsWith('games') || path === 'applications' || path === 'software') continue;
      if (path === 'action') out.push('Action');
      else if (path === 'rpg') out.push('RPG');
      else if (path === 'adventure') out.push('Adventure');
      else if (path === 'strategy') out.push('Strategy');
      else if (path === 'shooter') out.push('Shooter');
      else if (path === 'indie') out.push('Indie');
      else if (path === 'simulation') out.push('Simulation');
      else if (path === 'racing') out.push('Racing');
      else if (path === 'sports') out.push('Sports');
      else if (path === 'puzzle') out.push('Puzzle');
      else if (path === 'horror') out.push('Horror');
    }
  }
  return [...new Set(out.filter(Boolean))];
}

/**
 * Mengambil objek Epic dari string tunggal atau beberapa objek JSON manifest (.item) yang ditempel berurutan.
 */
function tryParseMultipleJsonObjects(text) {
  const items = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escape = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        const chunk = text.slice(start, i + 1);
        try {
          items.push(JSON.parse(chunk));
        } catch {
          // Lewati blok rusak
        }
        start = -1;
      }
    }
  }
  return items;
}

/**
 * Mengekstrak array record dari struktur JSON Epic apapun (Official export, Legendary, Heroic, Manifest .item, generic array).
 */
function extractFromJsonValue(parsed, sourceHint) {
  const candidates = [];

  if (Array.isArray(parsed)) {
    return parsed.map((item) => ({ item, source: sourceHint || 'json-array' }));
  }

  if (parsed && typeof parsed === 'object') {
    // Manifest .item tunggal
    if (parsed.DisplayName && (parsed.AppName || parsed.CatalogItemId || parsed.InstallLocation)) {
      return [{ item: parsed, source: 'epic-manifest' }];
    }

    // Heroic / Legendary library format: { library: [...] } atau { records: [...] }
    const arrayKeys = ['records', 'library', 'games', 'entitlements', 'ownedGames', 'items', 'data'];
    for (const key of arrayKeys) {
      if (Array.isArray(parsed[key])) {
        candidates.push(...parsed[key].map((item) => ({ item, source: `json:${key}` })));
      }
    }

    // Legendary installed.json format: { "AppName": { title: "...", ... } }
    if (candidates.length === 0) {
      const vals = Object.entries(parsed);
      const looksLikeMap = vals.some(
        ([, v]) => v && typeof v === 'object' && (v.title || v.app_title || v.DisplayName || v.app_name)
      );
      if (looksLikeMap) {
        for (const [k, v] of vals) {
          if (v && typeof v === 'object') {
            candidates.push({ item: { app_name: v.app_name || k, ...v }, source: 'legendary-map' });
          }
        }
      }
    }
  }

  return candidates;
}

/**
 * Parser CSV sederhana yang mendukung nilai bertanda kutip.
 */
function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === ',' || ch === ';' || ch === '\t') && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Fungsi utama: mendeteksi format teks/file Epic secara otomatis lalu mengembalikan hasil terstruktur.
 */
export function parseEpicInput(rawText, options = {}) {
  const { filterNonGames = true } = options;
  const text = String(rawText || '').replace(/^\uFEFF/, '').trim();

  if (!text) {
    return { format: 'empty', items: [], skippedNonGames: 0, warnings: [] };
  }

  const warnings = [];
  let skippedNonGames = 0;
  const items = [];
  const seenKeys = new Set();

  const pushEntry = (title, meta) => {
    const cleaned = cleanDisplayTitle(title);
    if (!cleaned) return;
    if (filterNonGames && looksLikeNonGame(cleaned)) {
      skippedNonGames += 1;
      return;
    }
    const entry = toEpicEntry(cleaned, meta, false);
    if (!entry) return;
    const dedupKey = `${entry.epic.catalogItemId || ''}|${entry.epic.appName || ''}|${entry.title.toLowerCase()}`;
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);
    items.push(entry);
  };

  // --- Coba Parse sebagai JSON ---
  if (text.startsWith('{') || text.startsWith('[')) {
    let parsedList = null;
    let detectedFormat = 'json';

    try {
      const parsed = JSON.parse(text);
      parsedList = extractFromJsonValue(parsed);
      if (parsed?.DisplayName) detectedFormat = 'Epic Manifest (.item)';
      else if (Array.isArray(parsed)) detectedFormat = 'JSON Array';
      else if (parsed?.entitlements) detectedFormat = 'Epic Account Entitlements JSON';
      else if (parsed?.records) detectedFormat = 'Epic Records JSON';
      else if (parsed?.library) detectedFormat = 'Heroic / Legendary Library JSON';
      else detectedFormat = 'JSON Object';
    } catch {
      // Mungkin beberapa file .item manifest ditempel berurutan
      const multi = tryParseMultipleJsonObjects(text);
      if (multi.length > 0) {
        parsedList = multi.map((item) => ({ item, source: 'epic-manifest-batch' }));
        detectedFormat = `Batch Epic Manifest (${multi.length} objek)`;
      }
    }

    if (parsedList) {
      for (const { item, source } of parsedList) {
        if (typeof item === 'string') {
          pushEntry(item, { source: 'json-string' });
          continue;
        }
        if (!item || typeof item !== 'object') continue;

        const title =
          item.DisplayName ||
          item.title ||
          item.app_title ||
          item.entitlementName ||
          item.displayName ||
          item.productName ||
          item.metadata?.title ||
          item.name ||
          '';

        // Abaikan entri yang hanya berupa ID hex panjang (biasanya entitlement sistem/token Epic)
        if (!title || /^[0-9a-f]{24,}$/i.test(String(title).trim())) continue;

        const releaseDate =
          item.metadata?.releaseInfo?.[0]?.dateAdded ||
          item.releaseDate ||
          item.release_date ||
          item.metadata?.creationDate ||
          '';

        pushEntry(title, {
          appName: item.AppName || item.app_name || item.appName || '',
          namespace: item.CatalogNamespace || item.namespace || '',
          catalogItemId:
            item.CatalogItemId || item.catalogItemId || item.id || item.metadata?.id || '',
          genres: extractCategories(item),
          releaseYear: extractYear(releaseDate),
          source,
        });
      }

      if (items.length === 0 && skippedNonGames === 0) {
        warnings.push(
          'JSON berhasil dibaca, tetapi tidak ditemukan properti judul game yang dikenali (title, DisplayName, entitlementName, app_title).'
        );
      }

      return { format: detectedFormat, items, skippedNonGames, warnings };
    }
  }

  // --- Coba Parse sebagai CSV/TSV atau Teks Baris-per-Baris ---
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  if (lines.length === 0) {
    return { format: 'empty', items: [], skippedNonGames: 0, warnings: [] };
  }

  const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
  const looksLikeCsv =
    firstCols.length >= 2 &&
    firstCols.some((c) => ['title', 'judul', 'name', 'game', 'displayname'].includes(c));

  if (looksLikeCsv) {
    const titleIdx = firstCols.findIndex((c) =>
      ['title', 'judul', 'name', 'game', 'displayname'].includes(c)
    );
    const genreIdx = firstCols.findIndex((c) => ['genre', 'genres', 'kategori'].includes(c));
    const appIdx = firstCols.findIndex((c) => ['appname', 'app_name', 'id'].includes(c));
    const yearIdx = firstCols.findIndex((c) => ['year', 'tahun', 'releaseyear', 'release'].includes(c));

    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const title = cols[titleIdx];
      if (!title) continue;
      pushEntry(title, {
        appName: appIdx >= 0 ? cols[appIdx] : '',
        genres: genreIdx >= 0 && cols[genreIdx] ? cols[genreIdx].split(/[;/|]+/).map((g) => g.trim()) : [],
        releaseYear: yearIdx >= 0 ? extractYear(cols[yearIdx]) : null,
        source: 'csv',
      });
    }

    return { format: 'CSV / TSV', items, skippedNonGames, warnings };
  }

  // Plain text daftar judul per baris
  for (const rawLine of lines) {
    // Hapus bullet list "- ", "* ", nomor urut "1. ", atau checkbox "[x] "
    const cleaned = rawLine
      .replace(/^([-*•]|\d+[.)]|\[[ xX]\])\s+/, '')
      .trim();
    if (cleaned) {
      pushEntry(cleaned, { source: 'plain-text' });
    }
  }

  return { format: 'Daftar Teks (per baris)', items, skippedNonGames, warnings };
}

export async function fetchCloudEpicLibrary(accessKey = '') {
  const res = await fetch('/api/epic-library', {
    cache: 'no-store',
    headers: withAccessKey({}, accessKey),
  });
  if (!res.ok) {
    const err = new Error(`Gagal memuat Epic library (${res.status})`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  return Array.isArray(data.games) ? data.games : [];
}
