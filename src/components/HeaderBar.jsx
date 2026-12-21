import {
  IconDatabase,
  IconDownload,
  IconEpic,
  IconMerge,
  IconPlus,
  IconSteam,
} from './Icons.jsx';

export default function HeaderBar({
  totalCount,
  duplicateCount,
  onOpenSteam,
  onOpenEpic,
  onOpenAdd,
  onOpenDuplicates,
  onOpenData,
  onExportCsv,
}) {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-icon" aria-hidden="true">
          <img src="/favicon.svg" alt="" width="34" height="34" />
        </div>
        <div>
          <h1>Game Library Hub</h1>
          <p className="subtitle">
            Inventaris gabungan Steam &amp; Epic Games Store &bull; {totalCount} judul unik
          </p>
        </div>
      </div>

      <div className="topbar-actions">
        <button className="btn btn-steam" onClick={onOpenSteam}>
          <IconSteam />
          <span>Sync Steam</span>
        </button>

        <button className="btn btn-epic" onClick={onOpenEpic}>
          <IconEpic />
          <span>Import Epic</span>
        </button>

        <button className="btn btn-secondary" onClick={onOpenAdd}>
          <IconPlus />
          <span>Tambah</span>
        </button>

        <button
          className={`btn ${duplicateCount > 0 ? 'btn-warning' : 'btn-secondary'}`}
          onClick={onOpenDuplicates}
          title="Periksa kandidat duplikat lintas store atau beda edisi"
        >
          <IconMerge />
          <span>Duplikat</span>
          {duplicateCount > 0 && <span className="btn-badge">{duplicateCount}</span>}
        </button>

        <button className="btn btn-secondary" onClick={onExportCsv} title="Ekspor tabel aktif ke CSV">
          <IconDownload />
          <span>CSV</span>
        </button>

        <button className="btn btn-secondary" onClick={onOpenData} title="Backup & Restore JSON">
          <IconDatabase />
          <span>Data</span>
        </button>
      </div>
    </header>
  );
}
