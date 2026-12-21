import { useMemo, useState } from 'react';
import { parseEpicInput } from '../utils/epicParser.js';
import { IconClose, IconEpic } from './Icons.jsx';

export default function EpicImportModal({ onClose, onImportGames }) {
  const [rawText, setRawText] = useState('');
  const [filterNonGames, setFilterNonGames] = useState(true);

  const preview = useMemo(
    () => parseEpicInput(rawText, { filterNonGames }),
    [rawText, filterNonGames]
  );

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(String(reader.result || ''));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleImport = () => {
    if (preview.items.length === 0) return;
    onImportGames(preview.items, `Epic Games (${preview.format})`);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="epic-modal-title">
      <div className="modal modal-lg">
        <div className="modal-header">
          <h2 id="epic-modal-title" className="modal-title-row">
            <IconEpic size={18} />
            <span>Import Library Epic Games Store</span>
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <IconClose />
          </button>
        </div>

        <div className="modal-body">
          <p className="helper-text">
            Mendukung otomatis: <strong>JSON ekspor akun Epic</strong>, <strong>Legendary / Heroic library JSON</strong>,{' '}
            <strong>Epic Manifest (.item)</strong> (tunggal atau banyak), <strong>CSV/TSV</strong>, atau{' '}
            <strong>daftar judul per baris</strong>.
          </p>

          <div className="upload-row">
            <label className="btn btn-secondary file-btn">
              <span>Pilih File (.json / .item / .csv / .txt)</span>
              <input
                type="file"
                accept=".json,.item,.csv,.tsv,.txt"
                onChange={handleFileChange}
                hidden
              />
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={filterNonGames}
                onChange={(e) => setFilterNonGames(e.target.checked)}
              />
              <span>Saring otomatis DLC / Soundtrack / Artbook / Demo</span>
            </label>
          </div>

          <label className="field">
            <span>Atau tempel isi file / daftar game di sini</span>
            <textarea
              rows={8}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Contoh daftar teks:\nControl\nDeath Stranding\nHades\n\nAtau tempel langsung isi JSON dari Legendary / Heroic / Epic Account Export.`}
            />
          </label>

          {preview.warnings.length > 0 && (
            <div className="alert alert-warning">{preview.warnings.join(' ')}</div>
          )}

          {rawText.trim() && (
            <div className="preview-box">
              <div className="preview-header">
                <span>
                  Format terdeteksi: <strong>{preview.format}</strong>
                </span>
                <span>
                  <strong>{preview.items.length}</strong> game siap diimpor
                  {preview.skippedNonGames > 0 &&
                    ` (${preview.skippedNonGames} non-game disaring)`}
                </span>
              </div>

              {preview.items.length > 0 && (
                <ul className="preview-list">
                  {preview.items.slice(0, 10).map((item, idx) => (
                    <li key={`${item.title}-${idx}`}>
                      <span>{item.title}</span>
                      {item.genres.length > 0 && (
                        <small>{item.genres.join(', ')}</small>
                      )}
                    </li>
                  ))}
                  {preview.items.length > 10 && (
                    <li className="muted-text">
                      ... dan {preview.items.length - 10} game lainnya
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}

          <div className="modal-footer">
            <button className="btn btn-secondary" onClick={onClose}>
              Batal
            </button>
            <button
              className="btn btn-epic"
              onClick={handleImport}
              disabled={preview.items.length === 0}
            >
              Import {preview.items.length > 0 ? `${preview.items.length} Game` : 'Epic'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
