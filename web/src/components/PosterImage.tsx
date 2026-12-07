import { useEffect, useState } from 'react';
import { formatReleaseYear, sanitizePosterUrl } from '../utils/urlSafety';

interface PosterImageProps {
  posterUrl: string;
  title: string;
  releaseDate?: string;
  className?: string;
  compact?: boolean;
}

/**
 * 2:3 movie poster with strict http/https URL validation and an editorial
 * typographic fallback frame when `poster_url` is empty or fails to load.
 */
export function PosterImage({
  posterUrl,
  title,
  releaseDate = '',
  className = '',
  compact = false
}: PosterImageProps) {
  const safeUrl = sanitizePosterUrl(posterUrl);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [safeUrl]);

  const yearLabel = formatReleaseYear(releaseDate);
  const displayTitle = title.trim() || 'UNTITLED';

  if (safeUrl && !hasError) {
    return (
      <div className={`poster-frame ${className}`.trim()}>
        <img
          src={safeUrl}
          alt={`${displayTitle} のポスター`}
          className="poster-frame__img"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setHasError(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={`poster-frame poster-frame--placeholder ${
        compact ? 'poster-frame--compact' : ''
      } ${className}`.trim()}
      aria-label={`${displayTitle}（ポスター画像なし）`}
    >
      <span className="poster-frame__year">{yearLabel || 'CINE LOG'}</span>
      <span className="poster-frame__typo-title">{displayTitle}</span>
      {!compact && <span className="poster-frame__rule" aria-hidden="true" />}
    </div>
  );
}
