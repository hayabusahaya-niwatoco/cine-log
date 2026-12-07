interface StarRatingDisplayProps {
  rating: string;
  showEmptyLabel?: boolean;
}

/**
 * Warm editorial star rating display (strictly avoids neon/accent blue).
 */
export function StarRatingDisplay({
  rating,
  showEmptyLabel = false
}: StarRatingDisplayProps) {
  const trimmed = rating.trim();
  const numeric = Number.parseFloat(trimmed);

  if (!trimmed || Number.isNaN(numeric) || numeric <= 0) {
    return showEmptyLabel ? (
      <span className="star-rating star-rating--unrated">未評価</span>
    ) : null;
  }

  const clamped = Math.min(5, Math.max(0, numeric));
  const fullStars = Math.round(clamped);

  return (
    <span
      className="star-rating"
      aria-label={`5段階評価中 ${trimmed}`}
      title={`★ ${trimmed}`}
    >
      <span className="star-rating__glyphs" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((idx) => (
          <span
            key={idx}
            className={
              idx <= fullStars
                ? 'star-rating__star star-rating__star--filled'
                : 'star-rating__star star-rating__star--empty'
            }
          >
            ★
          </span>
        ))}
      </span>
      <span className="star-rating__score">{trimmed}</span>
    </span>
  );
}

interface StarRatingSelectorProps {
  value: string;
  onChange: (nextRating: string) => void;
  idPrefix?: string;
}

/**
 * 1–5 star rating selector with >= 44px touch targets for Pixel 7a one-handed input.
 */
export function StarRatingSelector({
  value,
  onChange,
  idPrefix = 'rating'
}: StarRatingSelectorProps) {
  const numeric = Number.parseFloat(value.trim());
  const activeScore = !Number.isNaN(numeric) && numeric > 0 ? numeric : 0;

  return (
    <div className="rating-selector" role="radiogroup" aria-label="評価スコア (1〜5)">
      {[1, 2, 3, 4, 5].map((star) => {
        const isSelected = Math.round(activeScore) === star && value.trim() === String(star);
        const isFilled = star <= Math.round(activeScore);
        return (
          <button
            key={star}
            id={`${idPrefix}-star-${star}`}
            type="button"
            role="radio"
            aria-checked={isSelected}
            className={`rating-selector__btn ${
              isFilled ? 'rating-selector__btn--filled' : ''
            } ${isSelected ? 'rating-selector__btn--selected' : ''}`.trim()}
            onClick={() => onChange(isSelected ? '' : String(star))}
          >
            <span className="rating-selector__star" aria-hidden="true">
              ★
            </span>
            <span className="rating-selector__num">{star}</span>
          </button>
        );
      })}
      {value.trim() !== '' && (
        <button
          id={`${idPrefix}-clear`}
          type="button"
          className="rating-selector__clear"
          onClick={() => onChange('')}
        >
          未評価に戻す
        </button>
      )}
    </div>
  );
}
