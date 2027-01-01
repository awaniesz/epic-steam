import { hashValue } from './hash.js';
import { cleanDisplayTitle, extractNumbers, normalizeTitle } from './normalize.js';

export const STATUS_OPTIONS = [
  { value: 'unplayed', label: 'Belum Dimainkan' },
  { value: 'backlog', label: 'Backlog' },
  { value: 'playing', label: 'Sedang Dimainkan' },
  { value: 'completed', label: 'Tamat' },
  { value: 'paused', label: 'Ditunda' },
  { value: 'dropped', label: 'Berhenti' },
];

export const STATUS_LABELS = Object.fromEntries(
  STATUS_OPTIONS.map((item) => [item.value, item.label])
);

export function createGameId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `game_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Memastikan daftar platform unik dan berurutan konsisten (steam, epic).
 */
export function normalizePlatforms(platforms = [], steam = null, epic = null) {
  const set = new Set(Array.isArray(platforms) ? platforms : []);
  if (steam) set.add('steam');
  if (epic) set.add('epic');
  return ['steam', 'epic'].filter((p) => set.has(p));
}

/**
 * Normalisasi array genre agar rapi dan tidak ada duplikat beda huruf besar/kecil.
 */
export function normalizeGenres(genres) {
  const list = Array.isArray(genres)
    ? genres
    : typeof genres === 'string'
      ? genres.split(/[,;|/]+/)
      : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Memilih judul kanonik yang paling bersih (lebih pendek bila selisih hanya suffix edisi).
 */
function pickCanonicalTitle(existingTitle, incomingTitle) {
  const a = cleanDisplayTitle(existingTitle);
  const b = cleanDisplayTitle(incomingTitle);
  if (!a) return b;
  if (!b) return a;
  const aHasNoise = /(goty|edition|deluxe|definitive|enhanced|complete|ultimate)/i.test(a);
  const bHasNoise = /(goty|edition|deluxe|definitive|enhanced|complete|ultimate)/i.test(b);
  if (aHasNoise && !bHasNoise) return b;
  if (!aHasNoise && bHasNoise) return a;
  return a.length <= b.length ? a : b;
}

/**
 * Membuat record game baru berformat unified schema.
 */
export function buildGameRecord(raw = {}) {
  const title = cleanDisplayTitle(
    raw.title || raw.steam?.name || raw.epic?.title || 'Untitled Game'
  );
  const steam = raw.steam ? { ...raw.steam } : null;
  const epic = raw.epic ? { ...raw.epic } : null;
  const platforms = normalizePlatforms(raw.platforms, steam, epic);

  const rawPlaytime =
    raw.manualPlaytimeMinutes != null && raw.manualPlaytimeMinutes !== ''
      ? Number(raw.manualPlaytimeMinutes)
      : raw.playtimeMinutes != null
        ? Number(raw.playtimeMinutes)
        : Number(steam?.playtimeMinutes || 0);

  const validStatus = STATUS_OPTIONS.some((o) => o.value === raw.status)
    ? raw.status
    : rawPlaytime > 0
      ? 'backlog'
      : 'unplayed';

  const preferredPlatform =
    raw.preferredPlatform === 'steam' || raw.preferredPlatform === 'epic'
      ? raw.preferredPlatform
      : platforms.includes('steam')
        ? 'steam'
        : platforms[0] || null;

  return {
    id: raw.id || createGameId(),
    title,
    normalizedKey: normalizeTitle(title),
    platforms,
    steam,
    epic,
    genres: normalizeGenres(raw.genres),
    status: validStatus,
    rating:
      raw.rating !== null && raw.rating !== undefined && raw.rating !== ''
        ? Math.max(1, Math.min(10, Number(raw.rating)))
        : null,
    playtimeMinutes: Number.isFinite(rawPlaytime) ? Math.max(0, Math.round(rawPlaytime)) : 0,
    manualPlaytimeMinutes:
      raw.manualPlaytimeMinutes !== null &&
      raw.manualPlaytimeMinutes !== undefined &&
      raw.manualPlaytimeMinutes !== ''
        ? Math.max(0, Math.round(Number(raw.manualPlaytimeMinutes)))
        : null,
    releaseYear:
      raw.releaseYear && Number(raw.releaseYear) >= 1970 && Number(raw.releaseYear) <= 2035
        ? Number(raw.releaseYear)
        : null,
    headerImage:
      raw.headerImage ||
      steam?.headerImage ||
      (steam?.appid
        ? `https://cdn.akamai.steamstatic.com/steam/apps/${steam.appid}/header.jpg`
        : ''),
    lastPlayed: raw.lastPlayed || steam?.lastPlayed || null,
    notes: String(raw.notes || ''),
    preferredPlatform,
    // AppID Steam hasil pencocokan judul untuk game Epic-only (sumber cover & genre). Bukan kepemilikan.
    steamMatchAppId:
      !steam?.appid && Number.isInteger(Number(raw.steamMatchAppId)) && Number(raw.steamMatchAppId) > 0
        ? Number(raw.steamMatchAppId)
        : null,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

