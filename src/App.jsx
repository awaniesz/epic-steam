import { useEffect, useMemo, useState } from 'react';
import AddEditGameModal from './components/AddEditGameModal.jsx';
import DataModal from './components/DataModal.jsx';
import DuplicatesModal from './components/DuplicatesModal.jsx';
import EpicImportModal from './components/EpicImportModal.jsx';
import FilterBar from './components/FilterBar.jsx';
import GameCardGrid from './components/GameCardGrid.jsx';
import GameTable from './components/GameTable.jsx';
import HeaderBar from './components/HeaderBar.jsx';
import StatsCards from './components/StatsCards.jsx';
import SteamSyncModal from './components/SteamSyncModal.jsx';
import { SAMPLE_LIBRARY } from './data/sampleLibrary.js';
import { fetchCloudEpicLibrary } from './utils/epicParser.js';
import {
  findPotentialDuplicates,
  mergeIntoLibrary,
  mergeTwoRecords,
  normalizeGenres,
  splitCrossStoreRecord,
} from './utils/dedup.js';
import { exportLibraryToCsv, exportLibraryToJson } from './utils/exportImport.js';
import { sortGames } from './utils/format.js';
import {
  clearStoredLibrary,
  loadSettings,
  loadStoredGames,
  saveSettings,
  saveStoredGames,
} from './utils/storage.js';

