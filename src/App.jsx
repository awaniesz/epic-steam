import { useEffect, useMemo, useRef, useState } from 'react';
import AddEditGameModal from './components/AddEditGameModal.jsx';
import DataModal from './components/DataModal.jsx';
import DuplicatesModal from './components/DuplicatesModal.jsx';
import EpicCleanupModal from './components/EpicCleanupModal.jsx';
import EpicImportModal from './components/EpicImportModal.jsx';
import FilterBar from './components/FilterBar.jsx';
import GameCardGrid from './components/GameCardGrid.jsx';
import GameTable from './components/GameTable.jsx';
import HeaderBar from './components/HeaderBar.jsx';
import StatsCards from './components/StatsCards.jsx';
import SteamSyncModal from './components/SteamSyncModal.jsx';
import { SAMPLE_LIBRARY } from './data/sampleLibrary.js';
import useCloudLibrary from './hooks/useCloudLibrary.js';
import { addDismissedKeys, pickNewCloudItems } from './utils/cloudEpic.js';
import { detachEpicFromGames, hasBothStores } from './utils/epicCleanup.js';
import { fetchCloudEpicLibrary } from './utils/epicParser.js';
import {
  duplicatePairKey,
  filterNotDuplicates,
  findPotentialDuplicates,
  mergeIntoLibrary,
  mergeTwoRecords,
  splitCrossStoreRecord,
} from './utils/dedup.js';
import { ENRICH_BATCH_SIZE, enrichBatch, isEnrichable, pickEnrichBatch } from './utils/enrich.js';
import { exportLibraryToCsv, exportLibraryToJson } from './utils/exportImport.js';
import { sortGames } from './utils/format.js';
import {
  STEAM_AUTO_SYNC_CHECK_MS,
  STEAM_RETRY_COOLDOWN_MS,
  addDismissedSteamIds,
  fetchSteamLibrary,
  isAutoSyncDue,
  newSteamTitles,
  pickSteamIncoming,
  retryCooldownFor,
  summarizeTitles,
  toIncomingSteamGames,
} from './utils/steamSync.js';
import {
  clearStoredLibrary,
  loadSettings,
  loadStoredGames,
  saveSettings,
  saveStoredGames,
} from './utils/storage.js';

const CLOUD_STATE_LABEL = {
  idle: 'menyiapkan...',
  syncing: 'menyinkronkan...',
  blocked: 'menunggu konfirmasi di menu Data.',
  offline: 'tidak terhubung (akan dicoba lagi).',
  unavailable: 'belum aktif di server (lihat menu Data).',
  error: 'bermasalah (lihat menu Data).',
};

