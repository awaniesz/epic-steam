import { STATUS_OPTIONS } from '../utils/dedup.js';
import { formatLastPlayed, formatPlaytimeHours } from '../utils/format.js';
import { IconEdit, IconEpic, IconSteam, IconTrash } from './Icons.jsx';
import { useEffect, useState } from 'react';

const COLUMNS = [
  { key: 'title', label: 'Judul Game' },
  { key: 'platform', label: 'Platform' },
  { key: 'status', label: 'Status Main' },
  { key: 'genre', label: 'Genre' },
  { key: 'playtime', label: 'Playtime', align: 'right' },
  { key: 'year', label: 'Tahun', align: 'center' },
  { key: 'rating', label: 'Rating', align: 'center' },
  { key: 'lastPlayed', label: 'Terakhir Main' },
];

// Letakkan di atas export default function GameTable
function GameThumb({ src, title }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="thumb thumb-placeholder" aria-hidden="true">
        {title.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt=""
      className="thumb"
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
} 

export default function GameTable({
  games,
  sortKey,
  sortDir,
  onSort,
  onStatusChange,
  onEdit,
  onDelete,
  onSplit,
}) {
  if (games.length === 0) {
    return (
      <div className="empty-state">
        <p>Tidak ada game yang cocok dengan filter saat ini.</p>
      </div>
    );
  }

  return (
    <div className="table-wrapper">
      <table className="game-table">
        <thead>
          <tr>
            {COLUMNS.map((col) => {
              const isActive = sortKey === col.key;
              return (
                <th
                  key={col.key}
                  className={`sortable ${col.align ? `align-${col.align}` : ''}`}
                  onClick={() => onSort(col.key)}
                  aria-sort={isActive ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                >
                  <span className="th-inner">
                    <span>{col.label}</span>
                    <span className={`sort-arrow ${isActive ? 'visible' : ''}`}>
                      {isActive && sortDir === 'desc' ? '▼' : '▲'}
                    </span>
                  </span>
                </th>
              );
            })}
            <th className="align-right">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {games.map((game) => {
            const isOverlap =
              game.platforms.includes('steam') && game.platforms.includes('epic');

            return (
              <tr key={game.id}>
                <td className="cell-title">
                  <div className="title-block">
                  <GameThumb src={game.headerImage} title={game.title} />
                    <div className="title-text">
                      <span className="game-name">{game.title}</span>
                      {game.notes && <span className="game-note">{game.notes}</span>}
                    </div>
                  </div>
                </td>

                <td>
                  <div className="platform-badges">
                    {game.platforms.includes('steam') && (
                      <span className="badge badge-steam" title="Dimiliki di Steam">
                        <IconSteam size={12} />
                        <span>Steam</span>
                      </span>
                    )}
                    {game.platforms.includes('epic') && (
                      <span className="badge badge-epic" title="Dimiliki di Epic Games Store">
                        <IconEpic size={12} />
                        <span>Epic</span>
                      </span>
                    )}
                  </div>
                </td>

                <td>
                  <select
                    className={`status-select status-${game.status}`}
                    value={game.status}
                    onChange={(e) => onStatusChange(game.id, e.target.value)}
                    aria-label={`Status main ${game.title}`}
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </td>

                <td>
                  <div className="genre-list">
                    {(game.genres || []).slice(0, 3).map((genre) => (
                      <span key={genre} className="genre-pill">
                        {genre}
                      </span>
                    ))}
                    {(game.genres || []).length > 3 && (
                      <span className="genre-pill muted">+{game.genres.length - 3}</span>
                    )}
                    {(!game.genres || game.genres.length === 0) && (
                      <span className="muted-dash">—</span>
                    )}
                  </div>
                </td>

                <td className="align-right tabular">{formatPlaytimeHours(game.playtimeMinutes)}</td>
                <td className="align-center tabular">{game.releaseYear || '—'}</td>
                <td className="align-center tabular">
                  {game.rating != null ? `${game.rating}/10` : '—'}
                </td>
                <td className="tabular muted-text">{formatLastPlayed(game.lastPlayed)}</td>

                <td className="align-right">
                  <div className="row-actions">
                    {isOverlap && (
                      <button
                        className="icon-btn"
                        title="Pisahkan entri Steam dan Epic"
                        onClick={() => onSplit(game)}
                      >
                        ⇄
                      </button>
                    )}
                    <button
                      className="icon-btn"
                      title="Edit game"
                      onClick={() => onEdit(game)}
                    >
                      <IconEdit />
                    </button>
                    <button
                      className="icon-btn danger"
                      title="Hapus game"
                      onClick={() => onDelete(game)}
                    >
                      <IconTrash />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
