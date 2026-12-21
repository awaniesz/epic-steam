import { list } from '@vercel/blob';

const BLOB_PATH = 'epic-library.json';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  res.setHeader('Cache-Control', 'no-store, max-age=0');

  try {
    const { blobs } = await list({ prefix: BLOB_PATH, limit: 10 });
    const target = blobs.find((b) => b.pathname === BLOB_PATH) || blobs[0];

    if (!target) {
      return res.status(200).json({ updatedAt: null, total: 0, games: [] });
    }

    const url = new URL(target.url);
    url.searchParams.set('t', String(Date.now()));

    const resp = await fetch(url.toString(), { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`Failed reading blob: ${resp.status}`);
    }

    const data = await resp.json();
    return res.status(200).json(data);
  } catch (err) {
    console.error('epic-library error:', err);
    return res.status(500).json({ error: err?.message || 'Internal error' });
  }
}