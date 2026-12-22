import { useEffect, useMemo, useState } from 'react';
import { coverCandidates } from '../utils/cover.js';

/**
 * Gambar cover dengan cadangan: bila URL pertama gagal dimuat, coba host cadangan,
 * dan bila semuanya gagal tampilkan `fallback` (mis. inisial judul).
 */
export default function CoverImage({ src, alt = '', className, fallback = null }) {
  const candidates = useMemo(() => coverCandidates(src), [src]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
  }, [src]);

  if (index >= candidates.length) return fallback;

  return (
    <img
      key={candidates[index]}
      src={candidates[index]}
      alt={alt}
      className={className}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setIndex((i) => i + 1)}
    />
  );
}
