import { useEffect, useMemo, useRef, useState } from 'react';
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
import { addDismissedKeys, pickNewCloudItems } from './utils/cloudEpic.js';
import { fetchCloudEpicLibrary } from './utils/epicParser.js';
import {
  findPotentialDuplicates,
  mergeIntoLibrary,
  mergeTwoRecords,
  splitCrossStoreRecord,
} from './utils/dedup.js';
import { ENRICH_BATCH_SIZE, enrichBatch, isEnrichable, pickEnrichBatch } from './utils/enrich.js';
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
  const [enrichProgress, setEnrichProgress] = useState(0);
  const [cloudSyncTick, setCloudSyncTick] = useState(0);

  // Ref berisi nilai terbaru untuk proses async panjang (sync cloud, "lengkapi semua").
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const missedRef = useRef(missedEnrichIds);
  missedRef.current = missedEnrichIds;
  const stopEnrichRef = useRef(false);

  const accessKey = settings.accessKey || '';
  const dismissedEpicCount = (settings.dismissedEpic || []).length;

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
    // Hentikan proses "lengkapi semua" bila halaman ditutup/di-unmount.
    return () => {
      stopEnrichRef.current = true;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function syncEpicFromCloud() {
      try {
        const cloudGames = await fetchCloudEpicLibrary(accessKey);
        if (!active || cloudGames.length === 0) return;

        setGames((prev) => {
          // Hanya entri yang benar-benar baru: bukan yang sudah ada di library (termasuk hasil
          // "Pisahkan") dan bukan yang sengaja dihapus pengguna.
          const incoming = pickNewCloudItems(
            prev,
            cloudGames,
            settingsRef.current.dismissedEpic || []
          );
          if (incoming.length === 0) return prev;

          const { games: merged, stats } = mergeIntoLibrary(prev, incoming);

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
        if (!active) return;
        if (err?.status === 401) {
          setToast({
            text: 'Epic Cloud: Kunci Akses diperlukan atau salah. Isi di menu Data.',
            kind: 'error',
          });
        } else {
          console.error('Epic cloud sync error:', err);
        }
      }
    }

    syncEpicFromCloud();

    return () => {
      active = false;
    };
  }, [accessKey, cloudSyncTick]);

  const allGenres = useMemo(() => {
    const set = new Set();
    games.forEach((g) => (g.genres || []).forEach((genre) => set.add(genre)));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [games]);

  // Pencarian duplikat hanya perlu diulang bila judul/platform/jumlah game berubah,
  // bukan setiap kali status, rating, atau catatan diubah.
  const duplicateSignature = useMemo(
    () => games.map((g) => `${g.id}\u0001${g.title}\u0001${g.platforms.join('+')}`).join('\u0002'),
    [games]
  );
  const duplicateCandidates = useMemo(
    () => findPotentialDuplicates(games, 0.78),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [duplicateSignature]
  );

  const enrichableGames = useMemo(
    () => games.filter((g) => isEnrichable(g, missedEnrichIds)),
    [games, missedEnrichIds]
  );

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();

    const filtered = games.filter((g) => {
      if (platformFilter === 'both') {
        if (!(g.platforms.includes('steam') && g.platforms.includes('epic'))) return false;
      } else if (platformFilter === 'steam-only') {
        if (!(g.platforms.includes('steam') && !g.platforms.includes('epic'))) return false;
      } else if (platformFilter === 'epic-only') {
        if (!(g.platforms.includes('epic') && !g.platforms.includes('steam'))) return false;
      }
      // 'all' atau nilai lama ('steam', 'epic') otomatis jatuh ke sini (tampilkan semua)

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
    // Catat agar entri Epic cloud-nya tidak dimuat kembali pada kunjungan berikutnya.
    setSettings((prev) => ({
      ...prev,
      dismissedEpic: addDismissedKeys(prev.dismissedEpic, [game]),
    }));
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
    // Game Epic yang dikosongkan tidak boleh muncul lagi dari cloud; bisa dipulihkan lewat menu Data.
    setSettings((prev) => ({
      ...prev,
      dismissedEpic: addDismissedKeys(prev.dismissedEpic, games),
    }));
    setGames([]);
    showToast('Seluruh data library dikosongkan.');
    setActiveModal(null);
    setMissedEnrichIds(new Set());
  };

  /**
   * Melengkapi cover, genre, dan tahun rilis dari Steam Store, batch demi batch (12 game per
   * batch) sampai semua selesai. Klik lagi saat berjalan untuk berhenti.
   */
  const handleEnrichGenres = async () => {
    if (isEnriching) {
      stopEnrichRef.current = true;
      return;
    }

    stopEnrichRef.current = false;
    setIsEnriching(true);
    setEnrichProgress(0);

    const attempted = new Set(); // tiap game hanya dicoba sekali per proses
    const missed = new Set(missedRef.current);
    const missedBefore = missed.size;
    let updated = 0;
    let transient = 0;
    let errorMessage = '';

    try {
      while (!stopEnrichRef.current) {
        const batch = pickEnrichBatch(gamesRef.current, missed, attempted, ENRICH_BATCH_SIZE);
        if (batch.length === 0) break;
        batch.forEach((g) => attempted.add(g.id));

        const result = await enrichBatch(batch);

        if (result.patches.size > 0) {
          setGames((prev) =>
            prev.map((g) => {
              const patch = result.patches.get(g.id);
              return patch ? { ...g, ...patch } : g;
            })
          );
        }
        result.missedIds.forEach((id) => missed.add(id));
        setMissedEnrichIds(new Set(missed));

        updated += result.patches.size;
        transient += result.transient;
        setEnrichProgress(attempted.size);

        // Jeda singkat agar ramah terhadap rate-limit Steam Store
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    } catch (err) {
      errorMessage = err.message || 'Gagal mengambil cover & metadata.';
    } finally {
      setIsEnriching(false);
    }

    const newlyMissed = missed.size - missedBefore;
    const notes = [];
    if (newlyMissed > 0) notes.push(`${newlyMissed} belum cocok di Steam`);
    if (transient > 0) notes.push(`${transient} gagal dihubungi Steam, klik tombol lagi untuk mengulang`);
    if (stopEnrichRef.current) notes.push('dihentikan');
    if (errorMessage) notes.push(errorMessage);

    if (errorMessage && updated === 0) {
      showToast(errorMessage, 'error');
      return;
    }
    showToast(
      `Cover & metadata diperbarui untuk ${updated} game${notes.length ? ` (${notes.join('; ')})` : ''}.`,
      updated > 0 ? 'success' : errorMessage || transient > 0 ? 'error' : 'info'
    );
  };

  const handleSaveAccessKey = (value) => {
    setSettings((prev) => ({ ...prev, accessKey: String(value || '').trim() }));
    showToast(value ? 'Kunci Akses disimpan di browser ini.' : 'Kunci Akses dihapus.', 'success');
  };

  const handleRestoreDismissedEpic = () => {
    setSettings((prev) => ({ ...prev, dismissedEpic: [] }));
    setCloudSyncTick((t) => t + 1);
    showToast('Game Epic cloud yang disembunyikan sedang dimuat ulang.', 'info');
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
          enrichProgress={enrichProgress}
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
          accessKey={accessKey}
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
          accessKey={accessKey}
          onSaveAccessKey={handleSaveAccessKey}
          dismissedEpicCount={dismissedEpicCount}
          onRestoreDismissedEpic={handleRestoreDismissedEpic}
        />
      )}
    </div>
  );
}
