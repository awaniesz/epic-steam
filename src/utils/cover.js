const STEAM_APP_PATH = /\/steam\/apps\/(\d+)\//;

/**
 * Daftar URL cover yang dicoba berurutan. Selain URL aslinya, gambar header Steam
 * dicoba lewat host CDN lain karena tidak semua game tersedia di host yang sama
 * (game baru kadang hanya ada di host aset yang baru).
 */
export function coverCandidates(src) {
  if (!src) return [];
  const list = [String(src)];
  const match = String(src).match(STEAM_APP_PATH);
  if (match) {
    const id = match[1];
    list.push(`https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`);
    list.push(`https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`);
  }
  return [...new Set(list)];
}
