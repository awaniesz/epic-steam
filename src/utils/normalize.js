/**
 * Kamus angka Romawi ke Arab untuk token di tengah/akhir judul
 * (tanpa mengubah huruf "I" agar judul seperti "I Am Alive" tetap aman).
 */
const ROMAN_MAP = {
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
  x: '10',
  xi: '11',
  xii: '12',
};

const EDITION_PHRASES = [
  'game of the year edition',
  'game of the year',
  'digital deluxe edition',
  'digital deluxe',
  'definitive edition',
  'enhanced edition',
  'complete edition',
  'ultimate edition',
  'deluxe edition',
  'standard edition',
  'anniversary edition',
  'legendary edition',
  'special edition',
  'premium edition',
  "collector's edition",
  'collectors edition',
  'gold edition',
  'goty edition',
  'goty',
  'bundle edition',
  'pc edition',
  'windows edition',
  'epic games edition',
  'steam edition',
  'original edition',
];

const LOOSE_EXTRA_PHRASES = [
  "director's cut",
  'directors cut',
  'remastered edition',
  'remastered',
  'hd remaster',
  'remake intergrade',
  'intergrade',
  'classic',
];

/**
 * Regex frasa edisi dikompilasi SEKALI (bukan di setiap pemanggilan normalizeTitle).
 * Urutan dari frasa terpanjang agar pencocokan bersih.
 */
function compilePhrases(phrases) {
  return phrases
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((phrase) => {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'gi');
    });
}

const STRICT_PHRASE_REGEXES = compilePhrases(EDITION_PHRASES);
const LOOSE_PHRASE_REGEXES = compilePhrases([...EDITION_PHRASES, ...LOOSE_EXTRA_PHRASES]);

/**
 * "X" hanya dianggap angka Romawi 10 bila berada di akhir judul. Di tengah judul ia hampir
 * selalu berarti "x" (crossover, mis. "Street Fighter X Tekken"). Di akhir judul pun, beberapa
 * seri memakai X sebagai nama, bukan angka ("Mega Man X", "Pokemon X").
 */
function isRomanTen(tokens, index) {
  if (index !== tokens.length - 1) return false;
  const prev = tokens[index - 1];
  const prev2 = tokens[index - 2];
  if (prev === 'pokemon') return false;
  if (prev === 'man' && prev2 === 'mega') return false;
  return true;
}

function stripDiacritics(str) {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Membersihkan noise visual dari judul display tanpa menghilangkan identitas game.
 */
export function cleanDisplayTitle(raw) {
  return String(raw || '')
    .replace(/[™®©]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalisasi ketat untuk deduplikasi otomatis lintas Steam & Epic Games.
 * Menghapus penanda edisi/tier (GOTY, Deluxe, Definitive, Enhanced, Complete, dll),
 * namun mempertahankan pembeda substansial seperti "Remake" vs game original.
 */
export function normalizeTitle(raw, options = {}) {
  const { loose = false } = options;
  let s = stripDiacritics(String(raw || '').toLowerCase());

  // Hapus simbol trademark dan penanda tahun dalam tanda kurung jika di akhir (mis. "(2013)")
  s = s.replace(/[™®©]/g, ' ');
  s = s.replace(/&/g, ' and ');
  s = s.replace(/\[(pc|win|win64|steam|epic|egs|goty|deluxe)\]/gi, ' ');
  s = s.replace(/\((pc|win|win64|steam|epic|egs|goty|deluxe)\)/gi, ' ');

  // Hapus frasa edisi umum
  const phraseRegexes = loose ? LOOSE_PHRASE_REGEXES : STRICT_PHRASE_REGEXES;
  for (const regex of phraseRegexes) {
    s = s.replace(regex, ' ');
  }

  // Hapus kata "edition" sisa yang berdiri sendiri di akhir
  s = s.replace(/\b(edition|win64|x64)\b/g, ' ');

  // Ganti tanda baca dengan spasi (pertahankan angka & huruf)
  s = s.replace(/['’`]/g, '');
  s = s.replace(/[^a-z0-9]+/g, ' ');

  // Konversi angka Romawi menjadi digit & hapus kata sandang "the" di awal
  const rawTokens = s.trim().split(/\s+/).filter(Boolean);
  const tokens = rawTokens.map((tok, i) => {
    if (tok === 'x') return isRomanTen(rawTokens, i) ? ROMAN_MAP.x : tok;
    return ROMAN_MAP[tok] || tok;
  });

  if (tokens.length > 1 && tokens[0] === 'the') {
    tokens.shift();
  }

  return tokens.join(' ');
}

/**
 * Ekstraksi himpunan angka sekuel untuk mencegah false positive seperti
 * "Witcher 2" dianggap duplikat dari "Witcher 3".
 */
export function extractNumbers(normalizedStr) {
  return (String(normalizedStr || '').match(/\b\d+\b/g) || []).join(',');
}

/**
 * Menghitung Dice coefficient berbasis bigram karakter (0..1).
 */
function bigramDice(a, b) {
  const s1 = a.replace(/\s+/g, '');
  const s2 = b.replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const map = new Map();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }

  let intersect = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = map.get(bg) || 0;
    if (count > 0) {
      intersect += 1;
      map.set(bg, count - 1);
    }
  }

  return (2 * intersect) / (s1.length - 1 + (s2.length - 1));
}

/**
 * Menghitung Jaccard similarity antar token judul (0..1).
 */
function tokenJaccard(a, b) {
  const t1 = new Set(a.split(/\s+/).filter(Boolean));
  const t2 = new Set(b.split(/\s+/).filter(Boolean));
  if (t1.size === 0 || t2.size === 0) return 0;
  let inter = 0;
  for (const t of t1) {
    if (t2.has(t)) inter += 1;
  }
  const union = t1.size + t2.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Skor kemiripan gabungan untuk deteksi kandidat duplikat fuzzy.
 */
export function titleSimilarity(rawA, rawB) {
  const a = normalizeTitle(rawA, { loose: true });
  const b = normalizeTitle(rawB, { loose: true });
  if (!a || !b) return 0;
  if (a === b) return 1;

  // Jangan samakan dua judul berbeda angka sekuel (mis. "portal 2" vs "portal 1" atau "bioshock 2")
  const numsA = extractNumbers(a);
  const numsB = extractNumbers(b);
  if (numsA !== numsB) return 0;

  return Math.max(bigramDice(a, b), tokenJaccard(a, b));
}
