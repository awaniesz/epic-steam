export function formatPlaytimeHours(minutes, withUnit = true) {
  const m = Number(minutes || 0);
  if (!Number.isFinite(m) || m <= 0) return withUnit ? '0 jam' : '0';
  const hours = m / 60;
  const formatted = hours < 10 ? hours.toFixed(1) : Math.round(hours).toString();
  return withUnit ? `${formatted} jam` : formatted;
}

export function formatLastPlayed(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

const STATUS_ORDER = {
  playing: 1,
  backlog: 2,
  unplayed: 3,
  paused: 4,
  completed: 5,
  dropped: 6,
};

const PLATFORM_ORDER = (platforms = []) => {
  if (platforms.includes('steam') && platforms.includes('epic')) return 1;
  if (platforms.includes('steam')) return 2;
  if (platforms.includes('epic')) return 3;
  return 4;
};

/**
 * Mengurutkan array game berdasarkan kolom dan arah yang dipilih.
 */
export function sortGames(games, sortKey, sortDir = 'asc') {
  const factor = sortDir === 'desc' ? -1 : 1;
  return [...games].sort((a, b) => {
    let cmp = 0;

    switch (sortKey) {
      case 'title':
        cmp = a.title.localeCompare(b.title, 'id', { sensitivity: 'base' });
        break;
      case 'platform':
        cmp = PLATFORM_ORDER(a.platforms) - PLATFORM_ORDER(b.platforms);
        break;
      case 'status':
        cmp = (STATUS_ORDER[a.status] || 99) - (STATUS_ORDER[b.status] || 99);
        break;
      case 'genre': {
        const ga = (a.genres?.[0] || 'zzz').toLowerCase();
        const gb = (b.genres?.[0] || 'zzz').toLowerCase();
        cmp = ga.localeCompare(gb);
        break;
      }
      case 'playtime':
        cmp = Number(a.playtimeMinutes || 0) - Number(b.playtimeMinutes || 0);
        break;
      case 'year':
        cmp = Number(a.releaseYear || 0) - Number(b.releaseYear || 0);
        break;
      case 'rating':
        cmp = Number(a.rating || 0) - Number(b.rating || 0);
        break;
      case 'lastPlayed': {
        const ta = a.lastPlayed ? new Date(a.lastPlayed).getTime() : 0;
        const tb = b.lastPlayed ? new Date(b.lastPlayed).getTime() : 0;
        cmp = ta - tb;
        break;
      }
      default:
        cmp = a.title.localeCompare(b.title);
    }

    if (cmp === 0) {
      return a.title.localeCompare(b.title, 'id', { sensitivity: 'base' });
    }
    return cmp * factor;
  });
}