/**
 * Menggabungkan dua record game menjadi satu record lintas platform tanpa kehilangan metadata pengguna.
 */
export function mergeTwoRecords(target, source) {
  const steam = target.steam || source.steam
    ? { ...(source.steam || {}), ...(target.steam || {}) }
    : null;
  // Jika keduanya punya Steam, ambil playtime & lastPlayed terbaru dari source bila lebih baru
  if (target.steam && source.steam) {
    steam.playtimeMinutes = Math.max(
      Number(target.steam.playtimeMinutes || 0),
      Number(source.steam.playtimeMinutes || 0)
    );
    if (
      source.steam.lastPlayed &&
      (!target.steam.lastPlayed || source.steam.lastPlayed > target.steam.lastPlayed)
    ) {
      steam.lastPlayed = source.steam.lastPlayed;
    }
    steam.headerImage = target.steam.headerImage || source.steam.headerImage || '';
    steam.iconUrl = target.steam.iconUrl || source.steam.iconUrl || '';
  }

  const epic = target.epic || source.epic
    ? { ...(source.epic || {}), ...(target.epic || {}) }
    : null;

  const platforms = normalizePlatforms([...target.platforms, ...source.platforms], steam, epic);
  const genres = normalizeGenres([...(target.genres || []), ...(source.genres || [])]);

  // Pertahankan manualPlaytimeMinutes milik target jika sudah di-edit user
  const manualPlaytimeMinutes =
    target.manualPlaytimeMinutes != null
      ? target.manualPlaytimeMinutes
      : source.manualPlaytimeMinutes != null
        ? source.manualPlaytimeMinutes
        : null;

  const derivedPlaytime =
    manualPlaytimeMinutes != null
      ? manualPlaytimeMinutes
      : Math.max(
          Number(target.playtimeMinutes || 0),
          Number(source.playtimeMinutes || 0),
          Number(steam?.playtimeMinutes || 0)
        );

  const lastPlayed =
    [target.lastPlayed, source.lastPlayed, steam?.lastPlayed]
      .filter(Boolean)
      .sort()
      .pop() || null;

  // Pertahankan status non-default user jika ada
  let status = target.status;
  if ((status === 'unplayed' || !status) && source.status && source.status !== 'unplayed') {
    status = source.status;
  }

  const notes = [target.notes, source.notes]
    .map((n) => String(n || '').trim())
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .join(' | ');

  // Jika keduanya ada di Steam & Epic, default preferensi tetap Steam
  const preferredPlatform =
    target.preferredPlatform === 'steam' || target.preferredPlatform === 'epic'
      ? target.preferredPlatform
      : platforms.includes('steam')
        ? 'steam'
        : platforms[0] || null;

  return {
    ...target,
    title: pickCanonicalTitle(target.title, source.title),
    normalizedKey: normalizeTitle(pickCanonicalTitle(target.title, source.title)),
    platforms,
    steam,
    epic,
    genres,
    status,
    rating: target.rating ?? source.rating ?? null,
    playtimeMinutes: derivedPlaytime,
    manualPlaytimeMinutes,
    releaseYear: target.releaseYear || source.releaseYear || null,
    headerImage: target.headerImage || source.headerImage || steam?.headerImage || '',
    lastPlayed,
    notes,
    preferredPlatform,
    steamMatchAppId: steam?.appid ? null : target.steamMatchAppId || source.steamMatchAppId || null,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Dua record dianggap produk berbeda bila keduanya punya Steam AppID dan nilainya tidak sama
 * (mis. "Skyrim" dan "Skyrim Special Edition", atau dua versi "Resident Evil 4").
 * Normalisasi judul menyamakan nama-nama itu, tetapi keduanya produk Steam yang dibeli terpisah.
 */
function withoutTimestamp(record) {
  const { updatedAt, ...rest } = record; // eslint-disable-line no-unused-vars
  return rest;
}

function hasSameContent(a, b) {
  return hashValue(withoutTimestamp(a)) === hashValue(withoutTimestamp(b));
}

function isDistinctSteamProduct(a, b) {
  const idA = a.steam?.appid;
  const idB = b.steam?.appid;
  return Boolean(idA && idB && Number(idA) !== Number(idB));
}

/**
 * Menggabungkan batch game masuk (Steam sync / Epic import / Restore JSON)
 * ke library saat ini dengan deduplikasi otomatis.
 */
export function mergeIntoLibrary(existingGames, incomingRawList) {
  const games = existingGames.map((g) => buildGameRecord(g));
  const stats = {
    added: 0,
    updated: 0,
    mergedCrossStore: 0,
    duplicatesCollapsed: 0,
  };

  for (const raw of incomingRawList) {
    const incoming = buildGameRecord(raw);
    if (!incoming.title) continue;

    // 1. Cocokkan berdasar Steam AppID
    let matchIndex = -1;
    if (incoming.steam?.appid) {
      matchIndex = games.findIndex(
        (g) => g.steam?.appid && Number(g.steam.appid) === Number(incoming.steam.appid)
      );
    }

    // 2. Cocokkan berdasar Epic AppName / CatalogItemId
    if (matchIndex === -1 && (incoming.epic?.appName || incoming.epic?.catalogItemId)) {
      matchIndex = games.findIndex(
        (g) =>
          (incoming.epic?.catalogItemId &&
            g.epic?.catalogItemId === incoming.epic.catalogItemId) ||
          (incoming.epic?.appName && g.epic?.appName === incoming.epic.appName)
      );
    }

    // 3. Cocokkan berdasar judul yang sudah dinormalisasi (cross-store dedup!)
    if (matchIndex === -1 && incoming.normalizedKey) {
      matchIndex = games.findIndex(
        (g) =>
          g.normalizedKey &&
          g.normalizedKey === incoming.normalizedKey &&
          !isDistinctSteamProduct(g, incoming)
      );
    }

    if (matchIndex === -1) {
      games.push(incoming);
      stats.added += 1;
    } else {
      const prev = games[matchIndex];
      const prevCount = prev.platforms.length;
      const mergedRecord = mergeTwoRecords(prev, incoming);
      // Gabungan yang isinya sama persis (selain cap waktu) bukan perubahan: pertahankan record lama
      // agar updatedAt tidak ikut berubah tiap sync. Tanpa ini setiap sync Steam menandai SELURUH
      // library sebagai "diubah", yang membuat sinkron cloud antar browser saling menimpa.
      const merged = hasSameContent(prev, mergedRecord) ? prev : mergedRecord;
      games[matchIndex] = merged;

      if (merged.platforms.length > prevCount && prevCount > 0) {
        stats.mergedCrossStore += 1;
      } else {
        stats.updated += 1;
      }
      stats.duplicatesCollapsed += 1;
    }
  }

  return { games, stats };
}

/**
 * Profil judul yang dihitung SEKALI per game: judul ternormalisasi, himpunan angka sekuel,
 * bigram karakter, dan himpunan token. Versi lama menghitung ulang semuanya untuk setiap
 * pasangan (O(n^2) normalisasi regex), sehingga 1000 game butuh puluhan detik.
 */
function buildTitleProfile(title) {
  const loose = normalizeTitle(title, { loose: true });
  if (!loose) return null;

  const compact = loose.replace(/\s+/g, '');
  const bigrams = new Map();
  for (let i = 0; i < compact.length - 1; i++) {
    const bg = compact.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }

  return {
    loose,
    nums: extractNumbers(loose),
    compact,
    bigrams,
    bigramTotal: Math.max(0, compact.length - 1),
    tokens: new Set(loose.split(/\s+/).filter(Boolean)),
  };
}

function profileDice(a, b) {
  if (!a.compact || !b.compact) return 0;
  if (a.compact === b.compact) return 1;
  if (a.compact.length < 2 || b.compact.length < 2) return 0;

  const [small, large] = a.bigrams.size <= b.bigrams.size ? [a, b] : [b, a];
  let intersect = 0;
  for (const [bg, count] of small.bigrams) {
    const other = large.bigrams.get(bg);
    if (other) intersect += Math.min(count, other);
  }
  return (2 * intersect) / (a.bigramTotal + b.bigramTotal);
}

function profileJaccard(a, b) {
  if (a.tokens.size === 0 || b.tokens.size === 0) return 0;
  let inter = 0;
  for (const t of a.tokens) {
    if (b.tokens.has(t)) inter += 1;
  }
  const union = a.tokens.size + b.tokens.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Batas atas skor tanpa menghitung bigram: Dice <= 2*min/(n1+n2), Jaccard <= min/max.
 * Pasangan yang batas atasnya di bawah threshold dilewati tanpa mengubah hasil akhir.
 */
function canReachThreshold(a, b, threshold) {
  const total = a.bigramTotal + b.bigramTotal;
  const diceBound =
    a.compact === b.compact
      ? 1
      : a.bigramTotal === 0 || b.bigramTotal === 0
        ? 0
        : (2 * Math.min(a.bigramTotal, b.bigramTotal)) / total;
  const jaccardBound =
    Math.min(a.tokens.size, b.tokens.size) / Math.max(a.tokens.size, b.tokens.size);
  return diceBound >= threshold || jaccardBound >= threshold;
}

/**
 * Mencari pasangan kandidat duplikat yang belum tergabung menggunakan fuzzy similarity.
 * Hasil (isi dan urutan) identik dengan implementasi naif sebelumnya.
 */
export function findPotentialDuplicates(games, threshold = 0.78) {
  // Judul dengan angka sekuel berbeda tidak pernah dianggap mirip, jadi cukup bandingkan
  // di dalam kelompok yang angka sekuelnya sama.
  const buckets = new Map();
  games.forEach((game, index) => {
    const profile = buildTitleProfile(game.title);
    if (!profile) return;
    const entry = { game, index, profile };
    const bucket = buckets.get(profile.nums);
    if (bucket) bucket.push(entry);
    else buckets.set(profile.nums, [entry]);
  });

  const found = [];
  for (const bucket of buckets.values()) {
    for (let i = 0; i < bucket.length; i++) {
      for (let j = i + 1; j < bucket.length; j++) {
        const a = bucket[i];
        const b = bucket[j];
        const identical = a.profile.loose === b.profile.loose;

        let score = 1;
        if (!identical) {
          if (!canReachThreshold(a.profile, b.profile, threshold)) continue;
          score = Math.max(profileDice(a.profile, b.profile), profileJaccard(a.profile, b.profile));
        }
        if (score < threshold) continue;

        found.push({
          order: [a.index, b.index],
          candidate: {
            key: `${a.game.id}__${b.game.id}`,
            gameA: a.game,
            gameB: b.game,
            score: Number(score.toFixed(2)),
            reason: identical
              ? 'Judul identik (beda edisi / remaster)'
              : `Kemiripan judul ${Math.round(score * 100)}%`,
          },
        });
      }
    }
  }

  // Skor tertinggi dulu; skor sama mengikuti urutan pasangan di library (sama seperti sebelumnya).
  return found
    .sort(
      (x, y) =>
        y.candidate.score - x.candidate.score ||
        x.order[0] - y.order[0] ||
        x.order[1] - y.order[1]
    )
    .map((item) => item.candidate);
}

/**
 * Identitas sebuah game untuk menandai pasangan "bukan duplikat": Steam AppID bila ada (tetap walau
 * judul diedit), selain itu judul ternormalisasi. Tidak memakai id record karena id game Epic berbeda
 * di tiap browser, sedangkan tanda ini ikut tersinkron ke cloud.
 */
function duplicateToken(game) {
  const appid = game?.steam?.appid;
  if (appid) return `s${Number(appid)}`;
  const key = game?.normalizedKey || normalizeTitle(game?.title || '');
  return `k${String(key).slice(0, 100)}`;
}

/** Kunci pasangan (tidak peduli urutan A/B) untuk daftar "bukan duplikat". */
export function duplicatePairKey(gameA, gameB) {
  return [duplicateToken(gameA), duplicateToken(gameB)].sort().join('|');
}

/** Membuang kandidat yang sudah ditandai pengguna sebagai bukan duplikat. */
export function filterNotDuplicates(candidates, notDuplicateKeys = []) {
  if (!notDuplicateKeys || notDuplicateKeys.length === 0) return candidates;
  const marked = new Set(notDuplicateKeys);
  return candidates.filter((c) => !marked.has(duplicatePairKey(c.gameA, c.gameB)));
}

/**
 * Memisahkan satu record lintas platform menjadi dua record terpisah (Steam & Epic).
 */
export function splitCrossStoreRecord(game) {
  if (!game.steam || !game.epic) return [game];

  const steamRecord = buildGameRecord({
    title: game.steam.name || game.title,
    platforms: ['steam'],
    steam: game.steam,
    epic: null,
    genres: game.genres,
    status: game.status,
    rating: game.rating,
    playtimeMinutes: game.steam.playtimeMinutes || game.playtimeMinutes,
    releaseYear: game.releaseYear,
    headerImage: game.headerImage || game.steam.headerImage || '',
    lastPlayed: game.lastPlayed || game.steam.lastPlayed || null,
    notes: game.notes,
    preferredPlatform: 'steam',
  });

  const epicRecord = buildGameRecord({
    title: game.epic.title || game.title,
    platforms: ['epic'],
    steam: null,
    epic: game.epic,
    genres: game.genres,
    status: 'unplayed',
    rating: null,
    playtimeMinutes: 0,
    releaseYear: game.releaseYear,
    headerImage: '',
    lastPlayed: null,
    notes: '',
    preferredPlatform: 'epic',
  });

  return [steamRecord, epicRecord];
}
