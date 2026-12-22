import { useState } from 'react';
import { withAccessKey } from '../utils/api.js';
import { IconClose, IconSteam } from './Icons.jsx';

export default function SteamSyncModal({
  onClose,
  onImportGames,
  savedSteamId,
  onSaveSteamId,
  accessKey,
}) {
  const [steamIdOrUrl, setSteamIdOrUrl] = useState(savedSteamId || '');
  const [apiKey, setApiKey] = useState('');
  const [includeFree, setIncludeFree] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const response = await fetch('/api/steam-library', {
        method: 'POST',
        headers: withAccessKey({ 'Content-Type': 'application/json' }, accessKey),
        body: JSON.stringify({
          steamIdOrUrl: steamIdOrUrl.trim(),
          apiKey: apiKey.trim(),
          includeFree,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Gagal sinkronisasi Steam (HTTP ${response.status}).`);
      }

      onSaveSteamId(data.steamId || steamIdOrUrl.trim());

      const incoming = (data.games || []).map((g) => ({
        title: g.name,
        platforms: ['steam'],
        steam: g,
        playtimeMinutes: g.playtimeMinutes,
        lastPlayed: g.lastPlayed,
        headerImage: g.headerImage,
      }));

      onImportGames(incoming, `Steam (${data.profile?.personaName || data.steamId})`);
      onClose();
    } catch (err) {
      setError(err.message || 'Terjadi kesalahan saat menghubungi endpoint Steam.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="steam-modal-title">
      <div className="modal">
        <div className="modal-header">
          <h2 id="steam-modal-title" className="modal-title-row">
            <IconSteam size={18} />
            <span>Sinkronisasi Library Steam</span>
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <IconClose />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <p className="helper-text">
            Mengambil daftar game lewat serverless endpoint <code>/api/steam-library</code>.
            Pastikan privasi profil Steam <strong>Game details</strong> diset ke <strong>Public</strong>.
          </p>

          <label className="field">
            <span>SteamID64 atau URL Profil Steam</span>
            <input
              type="text"
              required
              value={steamIdOrUrl}
              onChange={(e) => setSteamIdOrUrl(e.target.value)}
              placeholder="76561198000000000 atau https://steamcommunity.com/id/username"
            />
          </label>

          <label className="field">
            <span>
              Steam Web API Key{' '}
              <small>(opsional jika <code>STEAM_API_KEY</code> sudah di-set di Vercel)</small>
            </span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Kosongkan jika sudah diset di environment server"
              autoComplete="off"
            />
            <small className="field-hint">
              Key tidak disimpan ke browser maupun repository — hanya dikirim per permintaan ke server proxy.
            </small>
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={includeFree}
              onChange={(e) => setIncludeFree(e.target.checked)}
            />
            <span>Sertakan game gratis yang pernah dimainkan</span>
          </label>

          {error && <div className="alert alert-error">{error}</div>}

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Batal
            </button>
            <button type="submit" className="btn btn-steam" disabled={loading}>
              {loading ? 'Menyinkronkan...' : 'Tarik Library Steam'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