// Daftar Epic di cloud bisa bertambah kapan saja (skrip sinkron di PC pengguna). Selama tab terbuka,
// muat ulang saat tab kembali aktif dan tiap beberapa menit, tetapi tidak lebih sering dari jarak minimum.
const EPIC_CLOUD_REFRESH_MIN_GAP_MS = 60 * 1000;
const EPIC_CLOUD_REFRESH_CHECK_MS = 5 * 60 * 1000;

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
  const [isSteamSyncing, setIsSteamSyncing] = useState(false);
  const [steamSyncError, setSteamSyncError] = useState('');

  // Ref berisi nilai terbaru untuk proses async panjang (sync cloud, "lengkapi semua").
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const missedRef = useRef(missedEnrichIds);
  missedRef.current = missedEnrichIds;
  const stopEnrichRef = useRef(false);
  // Sync Steam otomatis: penjaga agar tidak jalan ganda (termasuk StrictMode), catatan percobaan
  // terakhir untuk masa tunggu setelah gagal, dan pesan galat yang sudah ditampilkan sesi ini.
  const steamSyncingRef = useRef(false);
  const steamAttemptRef = useRef({ at: 0, cooldown: STEAM_RETRY_COOLDOWN_MS });
  const steamErrorShownRef = useRef(false);
  const runSteamSyncRef = useRef(null);
  const epicPullAtRef = useRef(0);
  const epicAuthToastShownRef = useRef(false);

  const accessKey = settings.accessKey || '';
  const dismissedEpicCount = (settings.dismissedEpic || []).length;
  const dismissedSteamCount = (settings.dismissedSteam || []).length;
  const autoSteamSyncEnabled = settings.autoSteamSync !== false;
  const hasSteamId = Boolean(String(settings.lastSteamId || '').trim());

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

  // Library lengkap disimpan juga di cloud agar sama di semua browser. Butuh Kunci Akses.
  const cloudEnabled = Boolean(accessKey) && settings.cloudLibrary !== false;
  const cloud = useCloudLibrary({
    enabled: cloudEnabled,
    accessKey,
    gamesRef,
    settingsRef,
    games,
    settings,
    setGames,
    setSettings,
    showToast,
  });

  useEffect(() => {
    // Hentikan proses "lengkapi semua" bila halaman ditutup/di-unmount.
    return () => {
      stopEnrichRef.current = true;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function syncEpicFromCloud() {
      epicPullAtRef.current = Date.now();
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
          // Cukup sekali per sesi: muat ulang berkala tidak boleh memunculkan toast yang sama terus-menerus.
          if (!epicAuthToastShownRef.current) {
            epicAuthToastShownRef.current = true;
            setToast({
              text: 'Epic Cloud: Kunci Akses diperlukan atau salah. Isi di menu Data.',
              kind: 'error',
            });
          }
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

  useEffect(() => {
    // Game Epic baru dari skrip sinkron di PC muncul tanpa harus membuka ulang situs.
    const maybeRefresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (Date.now() - epicPullAtRef.current < EPIC_CLOUD_REFRESH_MIN_GAP_MS) return;
      setCloudSyncTick((t) => t + 1);
    };
    const timer = setInterval(maybeRefresh, EPIC_CLOUD_REFRESH_CHECK_MS);
    document.addEventListener('visibilitychange', maybeRefresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', maybeRefresh);
    };
  }, []);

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
  const rawDuplicateCandidates = useMemo(
    () => findPotentialDuplicates(games, 0.78),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [duplicateSignature]
  );
  const notDuplicateKeys = settings.notDuplicates || [];
  const duplicateCandidates = useMemo(
    () => filterNotDuplicates(rawDuplicateCandidates, notDuplicateKeys),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawDuplicateCandidates, notDuplicateKeys.join('\u0001')]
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
    // Begitu pula agar tidak ditarik kembali oleh sync Steam otomatis.
    setSettings((prev) => ({
      ...prev,
      dismissedEpic: addDismissedKeys(prev.dismissedEpic, [game]),
      dismissedSteam: addDismissedSteamIds(prev.dismissedSteam, [game]),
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

  /**
   * Melepas label Epic dari game terpilih (yang sebenarnya hanya ada di Steam). Judulnya dicatat di
   * dismissedEpic supaya muat ulang Epic cloud tidak menggabungkannya kembali.
   */
  const handleDetachEpic = (ids) => {
    const { games: next, detached } = detachEpicFromGames(games, ids);
    if (detached.length === 0) return;
    if (
      !window.confirm(
        `Lepas label Epic dari ${detached.length} game? Game tetap ada di library sebagai game Steam.`
      )
    ) {
      return;
    }
    setGames(next);
    setSettings((prev) => ({
      ...prev,
      dismissedEpic: addDismissedKeys(prev.dismissedEpic, detached),
    }));
    setActiveModal(null);
    showToast(`Label Epic dilepas dari ${detached.length} game.`, 'success');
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
      cloud.allowMassDelete();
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
    const cloudNote = cloudEnabled
      ? ' Karena penyimpanan cloud aktif, library di cloud dan di browser lain ikut dikosongkan.'
      : '';
    if (
      !window.confirm(
        `Kosongkan seluruh library di browser ini?${cloudNote} Pastikan sudah backup JSON terlebih dahulu.`
      )
    ) {
      return;
    }
    cloud.allowMassDelete();
    clearStoredLibrary();
    // Game Epic yang dikosongkan tidak boleh muncul lagi dari cloud; bisa dipulihkan lewat menu Data.
    setSettings((prev) => ({
      ...prev,
      dismissedEpic: addDismissedKeys(prev.dismissedEpic, games),
      dismissedSteam: addDismissedSteamIds(prev.dismissedSteam, games),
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
    // Kunci baru = beri kesempatan sync Steam otomatis mencoba lagi tanpa menunggu.
    steamAttemptRef.current = { at: 0, cooldown: STEAM_RETRY_COOLDOWN_MS };
    steamErrorShownRef.current = false;
    showToast(value ? 'Kunci Akses disimpan di browser ini.' : 'Kunci Akses dihapus.', 'success');
  };

  const handleToggleCloud = (enabled) => {
    setSettings((prev) => ({ ...prev, cloudLibrary: enabled }));
    showToast(
      enabled ? 'Penyimpanan cloud diaktifkan.' : 'Penyimpanan cloud dimatikan di browser ini.',
      'success'
    );
  };

  const handleNotDuplicate = (cand) => {
    const key = duplicatePairKey(cand.gameA, cand.gameB);
    setSettings((prev) => ({
      ...prev,
      notDuplicates: [...new Set([...(prev.notDuplicates || []), key])],
    }));
    showToast(`"${cand.gameA.title}" dan "${cand.gameB.title}" ditandai bukan duplikat.`, 'success');
  };

  const handleRestoreNotDuplicates = () => {
    setSettings((prev) => ({ ...prev, notDuplicates: [] }));
    showToast('Tanda "bukan duplikat" dihapus; pasangan yang mirip diusulkan lagi.', 'info');
  };

  const handleRestoreDismissedEpic = () => {
    setSettings((prev) => ({ ...prev, dismissedEpic: [] }));
    setCloudSyncTick((t) => t + 1);
    showToast('Game Epic cloud yang disembunyikan sedang dimuat ulang.', 'info');
  };

  /**
   * Menarik library Steam memakai SteamID yang tersimpan dan STEAM_API_KEY milik server.
   * Hanya menambah/memperbarui game (tidak pernah menghapus), dan melewati game yang sengaja
   * dihapus pengguna. `manual: true` = dipicu tombol "Sync sekarang": selalu memberi umpan balik.
   */
  const runSteamSync = async ({ manual = false } = {}) => {
    if (steamSyncingRef.current) return;
    const cfg = settingsRef.current;
    const steamId = String(cfg.lastSteamId || '').trim();
    if (!steamId) {
      if (manual) {
        showToast('Lakukan satu kali Sync Steam manual dulu agar SteamID tersimpan.', 'error');
      }
      return;
    }

    steamSyncingRef.current = true;
    steamAttemptRef.current = { at: Date.now(), cooldown: STEAM_RETRY_COOLDOWN_MS };
    setIsSteamSyncing(true);
    try {
      const data = await fetchSteamLibrary({
        steamIdOrUrl: steamId,
        accessKey: cfg.accessKey || '',
        includeFree: cfg.steamIncludeFree !== false,
      });

      // Baca ulang setelah await: pengguna mungkin menghapus game selama permintaan berjalan.
      const snapshot = gamesRef.current;
      const incoming = pickSteamIncoming(
        snapshot,
        toIncomingSteamGames(data),
        settingsRef.current.dismissedSteam || []
      );
      const titles = newSteamTitles(snapshot, incoming);
      const { games: merged } = mergeIntoLibrary(snapshot, incoming);
      setGames((prev) => (prev === snapshot ? merged : mergeIntoLibrary(prev, incoming).games));

      setSettings((prev) => ({
        ...prev,
        lastSteamSyncAt: new Date().toISOString(),
        lastSteamId: data.steamId || prev.lastSteamId,
      }));
      setSteamSyncError('');
      steamErrorShownRef.current = false;

      if (titles.length > 0) {
        showToast(`Steam: +${titles.length} game baru (${summarizeTitles(titles)}).`, 'success');
      } else if (manual) {
        showToast(`Library Steam sudah mutakhir (${incoming.length} game dicek).`, 'info');
      }
    } catch (err) {
      const status = err?.status || 0;
      const message = err?.message || 'Terjadi kesalahan saat menghubungi endpoint Steam.';
      steamAttemptRef.current = { at: Date.now(), cooldown: retryCooldownFor(status) };
      setSteamSyncError(message);
      if (manual) {
        showToast(`Sync Steam gagal: ${message}`, 'error');
      } else if ((status === 401 || status === 403) && !steamErrorShownRef.current) {
        // Hanya masalah yang bisa diperbaiki pengguna yang layak muncul, dan cukup sekali per sesi.
        steamErrorShownRef.current = true;
        showToast(`Sync Steam otomatis gagal: ${message}`, 'error');
      } else {
        console.warn('Sync Steam otomatis gagal:', message);
      }
    } finally {
      steamSyncingRef.current = false;
      setIsSteamSyncing(false);
    }
  };
  runSteamSyncRef.current = runSteamSync;

  useEffect(() => {
    // Sync otomatis: saat aplikasi dibuka, saat tab kembali aktif, dan berkala selama tab terbuka.
    // Pemeriksaan ini murni lokal; permintaan ke server hanya bila jadwal sudah jatuh tempo.
    const check = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const cfg = settingsRef.current;
      const due = isAutoSyncDue({
        enabled: cfg.autoSteamSync !== false,
        steamId: cfg.lastSteamId,
        lastSyncAt: cfg.lastSteamSyncAt,
        lastAttemptAt: steamAttemptRef.current.at,
        cooldown: steamAttemptRef.current.cooldown,
      });
      if (due) runSteamSyncRef.current?.({ manual: false });
    };

    check();
    const timer = setInterval(check, STEAM_AUTO_SYNC_CHECK_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [autoSteamSyncEnabled, hasSteamId, accessKey]);

  const handleToggleAutoSteamSync = (enabled) => {
    steamAttemptRef.current = { at: 0, cooldown: STEAM_RETRY_COOLDOWN_MS };
    steamErrorShownRef.current = false;
    setSettings((prev) => ({ ...prev, autoSteamSync: enabled }));
    showToast(
      enabled ? 'Sync Steam otomatis diaktifkan.' : 'Sync Steam otomatis dimatikan.',
      'success'
    );
  };

  const handleRestoreDismissedSteam = () => {
    // settingsRef diperbarui lebih dulu karena runSteamSync membacanya sebelum render berikutnya.
    settingsRef.current = { ...settingsRef.current, dismissedSteam: [] };
    setSettings((prev) => ({ ...prev, dismissedSteam: [] }));
    runSteamSync({ manual: true });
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
          onOpenEpicCleanup={() => setActiveModal('epic-cleanup')}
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
        <span>
          {cloud.status.state === 'synced'
            ? `Data disimpan di browser ini dan disinkronkan ke cloud${
                cloud.status.syncedAt
                  ? ` (${new Date(cloud.status.syncedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })})`
                  : ''
              }.`
            : cloudEnabled
              ? `Data disimpan di browser ini. Cloud: ${CLOUD_STATE_LABEL[cloud.status.state] || '...'}`
              : 'Data disimpan lokal di browser (localStorage). Isi Kunci Akses di menu Data untuk menyimpan ke cloud.'}
        </span>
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
          savedIncludeFree={settings.steamIncludeFree !== false}
          onSaveSteamId={(id, opts) => {
            // Sync manual yang berhasil juga menjadi titik awal jadwal sync otomatis.
            steamErrorShownRef.current = false;
            setSteamSyncError('');
            setSettings((prev) => ({
              ...prev,
              lastSteamId: id,
              lastSteamSyncAt: new Date().toISOString(),
              steamIncludeFree: opts?.includeFree !== false,
            }));
          }}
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
          onNotDuplicate={handleNotDuplicate}
          notDuplicateCount={rawDuplicateCandidates.length - duplicateCandidates.length}
          onRestoreNotDuplicates={handleRestoreNotDuplicates}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'epic-cleanup' && (
        <EpicCleanupModal
          games={filteredAndSorted.filter(hasBothStores)}
          onClose={() => setActiveModal(null)}
          onApply={handleDetachEpic}
          onBackup={() => {
            exportLibraryToJson(games);
            showToast('Backup JSON berhasil diunduh.', 'success');
          }}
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
          hasAccessKey={Boolean(accessKey)}
          cloudEnabled={cloudEnabled}
          cloudStatus={cloud.status}
          onToggleCloud={handleToggleCloud}
          onCloudSyncNow={() => cloud.syncNow({})}
          onCloudResolve={(choice) => cloud.syncNow({ resolve: choice })}
          autoSteamSync={autoSteamSyncEnabled}
          onToggleAutoSteamSync={handleToggleAutoSteamSync}
          hasSteamId={hasSteamId}
          lastSteamSyncAt={settings.lastSteamSyncAt || ''}
          isSteamSyncing={isSteamSyncing}
          steamSyncError={steamSyncError}
          onSyncSteamNow={() => runSteamSync({ manual: true })}
          dismissedSteamCount={dismissedSteamCount}
          onRestoreDismissedSteam={handleRestoreDismissedSteam}
        />
      )}
    </div>
  );
}
