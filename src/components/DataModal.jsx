import { useState } from 'react';
import { parseBackupJson } from '../utils/exportImport.js';
import { IconClose, IconDownload, IconTrash } from './Icons.jsx';

export default function DataModal({
  gamesCount,
  onClose,
  onExportJson,
  onExportCsv,
  onRestoreJson,
  onLoadSample,
  onClearAll,
  accessKey,
  onSaveAccessKey,
  dismissedEpicCount,
  onRestoreDismissedEpic,
}) {
  const [restoreMode, setRestoreMode] = useState('merge');
  const [keyInput, setKeyInput] = useState(accessKey || '');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const handleRestoreFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setMessage('');

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseBackupJson(String(reader.result || ''));
        onRestoreJson(parsed.games, restoreMode);
        setMessage(
          `Berhasil memulihkan ${parsed.games.length} game (mode: ${
            restoreMode === 'merge' ? 'Gabung & Deduplikasi' : 'Ganti Semua'
          }).`
        );
      } catch (err) {
        setError(err.message);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="data-modal-title">
      <div className="modal">
        <div className="modal-header">
          <h2 id="data-modal-title">Data, Ekspor &amp; Backup</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <IconClose />
          </button>
        </div>

        <div className="modal-body">
          <div className="data-section">
            <h3>Ekspor &amp; Backup</h3>
            <p className="helper-text">
              Seluruh data disimpan secara lokal di browser (<code>localStorage</code>). Unduh backup
              JSON secara berkala untuk memindahkan koleksi ke perangkat lain.
            </p>
            <div className="button-group">
              <button className="btn btn-primary" onClick={onExportJson}>
                <IconDownload />
                <span>Backup JSON ({gamesCount})</span>
              </button>
              <button className="btn btn-secondary" onClick={onExportCsv}>
                <IconDownload />
                <span>Ekspor CSV</span>
              </button>
            </div>
          </div>

          <div className="data-section">
            <h3>Restore Backup JSON</h3>
            <div className="inline-checks">
              <label className="checkbox-row">
                <input
                  type="radio"
                  name="restoreMode"
                  checked={restoreMode === 'merge'}
                  onChange={() => setRestoreMode('merge')}
                />
                <span>Gabung &amp; deduplikasi dengan data saat ini</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="radio"
                  name="restoreMode"
                  checked={restoreMode === 'replace'}
                  onChange={() => setRestoreMode('replace')}
                />
                <span>Ganti seluruh data library</span>
              </label>
            </div>
            <label className="btn btn-secondary file-btn">
              <span>Pilih File Backup (.json)</span>
              <input type="file" accept=".json" onChange={handleRestoreFile} hidden />
            </label>
          </div>

          {error && <div className="alert alert-error">{error}</div>}
          {message && <div className="alert alert-success">{message}</div>}

          <div className="data-section">
            <h3>Kunci Akses &amp; Epic Cloud</h3>
            <p className="helper-text">
              Isi bila situs ini diamankan dengan variabel <code>ACCESS_KEY</code> di Vercel. Kunci
              disimpan di browser ini dan dikirim ke server saat memuat library Epic cloud serta saat
              Sync Steam memakai API Key milik server.
            </p>
            <label className="field">
              <span>Kunci Akses</span>
              <input
                type="password"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Kosongkan bila situs tidak memakai ACCESS_KEY"
                autoComplete="off"
              />
            </label>
            <div className="button-group">
              <button className="btn btn-secondary" onClick={() => onSaveAccessKey(keyInput)}>
                Simpan Kunci
              </button>
              {dismissedEpicCount > 0 && (
                <button className="btn btn-secondary" onClick={onRestoreDismissedEpic}>
                  Pulihkan {dismissedEpicCount} game Epic cloud yang disembunyikan
                </button>
              )}
            </div>
            {dismissedEpicCount > 0 && (
              <p className="helper-text">
                Game Epic cloud yang Anda hapus tidak dimuat ulang otomatis. Tombol di atas
                memunculkannya kembali.
              </p>
            )}
          </div>

          <div className="data-section danger-zone">
            <h3>Pengelolaan Data Awal</h3>
            <div className="button-group">
              <button className="btn btn-secondary" onClick={onLoadSample}>
                Muat Data Contoh
              </button>
              <button className="btn btn-danger" onClick={onClearAll}>
                <IconTrash />
                <span>Kosongkan Library</span>
              </button>
            </div>
          </div>

          <div className="modal-footer">
            <button className="btn btn-secondary" onClick={onClose}>
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
