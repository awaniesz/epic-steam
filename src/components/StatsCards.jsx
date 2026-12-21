import { formatPlaytimeHours } from '../utils/format.js';

export default function StatsCards({ games }) {
  const total = games.length;
  const onSteam = games.filter((g) => g.platforms.includes('steam')).length;
  const onEpic = games.filter((g) => g.platforms.includes('epic')).length;
  const overlap = games.filter(
    (g) => g.platforms.includes('steam') && g.platforms.includes('epic')
  ).length;
  const totalMinutes = games.reduce((sum, g) => sum + Number(g.playtimeMinutes || 0), 0);

  const playing = games.filter((g) => g.status === 'playing').length;
  const completed = games.filter((g) => g.status === 'completed').length;
  const backlog = games.filter(
    (g) => g.status === 'backlog' || g.status === 'unplayed'
  ).length;

  return (
    <section className="stats-grid" aria-label="Ringkasan koleksi game">
      <div className="stat-card">
        <span className="stat-label">Total Game Unik</span>
        <strong className="stat-value">{total}</strong>
        <span className="stat-meta">Setelah deduplikasi lintas store</span>
      </div>

      <div className="stat-card accent-steam">
        <span className="stat-label">Steam</span>
        <strong className="stat-value">{onSteam}</strong>
        <span className="stat-meta">{onSteam - overlap} eksklusif Steam</span>
      </div>

      <div className="stat-card accent-epic">
        <span className="stat-label">Epic Games</span>
        <strong className="stat-value">{onEpic}</strong>
        <span className="stat-meta">{onEpic - overlap} eksklusif Epic</span>
      </div>

      <div className="stat-card accent-overlap">
        <span className="stat-label">Dimiliki di Keduanya</span>
        <strong className="stat-value">{overlap}</strong>
        <span className="stat-meta">Tergabung otomatis</span>
      </div>

      <div className="stat-card">
        <span className="stat-label">Total Playtime</span>
        <strong className="stat-value">{formatPlaytimeHours(totalMinutes)}</strong>
        <span className="stat-meta">Akumulasi jam tercatat</span>
      </div>

      <div className="stat-card">
        <span className="stat-label">Progres Main</span>
        <strong className="stat-value">{completed} tamat</strong>
        <span className="stat-meta">
          {playing} main &bull; {backlog} backlog/belum
        </span>
      </div>
    </section>
  );
}
