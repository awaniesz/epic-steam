import { STATUS_OPTIONS } from '../utils/dedup.js';
import { IconGrid, IconRefresh, IconSearch, IconTable } from './Icons.jsx';

export default function FilterBar({
  search,
  onSearchChange,
  platformFilter,
  onPlatformChange,
  statusFilter,
  onStatusChange,
  genreFilter,
  onGenreChange,
  genres,
  viewMode,
  onViewModeChange,
  onEnrichGenres,
  isEnriching,
  enrichProgress,
  missingGenreSteamCount,
  filteredCount,
  totalCount,
  onResetFilters,
  onOpenEpicCleanup,
}) {
  const hasActiveFilter =
    Boolean(search) ||
    platformFilter !== 'all' ||
    statusFilter !== 'all' ||
    genreFilter !== 'all';

  return (
    <section className="filter-panel" aria-label="Pencarian dan filter">
      <div className="filter-row">
        <div className="search-wrap">
          <IconSearch />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari judul, genre, AppID, atau catatan..."
            aria-label="Cari game"
          />
        </div>

        <select
          value={platformFilter}
          onChange={(e) => onPlatformChange(e.target.value)}
          aria-label="Filter platform"
        >
          <option value="all">Semua Platform</option>
          <option value="both">Steam + Epic (Overlap)</option>
          <option value="steam-only">Steam Saja</option>
          <option value="epic-only">Epic Saja</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => onStatusChange(e.target.value)}
          aria-label="Filter status main"
        >
          <option value="all">Semua Status</option>
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          value={genreFilter}
          onChange={(e) => onGenreChange(e.target.value)}
          aria-label="Filter genre"
        >
          <option value="all">Semua Genre</option>
          <option value="__none__">Tanpa Genre</option>
          {genres.map((genre) => (
            <option key={genre} value={genre}>
              {genre}
            </option>
          ))}
        </select>

        {(missingGenreSteamCount > 0 || isEnriching) && (
          <button
            className="btn btn-secondary btn-sm"
            onClick={onEnrichGenres}
            title={
              isEnriching
                ? 'Klik untuk menghentikan proses'
                : 'Cari cover, genre, & tahun rilis otomatis dari Steam Store untuk semua game Epic/Steam yang belum lengkap'
            }
          >
            <IconRefresh />
            <span>
              {isEnriching
                ? `Berhenti (${enrichProgress} diproses)`
                : `Lengkapi Cover & Genre (${missingGenreSteamCount})`}
            </span>
          </button>
        )}

        <div className="view-toggle" role="group" aria-label="Mode tampilan">
          <button
            className={viewMode === 'table' ? 'active' : ''}
            onClick={() => onViewModeChange('table')}
            title="Tampilan Tabel"
          >
            <IconTable />
          </button>
          <button
            className={viewMode === 'grid' ? 'active' : ''}
            onClick={() => onViewModeChange('grid')}
            title="Tampilan Kartu"
          >
            <IconGrid />
          </button>
        </div>
      </div>

      <div className="filter-meta">
        <span>
          Menampilkan <strong>{filteredCount}</strong> dari <strong>{totalCount}</strong> game
        </span>
        {hasActiveFilter && (
          <button className="link-btn" onClick={onResetFilters}>
            Reset filter
          </button>
        )}
      </div>

      {platformFilter === 'both' && filteredCount > 0 && onOpenEpicCleanup && (
        <div className="filter-note">
          <span>Ada game yang sebenarnya hanya ada di Steam?</span>
          <button
            className="btn btn-secondary btn-sm"
            onClick={onOpenEpicCleanup}
            data-testid="open-epic-cleanup"
          >
            Lepas label Epic...
          </button>
        </div>
      )}
    </section>
  );
}
