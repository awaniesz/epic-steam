import { useState } from 'react';
import { parseBackupJson } from '../utils/exportImport.js';
import { IconClose, IconDownload, IconTrash } from './Icons.jsx';

function cloudStatusText(status, hasAccessKey, enabled) {
  if (!hasAccessKey) return 'Belum aktif: isi dan simpan Kunci Akses di bagian di atas.';
  if (!enabled) return 'Dimatikan di browser ini. Library hanya tersimpan di sini.';
  switch (status.state) {
    case 'synced': {
      const t = status.syncedAt ? formatSyncTime(status.syncedAt) : '';
      return `Tersinkron${t ? ` (${t})` : ''}.${status.message ? ` ${status.message}` : ''}`;
    }
    case 'idle':
    case 'syncing':
      return status.message || 'Menyinkronkan...';
    case 'blocked':
      return 'Menunggu keputusan Anda (lihat peringatan di bawah).';
    case 'offline':
      return 'Tidak bisa terhubung ke cloud. Perubahan tetap aman di browser ini dan dikirim otomatis saat tersambung.';
    default:
      return status.message || 'Cloud bermasalah.';
  }
}

function formatSyncTime(value) {
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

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
  hasAccessKey = false,
  cloudEnabled = false,
  cloudStatus = { state: 'off', message: '', syncedAt: null, guard: null },
  onToggleCloud,
  onCloudSyncNow,
  onCloudResolve,
  autoSteamSync = true,
  onToggleAutoSteamSync,
  hasSteamId = false,
  lastSteamSyncAt = '',
  isSteamSyncing = false,
  steamSyncError = '',
  onSyncSteamNow,
  dismissedSteamCount = 0,
  onRestoreDismissedSteam,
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

          <div className="data-section">
            <h3>Penyimpanan Cloud (semua browser)</h3>
            <p className="helper-text">
              Seluruh library (game, status, rating, catatan) disimpan juga di cloud, sehingga browser
              atau perangkat lain yang diisi Kunci Akses yang sama langsung menampilkan library
              terbaru. Perubahan disimpan otomatis. Butuh <code>ACCESS_KEY</code> di Vercel.
            </p>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={cloudEnabled}
                disabled={!hasAccessKey}
                onChange={(e) => onToggleCloud?.(e.target.checked)}
              />
              <span>Simpan library ke cloud</span>
            </label>
            <p className="helper-text" data-testid="cloud-status">
              {cloudStatusText(cloudStatus, hasAccessKey, cloudEnabled)}
            </p>
            {cloudStatus.state === 'blocked' && cloudStatus.guard && (
              <div className="alert alert-error">
                {cloudStatus.guard.kind === 'local'
                  ? `Sinkron ditahan: ${cloudStatus.guard.count} game akan dihapus dari cloud karena tidak ada di browser ini. Ini bisa terjadi bila data browser ini hilang atau direset.`
                  : `Sinkron ditahan: ${cloudStatus.guard.count} game sudah dihapus di cloud (dari perangkat lain) dan akan ikut dihapus di browser ini.`}
                <div className="button-group">
                  <button className="btn btn-secondary" onClick={() => onCloudResolve?.('keep')}>
                    Batalkan, pertahankan semua game
                  </button>
                  <button className="btn btn-danger" onClick={() => onCloudResolve?.('apply')}>
                    {cloudStatus.guard.kind === 'local'
                      ? 'Ya, hapus juga dari cloud'
                      : 'Ikuti cloud, hapus di sini'}
                  </button>
                </div>
              </div>
            )}
            <div className="button-group">
              <button
                className="btn btn-secondary"
                onClick={onCloudSyncNow}
                disabled={!cloudEnabled || cloudStatus.state === 'syncing'}
              >
                {cloudStatus.state === 'syncing' ? 'Menyinkronkan...' : 'Sinkronkan sekarang'}
              </button>
            </div>
          </div>

          <div className="data-section">
            <h3>Sinkronisasi Steam Otomatis</h3>
            <p className="helper-text">
              Game baru yang Anda beli di Steam ditarik otomatis saat aplikasi dibuka, saat tab
              kembali aktif, dan berkala selama tab terbuka (paling sering sekali per 30 menit).
              Hanya menambah dan memperbarui waktu bermain, tidak pernah menghapus game, dan game
              yang sudah Anda hapus tidak dimunculkan lagi.
            </p>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={autoSteamSync}
                onChange={(e) => onToggleAutoSteamSync?.(e.target.checked)}
              />
              <span>Aktifkan sync Steam otomatis</span>
            </label>
            {!hasSteamId ? (
              <p className="helper-text">
                Belum aktif bekerja: lakukan satu kali <strong>Sync Steam</strong> manual dari
                halaman utama agar SteamID tersimpan. Setelah itu sync otomatis memakai{' '}
                <code>STEAM_API_KEY</code> milik server (tanpa mengetik key lagi).
              </p>
            ) : (
              <p className="helper-text">
                {lastSteamSyncAt && formatSyncTime(lastSteamSyncAt)
                  ? `Sync terakhir berhasil: ${formatSyncTime(lastSteamSyncAt)}.`
                  : 'Belum ada sync yang berhasil.'}
              </p>
            )}
            {steamSyncError && (
              <div className="alert alert-error">Sync terakhir gagal: {steamSyncError}</div>
            )}
            <div className="button-group">
              <button
                className="btn btn-steam"
                onClick={onSyncSteamNow}
                disabled={!hasSteamId || isSteamSyncing}
              >
                {isSteamSyncing ? 'Menyinkronkan...' : 'Sync Steam sekarang'}
              </button>
              {dismissedSteamCount > 0 && (
                <button
                  className="btn btn-secondary"
                  onClick={onRestoreDismissedSteam}
                  disabled={isSteamSyncing}
                >
                  Pulihkan {dismissedSteamCount} game Steam yang disembunyikan
                </button>
              )}
            </div>
            {dismissedSteamCount > 0 && (
              <p className="helper-text">
                Game Steam yang Anda hapus tidak ditarik lagi oleh sync otomatis. Tombol di atas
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
