import { useState } from 'react';
import { IconClose, IconEpic } from './Icons.jsx';
import { epicCloudKey } from '../utils/cloudEpic.js';

const SOURCE_LABELS = {
  'vercel-blob': 'dari daftar Epic cloud',
  manual: 'impor / tambah manual',
};

function sourceLabel(game) {
  const source = game.epic?.source;
  if (!source) return '';
  return SOURCE_LABELS[source] || `sumber: ${source}`;
}

export default function EpicCleanupModal({ games, onClose, onApply, onBackup }) {
  const [selected, setSelected] = useState(() => new Set());

  const ids = games.map((g) => g.id);
  const chosen = ids.filter((id) => selected.has(id));

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="epic-cleanup-title"
    >
      <div className="modal modal-lg">
        <div className="modal-header">
          <h2 id="epic-cleanup-title" className="modal-title-row">
            <IconEpic size={18} />
            <span>Lepas label Epic ({games.length} game)</span>
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <IconClose />
          </button>
        </div>

        <div className="modal-body">
          <p className="helper-text">
            Untuk game yang sebenarnya hanya ada di Steam tetapi ikut tercatat di Epic. Game tidak
            dihapus: status, rating, catatan, dan data Steam tetap. Hanya sisi Epic-nya yang dilepas,
            dan judulnya disembunyikan dari muat ulang Epic cloud supaya tidak tergabung lagi. Centang
            hanya game yang memang bukan milik Anda di Epic.
          </p>

          <div className="cleanup-toolbar">
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setSelected(new Set(ids))}
              data-testid="cleanup-select-all"
            >
              Pilih semua ({games.length})
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setSelected(new Set())}
              data-testid="cleanup-clear"
            >
              Kosongkan pilihan
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={onBackup}
              data-testid="cleanup-backup"
            >
              Unduh backup dulu
            </button>
          </div>

          <ul className="cleanup-list">
            {games.map((game) => {
              const checked = selected.has(game.id);
              const epicTitle = game.epic?.title;
              const differs = epicTitle && epicCloudKey(epicTitle) !== epicCloudKey(game.title);
              const origin = sourceLabel(game);
              return (
                <li key={game.id}>
                  <label className={`cleanup-item${checked ? ' is-checked' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(game.id)}
                      aria-label={`Lepas Epic dari ${game.title}`}
                    />
                    <span className="cleanup-text">
                      <strong>{game.title}</strong>
                      {(differs || origin) && (
                        <span className="cleanup-meta">
                          {differs ? `Di Epic tercatat: ${epicTitle}` : ''}
                          {differs && origin ? ' \u00b7 ' : ''}
                          {origin}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          <div className="modal-footer">
            <button className="btn btn-secondary" onClick={onClose}>
              Batal
            </button>
            <button
              className="btn btn-danger"
              disabled={chosen.length === 0}
              onClick={() => onApply(chosen)}
              data-testid="cleanup-apply"
            >
              {chosen.length === 0
                ? 'Lepas Epic'
                : `Lepas Epic dari ${chosen.length} game`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
