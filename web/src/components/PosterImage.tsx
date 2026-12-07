import { useEffect, useState } from 'react';
import { useSafeSvgBlobUrl } from '../utils/svgSafety';
import { formatReleaseYear, sanitizePosterUrl } from '../utils/urlSafety';

interface PosterImageProps {
  posterUrl: string;
  title: string;
  releaseDate?: string;
  svgMarkup?: string | null;
  preferSvg?: boolean;
  className?: string;
  compact?: boolean;
}

/**
 * 2:3 movie poster supporting:
 * 1. Safe minimalist geometric SVG posters rendered via Blob URL `<img>` (never `dangerouslySetInnerHTML`)
 * 2. Strict http/https TMDb poster URLs
 * 3. Editorial typographic fallback frame when neither is available or image loading fails
 */
export function PosterImage({
  posterUrl,
  title,
  releaseDate = '',
  svgMarkup = null,
  preferSvg = true,
  className = '',
  compact = false
}: PosterImageProps) {
  const safeUrl = sanitizePosterUrl(posterUrl);
  const svgBlobUrl = useSafeSvgBlobUrl(svgMarkup);
  const [hasImgError, setHasImgError] = useState(false);

  useEffect(() => {
    setHasImgError(false);
  }, [safeUrl]);

  const yearLabel = formatReleaseYear(releaseDate);
  const displayTitle = title.trim() || 'UNTITLED';

  const canRenderRemote = Boolean(safeUrl && !hasImgError);
  const shouldRenderSvg = Boolean(svgBlobUrl && (preferSvg || !canRenderRemote));

  if (shouldRenderSvg && svgBlobUrl) {
    return (
      <div className={`poster-frame poster-frame--svg ${className}`.trim()}>
        <img
          src={svgBlobUrl}
          alt={`${displayTitle} のオリジナル幾何学ポスター`}
          className="poster-frame__img poster-frame__img--svg"
          decoding="async"
        />
      </div>
    );
  }

  if (canRenderRemote && safeUrl) {
    return (
      <div className={`poster-frame ${className}`.trim()}>
        <img
          src={safeUrl}
          alt={`${displayTitle} のポスター`}
          className="poster-frame__img"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setHasImgError(true)}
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