export default function App() {
  const [games, setGames] = useState(() => {
    const stored = loadStoredGames();
    return stored && stored.length >= 0 ? stored : SAMPLE_LIBRARY;
  });

  const [settings, setSettings] = useState(() => loadSettings());

  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [sortKey, setSortKey] = useState('title');
  const [sortDir, setSortDir] = useState('asc');
  const [viewMode, setViewMode] = useState('table');

  const [activeModal, setActiveModal] = useState(null); // 'steam'|'epic'|'add'|'edit'|'dup'|'data'
  const [editingGame, setEditingGame] = useState(null);
  const [toast, setToast] = useState(null);
  const [isEnriching, setIsEnriching] = useState(false);
  const [missedEnrichIds, setMissedEnrichIds] = useState(() => new Set());

  const matches = searchData.matches || {};
const matchesLower = new Map(
  Object.entries(matches).map(([k, v]) => [k.trim().toLowerCase(), v])
);

for (const game of epicBatch) {
  const rawKey = game.title.trim();
  const match = matches[rawKey] ?? matchesLower.get(rawKey.toLowerCase());
  if (match?.appid || match?.headerImage) {
    epicFoundById.set(game.id, match);
  } else {
    newlyMissed.push(game.id);
  }
}

  useEffect(() => {
    saveStoredGames(games);
  }, [games]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = (text, kind = 'info') => setToast({ text, kind });

useEffect(() => {
    let active = true;

    async function syncEpicFromCloud() {
      try {
        const cloudGames = await fetchCloudEpicLibrary();
        if (!active || cloudGames.length === 0) return;

        // Konversi format Vercel Blob ke unified schema dedup.js
        const normalizedIncoming = cloudGames
          .filter((item) => item?.title && String(item.title).trim())
          .map((item) => {
            const title = String(item.title).trim();
            return {
              title,
              platforms: ['epic'],
              epic: {
                title,
                publisher: item.publisher || '',
                acquiredAt: item.acquiredAt || null,
                source: 'vercel-blob',
              },
            };
          });

        if (normalizedIncoming.length === 0) return;

        setGames((prev) => {
          const { games: merged, stats } = mergeIntoLibrary(prev, normalizedIncoming);

          // Jangan timpa state/localStorage atau munculkan toast kalau tidak ada perubahan
          if (stats.added === 0 && stats.mergedCrossStore === 0) {
            return prev;
          }

          setToast({
            text: `Epic Cloud: +${stats.added} baru, ${stats.mergedCrossStore} digabung lintas store.`,
            kind: 'success',
          });
          return merged;
        });
      } catch (err) {
        if (active) {
          console.error('Epic cloud sync error:', err);
        }
      }
    }

    syncEpicFromCloud();

    return () => {
      active = false;
    };
  }, []);

  const allGenres = useMemo(() => {
    const set = new Set();
    games.forEach((g) => (g.genres || []).forEach((genre) => set.add(genre)));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [games]);

  const duplicateCandidates = useMemo(
    () => findPotentialDuplicates(games, 0.78),
    [games]
  );

  const enrichableGames = useMemo(() => {
    // Prioritaskan game Epic-only yang belum punya cover
    const epicMissingCover = games.filter(
      (g) =>
        !g.steam?.appid &&
        g.platforms.includes('epic') &&
        !g.headerImage &&
        !missedEnrichIds.has(g.id)
    );
    // Lanjutkan game Steam yang belum punya genre/tahun/cover
    const steamMissingMeta = games.filter(
      (g) =>
        g.steam?.appid &&
        (!g.genres || g.genres.length === 0 || !g.headerImage) &&
        !missedEnrichIds.has(g.id)
    );
    return [...epicMissingCover, ...steamMissingMeta];
  }, [games, missedEnrichIds]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();

    const filtered = games.filter((g) => {
      if (platformFilter === 'both') {
        if (!(g.platforms.includes('steam') && g.platforms.includes('epic'))) return false;
      } else if (platformFilter === 'steam') {
        if (!g.platforms.includes('steam')) return false;
      } else if (platformFilter === 'steam-only') {
        if (!(g.platforms.includes('steam') && !g.platforms.includes('epic'))) return false;
      } else if (platformFilter === 'epic') {
        if (!g.platforms.includes('epic')) return false;
      } else if (platformFilter === 'epic-only') {
        if (!(g.platforms.includes('epic') && !g.platforms.includes('steam'))) return false;
      }

      if (statusFilter !== 'all' && g.status !== statusFilter) return false;

      if (genreFilter === '__none__') {
        if (g.genres && g.genres.length > 0) return false;
      } else if (genreFilter !== 'all') {
        if (!(g.genres || []).includes(genreFilter)) return false;
      }

      if (q) {
        const haystack = [
          g.title,
          g.normalizedKey,
          g.notes,
          ...(g.genres || []),
          g.steam?.appid ? String(g.steam.appid) : '',
          g.epic?.appName || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return sortGames(filtered, sortKey, sortDir);
  }, [games, search, platformFilter, statusFilter, genreFilter, sortKey, sortDir]);

  const handleSort = (colKey) => {
    if (sortKey === colKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(colKey);
      setSortDir(colKey === 'playtime' || colKey === 'rating' || colKey === 'year' || colKey === 'lastPlayed' ? 'desc' : 'asc');
    }
  };

  const handleImportBatch = (incomingList, sourceLabel) => {
    setGames((prev) => {
      const { games: merged, stats } = mergeIntoLibrary(prev, incomingList);
      showToast(
        `${sourceLabel}: +${stats.added} baru, ${stats.mergedCrossStore} digabung lintas store, ${stats.updated} diperbarui.`,
        'success'
      );
      return merged;
    });
  };

  const handleStatusChange = (id, status) => {
    setGames((prev) =>
      prev.map((g) =>
        g.id === id ? { ...g, status, updatedAt: new Date().toISOString() } : g
      )
    );
  };

  const handleSaveGame = (record, isEdit) => {
    if (isEdit) {
      setGames((prev) => prev.map((g) => (g.id === record.id ? record : g)));
      showToast(`"${record.title}" berhasil diperbarui.`, 'success');
    } else {
      handleImportBatch([record], 'Tambah Manual');
    }
  };

  const handleDeleteGame = (game) => {
    if (!window.confirm(`Hapus "${game.title}" dari library?`)) return;
    setGames((prev) => prev.filter((g) => g.id !== game.id));
    showToast(`"${game.title}" dihapus.`);
  };

  const handleSplitGame = (game) => {
    if (!window.confirm(`Pisahkan "${game.title}" menjadi entri Steam dan Epic terpisah?`)) {
      return;
    }
    const [steamRec, epicRec] = splitCrossStoreRecord(game);
    setGames((prev) => {
      const without = prev.filter((g) => g.id !== game.id);
      return [...without, steamRec, epicRec];
    });
    showToast(`"${game.title}" dipisahkan menjadi dua entri.`);
  };

  const handleMergePair = (idA, idB) => {
    setGames((prev) => {
      const a = prev.find((g) => g.id === idA);
      const b = prev.find((g) => g.id === idB);
      if (!a || !b) return prev;
      const merged = mergeTwoRecords(a, b);
      showToast(`"${a.title}" & "${b.title}" digabung menjadi "${merged.title}".`, 'success');
      return prev.filter((g) => g.id !== idB).map((g) => (g.id === idA ? merged : g));
    });
  };

  const handleRestoreJson = (restoredGames, mode) => {
    if (mode === 'replace') {
      setGames(restoredGames);
      showToast(`Library diganti dengan ${restoredGames.length} game dari backup.`, 'success');
    } else {
      handleImportBatch(restoredGames, 'Restore JSON');
    }
  };

  const handleLoadSample = () => {
    if (games.length > 0 && !window.confirm('Gabungkan data contoh ke library saat ini?')) return;
    handleImportBatch(SAMPLE_LIBRARY, 'Data Contoh');
    setActiveModal(null);
  };

  const handleClearAll = () => {
    if (!window.confirm('Kosongkan seluruh library di browser ini? Pastikan sudah backup JSON terlebih dahulu.')) {
      return;
    }
    clearStoredLibrary();
    setGames([]);
    showToast('Seluruh data library dikosongkan.');
    setActiveModal(null);
    setMissedEnrichIds(new Set());
  };

  const handleEnrichGenres = async () => {
    const batch = enrichableGames.slice(0, 12);
    if (batch.length === 0) return;

    const epicBatch = batch.filter((g) => !g.steam?.appid);
    const steamBatch = batch.filter((g) => g.steam?.appid);

    setIsEnriching(true);
    try {
      const epicFoundById = new Map();
      const newlyMissed = [];

      // 1) Cari appid & fallback headerImage untuk game Epic-only
      if (epicBatch.length > 0) {
        const searchRes = await fetch('/api/steam-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ titles: epicBatch.map((g) => g.title) }),
        });
        const searchData = await searchRes.json().catch(() => ({}));
        if (!searchRes.ok) {
          throw new Error(searchData.error || 'Gagal mencari game Epic di Steam Store.');
        }

        const matches = searchData.matches || {};
        for (const game of epicBatch) {
          const match = matches[game.title.trim()];
          if (match?.appid) {
            epicFoundById.set(game.id, match);
          } else {
            newlyMissed.push(game.id);
          }
        }
      }

      // 2) Ambil genre, tahun rilis, & header_image resmi lewat /api/steam-details
      const detailAppids = [
        ...new Set([
          ...steamBatch.map((g) => g.steam.appid),
          ...[...epicFoundById.values()].map((m) => m.appid),
        ]),
      ].slice(0, 12);

      let details = {};
      let detailsFailed = false;

      if (detailAppids.length > 0) {
        try {
          const detailRes = await fetch('/api/steam-details', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ appids: detailAppids }),
          });
          const detailData = await detailRes.json().catch(() => ({}));
          if (detailRes.ok) {
            details = detailData.details || {};
          } else {
            detailsFailed = true;
          }
        } catch {
          detailsFailed = true;
        }
      }

      // 3) Terapkan patch tanpa mengubah platforms atau g.steam milik game Epic
      const updatesById = new Map();
      const nowIso = new Date().toISOString();

      for (const game of epicBatch) {
        const found = epicFoundById.get(game.id);
        if (!found) continue;
        const info = details[String(found.appid)];
        updatesById.set(game.id, {
          headerImage: game.headerImage || info?.headerImage || found.headerImage || '',
          genres: info?.genres?.length
            ? normalizeGenres([...(game.genres || []), ...info.genres])
            : game.genres || [],
          releaseYear: game.releaseYear || info?.releaseYear || null,
          updatedAt: nowIso,
        });
      }

      for (const game of steamBatch) {
        const info = details[String(game.steam.appid)];
        if (!info) {
          if (!detailsFailed) newlyMissed.push(game.id);
          continue;
        }
        updatesById.set(game.id, {
          headerImage: game.headerImage || info.headerImage || '',
          genres: normalizeGenres([...(game.genres || []), ...(info.genres || [])]),
          releaseYear: game.releaseYear || info.releaseYear || null,
          updatedAt: nowIso,
        });
      }

      if (updatesById.size > 0) {
        setGames((prev) =>
          prev.map((g) => {
            const patch = updatesById.get(g.id);
            return patch ? { ...g, ...patch } : g;
          })
        );
      }

      if (newlyMissed.length > 0) {
        setMissedEnrichIds((prev) => {
          const next = new Set(prev);
          newlyMissed.forEach((id) => next.add(id));
          return next;
        });
      }

      if (epicBatch.length === 0 && detailsFailed) {
        showToast('Gagal mengambil metadata dari Steam Store.', 'error');
      } else {
        const missText =
          newlyMissed.length > 0 ? ` (${newlyMissed.length} belum cocok di Steam)` : '';
        const detailWarn = detailsFailed ? ' — detail genre sementara gagal.' : '.';
        showToast(
          `Cover & metadata diperbarui untuk ${updatesById.size} game${missText}${detailWarn}`,
          updatesById.size > 0 ? 'success' : 'info'
        );
      }
    } catch (err) {
      showToast(err.message || 'Gagal mengambil cover & metadata.', 'error');
    } finally {
      setIsEnriching(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setPlatformFilter('all');
    setStatusFilter('all');
    setGenreFilter('all');
  };

  return (
    <div className="app-shell">
      <HeaderBar
        totalCount={games.length}
        duplicateCount={duplicateCandidates.length}
        onOpenSteam={() => setActiveModal('steam')}
        onOpenEpic={() => setActiveModal('epic')}
        onOpenAdd={() => {
          setEditingGame(null);
          setActiveModal('add');
        }}
        onOpenDuplicates={() => setActiveModal('dup')}
        onOpenData={() => setActiveModal('data')}
        onExportCsv={() => {
          exportLibraryToCsv(filteredAndSorted);
          showToast(`Ekspor CSV selesai (${filteredAndSorted.length} baris).`, 'success');
        }}
      />

      <main className="main-content">
        <StatsCards games={games} />

        <FilterBar
          search={search}
          onSearchChange={setSearch}
          platformFilter={platformFilter}
          onPlatformChange={setPlatformFilter}
          statusFilter={statusFilter}
          onStatusChange={setStatusFilter}
          genreFilter={genreFilter}
          onGenreChange={setGenreFilter}
          genres={allGenres}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          onEnrichGenres={handleEnrichGenres}
          isEnriching={isEnriching}
          filteredCount={filteredAndSorted.length}
          totalCount={games.length}
          onResetFilters={resetFilters}
          missingGenreSteamCount={enrichableGames.length}
        />

        {viewMode === 'table' ? (
          <GameTable
            games={filteredAndSorted}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={handleSort}
            onStatusChange={handleStatusChange}
            onEdit={(game) => {
              setEditingGame(game);
              setActiveModal('edit');
            }}
            onDelete={handleDeleteGame}
            onSplit={handleSplitGame}
          />
        ) : (
          <GameCardGrid
            games={filteredAndSorted}
            onStatusChange={handleStatusChange}
            onEdit={(game) => {
              setEditingGame(game);
              setActiveModal('edit');
            }}
            onDelete={handleDeleteGame}
          />
        )}
      </main>

      <footer className="app-footer">
        <span>Data disimpan lokal di browser (localStorage).</span>
        <span>Gunakan tombol Data untuk backup JSON atau ekspor CSV kapan saja.</span>
      </footer>

      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status">
          {toast.text}
        </div>
      )}

      {activeModal === 'steam' && (
        <SteamSyncModal
          savedSteamId={settings.lastSteamId || ''}
          onSaveSteamId={(id) => setSettings((prev) => ({ ...prev, lastSteamId: id }))}
          onImportGames={handleImportBatch}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'epic' && (
        <EpicImportModal
          onImportGames={handleImportBatch}
          onClose={() => setActiveModal(null)}
        />
      )}

      {(activeModal === 'add' || activeModal === 'edit') && (
        <AddEditGameModal
          initialGame={activeModal === 'edit' ? editingGame : null}
          onSave={handleSaveGame}
          onClose={() => {
            setEditingGame(null);
            setActiveModal(null);
          }}
        />
      )}

      {activeModal === 'dup' && (
        <DuplicatesModal
          candidates={duplicateCandidates}
          onMergePair={handleMergePair}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'data' && (
        <DataModal
          gamesCount={games.length}
          onClose={() => setActiveModal(null)}
          onExportJson={() => {
            exportLibraryToJson(games);
            showToast('Backup JSON berhasil diunduh.', 'success');
          }}
          onExportCsv={() => {
            exportLibraryToCsv(games);
            showToast('Seluruh library diekspor ke CSV.', 'success');
          }}
          onRestoreJson={handleRestoreJson}
          onLoadSample={handleLoadSample}
          onClearAll={handleClearAll}
        />
      )}
    </div>
  );
}
