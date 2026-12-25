/**
 * Hash isi yang stabil terhadap urutan kunci. Dipakai untuk mengetahui apakah sebuah game
 * berubah sejak sinkron terakhir (bukan untuk keamanan).
 *
 * Nilai yang tidak bisa diserialisasi JSON (undefined, fungsi, NaN) diperlakukan sama seperti
 * JSON.stringify memperlakukannya, supaya hash sebelum dan sesudah dikirim ke server sama.
 */
export function stableStringify(value) {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'number':
      return Number.isFinite(value) ? String(value) : 'null';
    case 'string':
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value.map((item) => stableStringify(item) ?? 'null').join(',')}]`;
      }
      const parts = [];
      for (const key of Object.keys(value).sort()) {
        const inner = stableStringify(value[key]);
        if (inner !== undefined) parts.push(`${JSON.stringify(key)}:${inner}`);
      }
      return `{${parts.join(',')}}`;
    }
    default:
      return undefined;
  }
}

/** cyrb53: hash 53-bit cepat dengan kemungkinan tabrakan yang dapat diabaikan untuk keperluan ini. */
export function hashString(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function hashValue(value) {
  return hashString(stableStringify(value) ?? 'null');
}
