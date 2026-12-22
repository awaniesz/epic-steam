import { useState } from 'react';
import { STATUS_OPTIONS, buildGameRecord } from '../utils/dedup.js';
import { playtimeHoursText, resolvePlaytimeInput } from '../utils/playtime.js';
import { IconClose } from './Icons.jsx';

export default function AddEditGameModal({ initialGame, onClose, onSave }) {
  const isEdit = Boolean(initialGame);
  const [title, setTitle] = useState(initialGame?.title || '');
  const [hasSteam, setHasSteam] = useState(
    initialGame ? initialGame.platforms.includes('steam') : true
  );
  const [hasEpic, setHasEpic] = useState(
    initialGame ? initialGame.platforms.includes('epic') : false
  );
  const [steamAppId, setSteamAppId] = useState(
    initialGame?.steam?.appid ? String(initialGame.steam.appid) : ''
  );
  const [epicAppName, setEpicAppName] = useState(initialGame?.epic?.appName || '');
  const [genresText, setGenresText] = useState((initialGame?.genres || []).join(', '));
  const [status, setStatus] = useState(initialGame?.status || 'backlog');
  const [playtimeHours, setPlaytimeHours] = useState(playtimeHoursText(initialGame?.playtimeMinutes));
  const [releaseYear, setReleaseYear] = useState(
    initialGame?.releaseYear ? String(initialGame.releaseYear) : ''
  );
  const [rating, setRating] = useState(
    initialGame?.rating != null ? String(initialGame.rating) : ''
  );
  const [notes, setNotes] = useState(initialGame?.notes || '');
  const [preferredPlatform, setPreferredPlatform] = useState(
    initialGame?.preferredPlatform || 'steam'
  );
  const [error, setError] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Judul game wajib diisi.');
      return;
    }
    if (!hasSteam && !hasEpic) {
      setError('Pilih minimal satu platform (Steam atau Epic Games).');
      return;
    }

    const platforms = [];
    if (hasSteam) platforms.push('steam');
    if (hasEpic) platforms.push('epic');

    // Playtime hanya dikunci sebagai "manual" bila pengguna benar-benar mengubah kolomnya.
    const { playtimeMinutes: minutes, manualPlaytimeMinutes } = resolvePlaytimeInput(
      initialGame,
      playtimeHours
    );
    const parsedAppId = steamAppId.trim() ? Number(steamAppId.trim()) : null;

    const steamObj = hasSteam
      ? {
          ...(initialGame?.steam || {}),
          appid: parsedAppId && Number.isInteger(parsedAppId) ? parsedAppId : initialGame?.steam?.appid || null,
          name: title.trim(),
          playtimeMinutes: initialGame?.steam?.playtimeMinutes ?? minutes,
          headerImage:
            initialGame?.steam?.headerImage ||
            (parsedAppId
              ? `https://cdn.akamai.steamstatic.com/steam/apps/${parsedAppId}/header.jpg`
              : ''),
        }
      : null;

    const epicObj = hasEpic
      ? {
          ...(initialGame?.epic || {}),
          appName: epicAppName.trim(),
          title: title.trim(),
          source: initialGame?.epic?.source || 'manual',
        }
      : null;

    const record = buildGameRecord({
      ...(initialGame || {}),
      title: title.trim(),
      platforms,
      steam: steamObj,
      epic: epicObj,
      genres: genresText,
      status,
      playtimeMinutes: minutes,
      manualPlaytimeMinutes,
      releaseYear: releaseYear ? Number(releaseYear) : null,
      rating: rating !== '' ? Number(rating) : null,
      notes: notes.trim(),
      preferredPlatform: platforms.includes(preferredPlatform)
        ? preferredPlatform
        : platforms[0],
      updatedAt: new Date().toISOString(),
    });

    onSave(record, isEdit);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="edit-modal-title">
      <div className="modal">
        <div className="modal-header">
          <h2 id="edit-modal-title">{isEdit ? 'Edit Game' : 'Tambah Game Manual'}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <IconClose />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <label className="field">
            <span>Judul Game *</span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Misal: Hades II"
            />
          </label>

          <div className="field">
            <span>Platform Kepemilikan</span>
            <div className="inline-checks">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={hasSteam}
                  onChange={(e) => setHasSteam(e.target.checked)}
                />
                <span>Steam</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={hasEpic}
                  onChange={(e) => setHasEpic(e.target.checked)}
                />
                <span>Epic Games</span>
              </label>
            </div>
          </div>

          <div className="form-grid-2">
            {hasSteam && (
              <label className="field">
                <span>Steam AppID (opsional)</span>
                <input
                  type="number"
                  value={steamAppId}
                  onChange={(e) => setSteamAppId(e.target.value)}
                  placeholder="Contoh: 292030"
                />
              </label>
            )}
            {hasEpic && (
              <label className="field">
                <span>Epic AppName (opsional)</span>
                <input
                  type="text"
                  value={epicAppName}
                  onChange={(e) => setEpicAppName(e.target.value)}
                  placeholder="Contoh: Calluna"
                />
              </label>
            )}
          </div>

          <div className="form-grid-2">
            <label className="field">
              <span>Status Main</span>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Platform Utama</span>
              <select
                value={preferredPlatform}
                onChange={(e) => setPreferredPlatform(e.target.value)}
              >
                <option value="steam">Steam</option>
                <option value="epic">Epic Games</option>
              </select>
            </label>
          </div>

          <label className="field">
            <span>Genre (pisahkan dengan koma)</span>
            <input
              type="text"
              value={genresText}
              onChange={(e) => setGenresText(e.target.value)}
              placeholder="Action, RPG, Indie"
            />
          </label>

          <div className="form-grid-3">
            <label className="field">
              <span>Playtime (jam)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={playtimeHours}
                onChange={(e) => setPlaytimeHours(e.target.value)}
              />
            </label>

            <label className="field">
              <span>Tahun Rilis</span>
              <input
                type="number"
                min="1970"
                max="2035"
                value={releaseYear}
                onChange={(e) => setReleaseYear(e.target.value)}
                placeholder="2024"
              />
            </label>

            <label className="field">
              <span>Rating (1–10)</span>
              <input
                type="number"
                step="0.5"
                min="1"
                max="10"
                value={rating}
                onChange={(e) => setRating(e.target.value)}
                placeholder="—"
              />
            </label>
          </div>

          <label className="field">
            <span>Catatan</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Progres, mod, DLC yang dimiliki, dll."
            />
          </label>

          {error && <div className="alert alert-error">{error}</div>}

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary">
              {isEdit ? 'Simpan Perubahan' : 'Tambahkan Game'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
