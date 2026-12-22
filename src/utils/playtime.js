/**
 * Teks jam yang ditampilkan di kolom "Playtime (jam)" pada modal Edit (1 desimal).
 */
export function playtimeHoursText(minutes) {
  const m = Number(minutes || 0);
  return m > 0 ? String(Number((m / 60).toFixed(1))) : '0';
}

/**
 * Menentukan nilai playtime yang disimpan saat modal Tambah/Edit ditutup.
 *
 * - Edit TANPA mengubah kolom playtime: nilai lama dipertahankan persis (tidak dibulatkan ke 0,1 jam)
 *   dan override manual tidak dibuat. Dulu setiap edit (misalnya hanya mengganti rating) membekukan
 *   playtime sebagai "manual", sehingga sync Steam berikutnya tidak pernah memperbaruinya lagi.
 * - Edit dengan mengubah kolom playtime: nilai itu menjadi override manual.
 * - Game baru: override manual hanya dibuat bila pengguna mengisi lebih dari 0 jam.
 */
export function resolvePlaytimeInput(initialGame, hoursInput) {
  const typedMinutes = Math.max(0, Math.round(Number(hoursInput || 0) * 60));

  if (!initialGame) {
    return {
      playtimeMinutes: typedMinutes,
      manualPlaytimeMinutes: typedMinutes > 0 ? typedMinutes : null,
    };
  }

  const unchanged =
    Math.abs(Number(hoursInput || 0) - Number(playtimeHoursText(initialGame.playtimeMinutes))) < 1e-9;

  if (unchanged) {
    return {
      playtimeMinutes: Number(initialGame.playtimeMinutes || 0),
      manualPlaytimeMinutes: initialGame.manualPlaytimeMinutes ?? null,
    };
  }

  return { playtimeMinutes: typedMinutes, manualPlaytimeMinutes: typedMinutes };
}
