import { useEffect, useRef, useState } from 'react';
import { CloudError, fetchCloudLibrary, pushCloudLibrary } from '../utils/cloudClient.js';
import {
  buildPayload,
  collapseEpicDuplicates,
  isSampleOnly,
  loadCloudBase,
  mergeLibraries,
  payloadHash,
  pickSyncedSettings,
  saveCloudBase,
} from '../utils/cloudLibrary.js';

const PUSH_DELAY_MS = 2000;
const PULL_INTERVAL_MS = 3 * 60 * 1000;
const FOCUS_MIN_GAP_MS = 20 * 1000;
const MAX_ATTEMPTS = 4;

/**
 * Sinkron seluruh library ke cloud (Vercel Blob) lewat /api/library.
 *
 * - Selalu TARIK dulu, baru simpan: browser baru tidak pernah menimpa cloud dengan data contoh.
 * - Simpan memakai ifMatch (ETag). Bila ada yang menulis lebih dulu, tarik lagi dan gabungkan
 *   (merge 3 arah di cloudLibrary.js), lalu coba lagi.
 * - Hasil gabungan hanya dipasang ke layar bila selama permintaan berjalan tidak ada perubahan lokal;
 *   kalau ada, putaran diulang agar perubahan pengguna tidak tertimpa.
 * - Penghapusan massal yang mencurigakan ditahan sampai pengguna memilih (status "blocked").
 *
 * status.state: off | idle | syncing | synced | blocked | offline | unavailable | error
 */
