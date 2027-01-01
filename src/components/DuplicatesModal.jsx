import { IconClose, IconEpic, IconMerge, IconSteam } from './Icons.jsx';

export default function DuplicatesModal({
  candidates,
  onClose,
  onMergePair,
  onNotDuplicate,
  notDuplicateCount = 0,
  onRestoreNotDuplicates,
}) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="dup-modal-title">
      <div className="modal modal-lg">
        <div className="modal-header">
          <h2 id="dup-modal-title" className="modal-title-row">
            <IconMerge size={18} />
            <span>Kandidat Duplikat ({candidates.length})</span>
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <IconClose />
          </button>
        </div>

        <div className="modal-body">
          <p className="helper-text">
            Deduplikasi judul identik otomatis berjalan saat impor/sync. Daftar di bawah ini adalah
            pasangan game dengan judul sangat mirip (misalnya beda label edisi/remaster) yang bisa
            Anda gabungkan secara manual jika memang satu judul yang sama.
          Bila ternyata game yang berbeda, pilih
            <strong> Bukan duplikat</strong>: pasangan itu tidak akan diusulkan lagi.
          </p>

          {candidates.length === 0 ? (
            <div className="empty-state compact">
              <p>Tidak ditemukan kandidat duplikat tambahan. Library Anda bersih!</p>
            </div>
          ) : (
            <ul className="dup-list">
              {candidates.map((cand) => (
                <li key={cand.key} className="dup-item">
                  <div className="dup-pair">
                    <div className="dup-game">
                      <strong>{cand.gameA.title}</strong>
                      <div className="platform-badges">
                        {cand.gameA.platforms.includes('steam') && (
                          <span className="badge badge-steam">
                            <IconSteam size={11} /> Steam
                          </span>
                        )}
                        {cand.gameA.platforms.includes('epic') && (
                          <span className="badge badge-epic">
                            <IconEpic size={11} /> Epic
                          </span>
                        )}
                      </div>
                    </div>

                    <span className="dup-arrow">≈</span>

                    <div className="dup-game">
                      <strong>{cand.gameB.title}</strong>
                      <div className="platform-badges">
                        {cand.gameB.platforms.includes('steam') && (
                          <span className="badge badge-steam">
                            <IconSteam size={11} /> Steam
                          </span>
                        )}
                        {cand.gameB.platforms.includes('epic') && (
                          <span className="badge badge-epic">
                            <IconEpic size={11} /> Epic
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="dup-actions">
                    <span className="dup-reason">{cand.reason}</span>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => onNotDuplicate(cand)}
                      data-testid="not-duplicate"
                    >
                      Bukan duplikat
                    </button>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => onMergePair(cand.gameA.id, cand.gameB.id)}
                    >
                      Gabungkan
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {notDuplicateCount > 0 && (
            <p className="helper-text" data-testid="not-duplicate-note">
              {notDuplicateCount} pasangan sudah Anda tandai bukan duplikat.{' '}
              <button className="link-btn" onClick={onRestoreNotDuplicates}>
                Tampilkan lagi
              </button>
            </p>
          )}

          <div className="modal-footer">
            <button className="btn btn-secondary" onClick={onClose}>
              Selesai
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
