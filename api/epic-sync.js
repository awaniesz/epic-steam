import { list, put } from '@vercel/blob';

const BLOB_PATH = 'epic-library.json';

function normalizeKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function readExistingGames() {
  const { blobs } = await list({ prefix: BLOB_PATH, limit: 10 });
  const target = blobs.find((b) => b.pathname === BLOB_PATH) || blobs[0];
  if (!target) return [];

  const url = new URL(target.url);
  url.searchParams.set('t', String(Date.now()));

  const resp = await fetch(url.toString(), { cache: 'no-store' });
  if (!resp.ok) return [];

  const data = await resp.json();
  return Array.isArray(data?.games) ? data.games : [];
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const secret = process.env.SYNC_SECRET;
  const authHeader = req.headers.authorization || '';
  if (!secret || authHeader !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const incoming = Array.isArray(body.games) ? body.games : [];
    const existing = await readExistingGames();

    const map = new Map();
    for (const item of existing) {
      const key = normalizeKey(item.title);
      if (key) map.set(key, item);
    }

    let added = 0;
    for (const raw of incoming) {
      const title = String(raw?.title || '').trim();
      const key = normalizeKey(title);
      if (!key) continue;

      const publisher = String(raw?.publisher || '').trim();
      const acquiredAt = raw?.acquiredAt || null;

      if (!map.has(key)) {
        map.set(key, {
          title,
          publisher,
          platform: 'epic',
          acquiredAt,
        });
        added++;
      } else {
        const prev = map.get(key);
        if (!prev.publisher && publisher) prev.publisher = publisher;
        if (acquiredAt && (!prev.acquiredAt || acquiredAt < prev.acquiredAt)) {
          prev.acquiredAt = acquiredAt;
        }
      }
    }

    const games = Array.from(map.values()).sort((a, b) =>
      a.title.localeCompare(b.title)
    );
    const updatedAt = new Date().toISOString();

    await put(
      BLOB_PATH,
      JSON.stringify({ updatedAt, total: games.length, games }),
      {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json',
        cacheControlMaxAge: 60,
      }
    );

    return res.status(200).json({
      ok: true,
      added,
      total: games.length,
      updatedAt,
    });
  } catch (err) {
    console.error('epic-sync error:', err);
    return res.status(500).json({ error: err?.message || 'Internal error' });
  }
}