export default function useCloudLibrary({
  enabled,
  accessKey,
  gamesRef,
  settingsRef,
  games,
  settings,
  setGames,
  setSettings,
  showToast,
}) {
  const [status, setStatus] = useState({ state: enabled ? 'idle' : 'off', message: '', syncedAt: null, guard: null });
  const busyRef = useRef(false);
  const pendingRef = useRef(null);
  const readyRef = useRef(false);
  const lastHashRef = useRef(null);
  const lastAttemptRef = useRef(0);
  const intentRef = useRef({ allowMassDelete: false });
  const runRef = useRef(null);

  const finish = (state, message = '', extra = {}) =>
    setStatus((prev) => ({ state, message, syncedAt: prev.syncedAt, guard: null, ...extra }));

  async function runSync({ resolve = null } = {}) {
    if (busyRef.current) {
      pendingRef.current = { resolve: resolve || pendingRef.current?.resolve || null };
      return;
    }
    busyRef.current = true;
    lastAttemptRef.current = Date.now();
    setStatus((prev) => ({ ...prev, state: 'syncing', message: '', guard: null }));

    try {
      let completed = false;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const localGames = gamesRef.current;
        const localSettingsObj = settingsRef.current;
        const localSettings = pickSyncedSettings(localSettingsObj);

        const remoteRes = await fetchCloudLibrary({ accessKey });
        const base = loadCloudBase();
        const sampleOnly = isSampleOnly(localGames);

        // --- Cloud belum punya library ---
        if (!remoteRes.exists) {
          if (sampleOnly) {
            // Data contoh bukan library pengguna: tidak diunggah.
            lastHashRef.current = payloadHash(localGames, localSettingsObj);
            readyRef.current = true;
            finish('synced', 'Cloud masih kosong. Library akan diunggah begitu Anda menambah game.', {
              syncedAt: new Date().toISOString(),
            });
            completed = true;
            break;
          }
          // Game Epic berjudul sama yang sudah terlanjur dobel dirapikan dulu, jangan diunggah apa adanya.
          const uploadGames = collapseEpicDuplicates(localGames);
          try {
            await pushCloudLibrary({ accessKey, data: buildPayload(uploadGames, localSettings), ifMatch: null });
          } catch (err) {
            if (err instanceof CloudError && err.code === 'CONFLICT') continue;
            throw err;
          }
          // Cloud sekarang = yang baru diunggah, apa pun yang berubah di layar selama itu.
          saveCloudBase(uploadGames, localSettings);
          const tidied = uploadGames !== localGames && gamesRef.current === localGames;
          if (tidied) setGames(uploadGames);
          lastHashRef.current = payloadHash(tidied ? uploadGames : localGames, localSettingsObj);
          readyRef.current = true;
          showToast(`Cloud aktif: ${uploadGames.length} game disimpan di cloud.`, 'success');
          finish('synced', '', { syncedAt: new Date().toISOString() });
          completed = true;
          break;
        }

        // --- Cloud sudah punya library: gabungkan ---
        const remote = { games: remoteRes.data.games, settings: remoteRes.data.settings || {} };
        // Data contoh bukan library pengguna. Browser baru, atau browser yang data game-nya hilang
        // padahal pernah sinkron, dianggap tidak punya game: data contoh tidak pernah ikut terunggah,
        // dan hilangnya game lokal ditahan oleh pengaman penghapusan massal (bukan menghapus cloud).
        const local = { games: sampleOnly ? [] : localGames, settings: localSettings };
        const merged = mergeLibraries({
          local,
          remote,
          base: resolve === 'keep' ? null : base,
        });

        const confirmed = resolve === 'apply' || intentRef.current.allowMassDelete;
        if (merged.guard && !confirmed) {
          finish('blocked', '', { guard: merged.guard });
          completed = true;
          break;
        }

        const mergedHash = payloadHash(merged.games, merged.settings);
        const remoteHash = payloadHash(remote.games, remote.settings);
        if (mergedHash !== remoteHash) {
          try {
            await pushCloudLibrary({
              accessKey,
              data: buildPayload(merged.games, merged.settings),
              ifMatch: remoteRes.etag || null,
            });
          } catch (err) {
            if (err instanceof CloudError && err.code === 'CONFLICT') continue;
            throw err;
          }
        }

        // Pengguna mengubah sesuatu selama permintaan berjalan? Jangan timpa layar; ulangi dengan
        // data terbaru (base lama dipertahankan, jadi perubahan itu ikut tergabung).
        const changedMeanwhile =
          gamesRef.current !== localGames || settingsRef.current !== localSettingsObj;
        if (changedMeanwhile) continue;

        const localHash = payloadHash(localGames, localSettingsObj);
        if (localHash !== mergedHash) {
          setGames(merged.games);
          setSettings((prev) => ({ ...prev, ...merged.settings }));
        }
        saveCloudBase(merged.games, merged.settings);
        lastHashRef.current = mergedHash;
        readyRef.current = true;
        intentRef.current.allowMassDelete = false;

        const s = merged.stats;
        const fromRemote = s.addedFromRemote + s.updatedFromRemote + s.removedByRemote;
        if (sampleOnly && !base && s.addedFromRemote > 0) {
          showToast(`Cloud: ${merged.games.length} game dimuat dari cloud.`, 'success');
        } else if (fromRemote > 0) {
          showToast(
            `Cloud: diperbarui dari perangkat lain (+${s.addedFromRemote}, ~${s.updatedFromRemote}, -${s.removedByRemote}).`,
            'info'
          );
        }
        finish('synced', '', { syncedAt: new Date().toISOString() });
        completed = true;
        break;
      }
      if (!completed) {
        // Perubahan terus masuk selama beberapa putaran: coba lagi sebentar lagi, jangan menggantung.
        finish('idle', 'Ada perubahan yang masuk terus-menerus; mencoba lagi sebentar lagi.');
        setTimeout(() => runRef.current?.({ resolve }), 3000);
      }
    } catch (err) {
      const code = err instanceof CloudError ? err.code : 'NETWORK';
      if (code === 'NOT_CONFIGURED') {
        finish('unavailable', err.message);
      } else if (code === 'UNAUTHORIZED') {
        finish('error', 'Kunci Akses salah. Perbaiki di bagian Kunci Akses.');
      } else if (code === 'NETWORK' || (err?.status || 0) >= 500) {
        finish('offline', err?.message || '');
      } else {
        finish('error', err?.message || 'Gagal menyinkronkan ke cloud.');
      }
    } finally {
      busyRef.current = false;
      const queued = pendingRef.current;
      pendingRef.current = null;
      if (queued) setTimeout(() => runRef.current?.(queued), 0);
    }
  }
  runRef.current = runSync;

  // Tarik saat dibuka / kunci berubah, saat tab aktif lagi, dan berkala.
  useEffect(() => {
    if (!enabled) {
      readyRef.current = false;
      setStatus({ state: 'off', message: '', syncedAt: null, guard: null });
      return undefined;
    }
    readyRef.current = false;
    runRef.current?.({});

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastAttemptRef.current < FOCUS_MIN_GAP_MS) return;
      runRef.current?.({});
    };
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') runRef.current?.({});
    }, PULL_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, accessKey]);

  // Simpan otomatis 2 detik setelah ada perubahan (hanya setelah tarikan pertama berhasil).
  useEffect(() => {
    if (!enabled || !readyRef.current) return undefined;
    if (payloadHash(games, settings) === lastHashRef.current) return undefined;
    const timer = setTimeout(() => runRef.current?.({}), PUSH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [games, settings, enabled, status.state]);

  return {
    status,
    syncNow: (opts) => runRef.current?.(opts || {}),
    /** Dipanggil sebelum aksi penghapusan yang disengaja (Kosongkan Library, Restore "ganti semua"). */
    allowMassDelete: () => {
      intentRef.current.allowMassDelete = true;
    },
  };
}
