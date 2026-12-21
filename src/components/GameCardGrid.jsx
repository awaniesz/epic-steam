import { useEffect, useState } from 'react';
import { STATUS_OPTIONS } from '../utils/dedup.js';
import { formatPlaytimeHours } from '../utils/format.js';
import { IconEdit, IconEpic, IconSteam, IconTrash } from './Icons.jsx';

function CardCoverImage({ src, title }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="card-cover-fallback">
        <span>{title.slice(0, 2).toUpperCase()}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

export default function GameCardGrid({
  games,
  onStatusChange,
  onEdit,
  onDelete,
}) {
  if (games.length === 0) {
    return (
      <div className="empty-state">
        <p>Tidak ada game yang cocok dengan filter saat ini.</p>
      </div>
    );
  }

  return (
    <div className="card-grid">
      {games.map((game) => (
        <article key={game.id} className="game-card">
          <div className="card-cover">
            <CardCoverImage src={game.headerImage} title={game.title} />
            <div className="card-platform-overlay">
              {game.platforms.includes('steam') && (
                <span className="badge badge-steam">
                  <IconSteam size={11} /> Steam
                </span>
              )}
              {game.platforms.includes('epic') && (
                <span className="badge badge-epic">
                  <IconEpic size={11} /> Epic
                </span>
              )}
            </div>
          </div>

          <div className="card-body">
            <h3 className="card-title">{game.title}</h3>

            <div className="card-meta">
              <span className="tabular">{formatPlaytimeHours(game.playtimeMinutes)}</span>
              <span>&bull;</span>
              <span className="tabular">{game.releaseYear || 'Tahun —'}</span>
              {game.rating != null && (
                <>
                  <span>&bull;</span>
                  <span className="tabular">★ {game.rating}</span>
                </>
              )}
            </div>

            <div className="genre-list compact">
              {(game.genres || []).slice(0, 3).map((g) => (
                <span key={g} className="genre-pill">
                  {g}
                </span>
              ))}
            </div>

            <div className="card-footer">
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

              <div className="row-actions">
                <button className="icon-btn" onClick={() => onEdit(game)} title="Edit">
                  <IconEdit />
                </button>
                <button
                  className="icon-btn danger"
                  onClick={() => onDelete(game)}
                  title="Hapus"
                >
                  <IconTrash />
                </button>
              </div>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}