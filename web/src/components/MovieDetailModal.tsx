import { useEffect, useState } from 'react';
import { GasClientError } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import type { Movie } from '../types/models';
import {
  formatWatchedDateLabel,
  splitTagTokens
} from '../utils/urlSafety';
import { PosterImage } from './PosterImage';
import { StarRatingDisplay } from './StarRating';

interface MovieDetailModalProps {
  movie: Movie;
  onClose: () => void;
  onEdit: (movie: Movie) => void;
  onDelete: (id: string) => Promise<void>;
}

function shouldCollapseMemo(memo: string): boolean {
  const trimmed = memo.trim();
  if (!trimmed) {
    return false;
  }
  const lineCount = trimmed.split(/\r?\n/).length;
  return (
    trimmed.length > 160 ||
    lineCount > 3 ||
    /ネタバレ/.test(trimmed)
  );
}

/**
 * Editorial Movie Detail Modal with full metadata table, 2-layer review display,
 * collapsible long/spoiler memo toggle, and edit / confirmed-delete actions.
 */
export function MovieDetailModal({
  movie,
  onClose,
  onEdit,
  onDelete
}: MovieDetailModalProps) {
  const collapsible = shouldCollapseMemo(movie.memo);
  const [memoExpanded, setMemoExpanded] = useState(!collapsible);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteTimer = useElapsedTimer();

  useEffect(() => {
    setMemoExpanded(!shouldCollapseMemo(movie.memo));
    setConfirmingDelete(false);
    setDeleteError(null);
  }, [movie]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !deleteTimer.isRunning) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteTimer.isRunning, onClose]);

  async function handleConfirmDelete() {
    setDeleteError(null);
    try {
      await deleteTimer.runWithTimer(() => onDelete(movie.id));
      onClose();
    } catch (err) {
      setDeleteError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : '削除中にエラーが発生しました。'
      );
    }
  }

  const formatChips = splitTagTokens(movie.format_tags);
  const moodChips = splitTagTokens(movie.mood_tags);
  const genreChips = splitTagTokens(movie.genres);

  const metadataRows: Array<{ label: string; value: string }> = [
    { label: '監督', value: movie.director || '—' },
    { label: '主要キャスト', value: movie.cast || '—' },
    { label: '公開日', value: movie.release_date || '—' },
    {
      label: '上映時間',
      value: movie.runtime_min ? `${movie.runtime_min} 分` : '—'
    },
    {
      label: 'ジャンル',
      value: genreChips.length > 0 ? genreChips.join(' / ') : '—'
    },
    { label: '鑑賞方法', value: movie.watch_method || '—' },
    { label: '劇場 / サービス', value: movie.venue_or_service || '—' },
    {
      label: 'フォーマット',
      value: formatChips.length > 0 ? formatChips.join(' · ') : '—'
    },
    {
      label: '鑑賞ムード',
      value: moodChips.length > 0 ? moodChips.join(' · ') : '—'
    },
    {
      label: '年間ベスト順位',
      value: movie.year_best_rank ? `第 ${movie.year_best_rank} 位` : '—'
    }
  ];

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !deleteTimer.isRunning) {
          onClose();
        }
      }}
    >
      <div
        className="modal-panel modal-panel--detail"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-modal-title"
      >
        <header className="modal-header">
          <div className="modal-header__eyebrow">
            <span className="accent-dot" aria-hidden="true" />
            <span>FILM ARCHIVE ENTRY</span>
          </div>
          <button
            id="btn-close-detail-modal"
            type="button"
            className="modal-close-btn"
            aria-label="詳細画面を閉じる"
            disabled={deleteTimer.isRunning}
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className="modal-body">
          <div className="detail-hero">
            <PosterImage
              posterUrl={movie.poster_url}
              title={movie.title}
              releaseDate={movie.release_date}
              className="detail-hero__poster"
            />
            <div className="detail-hero__info">
              <div className="movie-meta-strip">
                <span className="movie-meta-date">
                  {formatWatchedDateLabel(movie.watched_date)}
                </span>
                {movie.watch_method && (
                  <span className="editorial-chip">{movie.watch_method}</span>
                )}
                {formatChips.map((chip) => (
                  <span key={chip} className="editorial-chip editorial-chip--ink">
                    {chip}
                  </span>
                ))}
                {movie.year_best_rank && (
                  <span className="editorial-chip editorial-chip--rank">
                    BEST #{movie.year_best_rank}
                  </span>
                )}
              </div>

              <h2 id="detail-modal-title" className="detail-hero__title">
                {movie.title}
              </h2>
              {movie.original_title && movie.original_title !== movie.title && (
                <p className="detail-hero__orig">{movie.original_title}</p>
              )}

              <div className="detail-hero__rating">
                <StarRatingDisplay rating={movie.rating} showEmptyLabel />
              </div>

              {movie.venue_or_service && (
                <p className="detail-hero__venue">{movie.venue_or_service}</p>
              )}
            </div>
          </div>

          {(movie.one_liner || movie.memo) && (
            <section className="detail-review-section" aria-label="鑑賞レビュー・メモ">
              {movie.one_liner && (
                <div className="detail-oneliner">
                  <div className="detail-section-label">ひとこと感想</div>
                  <blockquote className="detail-oneliner__quote">
                    {movie.one_liner}
                  </blockquote>
                </div>
              )}

              {movie.memo && (
                <div className="detail-memo">
                  <div className="detail-memo__header">
                    <span className="detail-section-label">詳細メモ・所感</span>
                    {collapsible && (
                      <button
                        id="btn-toggle-detail-memo"
                        type="button"
                        className="detail-memo__toggle"
                        aria-expanded={memoExpanded}
                        onClick={() => setMemoExpanded((prev) => !prev)}
                      >
                        {memoExpanded
                          ? '折りたたむ'
                          : '全文を表示（長文・ネタバレ含む）'}
                      </button>
                    )}
                  </div>
                  <div
                    className={`detail-memo__body ${
                      !memoExpanded ? 'detail-memo__body--collapsed' : ''
                    }`.trim()}
                  >
                    {movie.memo}
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="detail-specs-section" aria-label="作品・鑑賞メタデータ">
            <div className="detail-section-label">作品・鑑賞データ</div>
            <dl className="detail-spec-dl">
              {metadataRows.map((row) => (
                <div key={row.label} className="detail-spec-dl__row">
                  <dt className="detail-spec-dl__dt">{row.label}</dt>
                  <dd className="detail-spec-dl__dd">{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {deleteError && (
            <div className="inline-feedback inline-feedback--error" role="alert">
              {deleteError}
            </div>
          )}

          {confirmingDelete && (
            <div className="confirm-strip" role="alertdialog" aria-label="削除の確認">
              <p className="confirm-strip__text">
                「{movie.title}」の鑑賞ログを削除しますか？この操作は元に戻せません。
              </p>
              <div className="confirm-strip__actions">
                <button
                  id="btn-confirm-delete-movie"
                  type="button"
                  className="btn btn--danger"
                  disabled={deleteTimer.isRunning}
                  onClick={() => void handleConfirmDelete()}
                >
                  <span>{deleteTimer.isRunning ? '削除中...' : '削除する'}</span>
                  {deleteTimer.isRunning && (
                    <span className="elapsed-badge">
                      {deleteTimer.formattedElapsed}
                    </span>
                  )}
                </button>
                <button
                  id="btn-cancel-delete-movie"
                  type="button"
                  className="btn btn--secondary"
                  disabled={deleteTimer.isRunning}
                  onClick={() => setConfirmingDelete(false)}
                >
                  キャンセル
                </button>
              </div>
            </div>
          )}
        </div>

        <footer className="modal-footer">
          <button
            id="btn-request-delete-movie"
            type="button"
            className="btn btn--ghost btn--danger-text"
            disabled={deleteTimer.isRunning || confirmingDelete}
            onClick={() => setConfirmingDelete(true)}
          >
            削除
          </button>
          <div className="modal-footer__right">
            <button
              id="btn-footer-close-detail"
              type="button"
              className="btn btn--secondary"
              disabled={deleteTimer.isRunning}
              onClick={onClose}
            >
              閉じる
            </button>
            <button
              id="btn-edit-from-detail"
              type="button"
              className="btn btn--primary"
              disabled={deleteTimer.isRunning}
              onClick={() => onEdit(movie)}
            >
              編集
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
