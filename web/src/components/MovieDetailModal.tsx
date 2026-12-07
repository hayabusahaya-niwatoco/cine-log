import { useEffect, useState } from 'react';
import { GasClientError } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import { useCineLogStore } from '../state/CineLogContext';
import type { Movie } from '../types/models';
import { downloadSvgPoster } from '../utils/svgSafety';
import {
  formatWatchedDateLabel,
  sanitizePosterUrl,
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

type PosterDisplayMode = 'tmdb' | 'svg';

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
 * Minimal Geometric SVG Poster Studio (★4+ gated), and edit / confirmed-delete actions.
 */
export function MovieDetailModal({
  movie,
  onClose,
  onEdit,
  onDelete
}: MovieDetailModalProps) {
  const {
    settings,
    isOnline,
    svgPosters,
    getSvgPoster,
    generateSvgPoster,
    deleteSvgPoster
  } = useCineLogStore();

  const collapsible = shouldCollapseMemo(movie.memo);
  const [memoExpanded, setMemoExpanded] = useState(!collapsible);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteTimer = useElapsedTimer();

  const hasTmdbPoster = Boolean(sanitizePosterUrl(movie.poster_url));
  const hasSvgFileId = Boolean(movie.svg_poster_file_id.trim());
  const cachedSvgMarkup = hasSvgFileId
    ? svgPosters[movie.svg_poster_file_id.trim()] ?? null
    : null;

  const [posterMode, setPosterMode] = useState<PosterDisplayMode>(() =>
    hasSvgFileId ? 'svg' : 'tmdb'
  );
  const [motifPrompt, setMotifPrompt] = useState('');
  const [isHydratingSvg, setIsHydratingSvg] = useState(false);
  const [svgError, setSvgError] = useState<string | null>(null);
  const [svgNotice, setSvgNotice] = useState<string | null>(null);
  const [confirmingSvgDelete, setConfirmingSvgDelete] = useState(false);

  const svgGenTimer = useElapsedTimer();
  const svgDeleteTimer = useElapsedTimer();

  const ratingNum = Number.parseFloat(movie.rating);
  const canGenerateSvg =
    movie.status === 'logged' && !Number.isNaN(ratingNum) && ratingNum >= 4;
  const isOfflineLive = !settings.demoMode && !isOnline;
  const isAnyBusy =
    deleteTimer.isRunning || svgGenTimer.isRunning || svgDeleteTimer.isRunning;

  useEffect(() => {
    setMemoExpanded(!shouldCollapseMemo(movie.memo));
    setConfirmingDelete(false);
    setDeleteError(null);
    setMotifPrompt('');
    setSvgError(null);
    setSvgNotice(null);
    setConfirmingSvgDelete(false);
    setPosterMode(movie.svg_poster_file_id.trim() ? 'svg' : 'tmdb');
  }, [movie.id]);

  // Keep posterMode aligned when SVG poster is added or removed on the currently open movie
  useEffect(() => {
    if (!hasSvgFileId) {
      setPosterMode('tmdb');
    } else if (!hasTmdbPoster) {
      setPosterMode('svg');
    }
  }, [hasSvgFileId, hasTmdbPoster]);

  // Automatically hydrate SVG markup from localStorage cache / GAS Drive when opening a movie with svg_poster_file_id
  useEffect(() => {
    const fileId = movie.svg_poster_file_id.trim();
    if (!fileId || cachedSvgMarkup) {
      setIsHydratingSvg(false);
      return;
    }

    let cancelled = false;
    setIsHydratingSvg(true);
    setSvgError(null);

    void getSvgPoster(fileId)
      .then((loaded) => {
        if (!cancelled && !loaded && isOfflineLive) {
          setSvgNotice('オフライン中のため、未キャッシュの SVG ポスターはオンライン時に自動取得されます。');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSvgError(
            err instanceof GasClientError
              ? err.message
              : err instanceof Error
                ? err.message
                : 'SVG ポスターの読み込み中にエラーが発生しました。'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsHydratingSvg(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [movie.svg_poster_file_id, cachedSvgMarkup, getSvgPoster, isOfflineLive]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !isAnyBusy) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAnyBusy, onClose]);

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

  async function handleGenerateSvgPoster() {
    setSvgError(null);
    setSvgNotice(null);
    setConfirmingSvgDelete(false);
    try {
      const res = await svgGenTimer.runWithTimer(() =>
        generateSvgPoster({
          movie_id: movie.id,
          motif_prompt: motifPrompt.trim() || undefined
        })
      );
      setPosterMode('svg');
      setSvgNotice(
        hasSvgFileId
          ? 'ミニマル幾何学 SVG ポスターを再生成して保存しました。'
          : 'ミニマル幾何学 SVG ポスターを生成して保存しました。'
      );
      if (res.file_id) {
        setMotifPrompt('');
      }
    } catch (err) {
      setSvgError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'SVG ポスターの生成中にエラーが発生しました。'
      );
    }
  }

  async function handleConfirmDeleteSvgPoster() {
    setSvgError(null);
    setSvgNotice(null);
    try {
      await svgDeleteTimer.runWithTimer(() => deleteSvgPoster(movie.id));
      setConfirmingSvgDelete(false);
      setPosterMode('tmdb');
      setSvgNotice('オリジナル SVG ポスターを削除しました。');
    } catch (err) {
      setSvgError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'SVG ポスターの削除中にエラーが発生しました。'
      );
    }
  }

  function handleDownloadSvg() {
    if (!cachedSvgMarkup) {
      return;
    }
    const ok = downloadSvgPoster(cachedSvgMarkup, movie.title);
    if (!ok) {
      setSvgError('SVG ファイルのダウンロードに失敗しました。');
    }
  }

  const formatChips = splitTagTokens(movie.format_tags);
  const moodChips = splitTagTokens(movie.mood_tags);
  const genreChips = splitTagTokens(movie.genres);

  const showPosterToggle = hasTmdbPoster && hasSvgFileId;
  const preferSvgForHero = !hasTmdbPoster || posterMode === 'svg';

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
        if (e.target === e.currentTarget && !isAnyBusy) {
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
            disabled={isAnyBusy}
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className="modal-body">
          <div className="detail-hero">
            <div className="detail-hero__poster-col">
              <PosterImage
                posterUrl={movie.poster_url}
                title={movie.title}
                releaseDate={movie.release_date}
                svgMarkup={cachedSvgMarkup}
                preferSvg={preferSvgForHero}
                className="detail-hero__poster"
              />
              {isHydratingSvg && (
                <div className="detail-hero__poster-status" aria-live="polite">
                  SVG 読込中...
                </div>
              )}
              {showPosterToggle && (
                <div
                  className="poster-source-switch"
                  role="group"
                  aria-label="ポスター表示切替"
                >
                  <button
                    id="btn-poster-mode-tmdb"
                    type="button"
                    className={`poster-source-switch__btn ${
                      posterMode === 'tmdb' ? 'poster-source-switch__btn--active' : ''
                    }`.trim()}
                    aria-pressed={posterMode === 'tmdb'}
                    onClick={() => setPosterMode('tmdb')}
                  >
                    TMDbポスター
                  </button>
                  <button
                    id="btn-poster-mode-svg"
                    type="button"
                    className={`poster-source-switch__btn ${
                      posterMode === 'svg' ? 'poster-source-switch__btn--active' : ''
                    }`.trim()}
                    aria-pressed={posterMode === 'svg'}
                    onClick={() => setPosterMode('svg')}
                  >
                    オリジナルSVG
                  </button>
                </div>
              )}
            </div>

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

          <section
            className="detail-svg-studio"
            aria-label="オリジナル幾何学SVGポスター"
          >
            {canGenerateSvg ? (
              <div className="svg-studio-panel">
                <div className="svg-studio-panel__header">
                  <div>
                    <div className="detail-section-label">
                      オリジナル幾何学SVGポスター
                    </div>
                    <p className="svg-studio-panel__lead">
                      ★4以上の作品限定で、スイス・ミッドセンチュリー調のミニマル2:3幾何学ポスターを AI 生成します。
                    </p>
                  </div>
                  {hasSvgFileId && (
                    <span className="editorial-chip editorial-chip--ink">
                      保存済み
                    </span>
                  )}
                </div>

                <div className="svg-studio-panel__controls">
                  <label htmlFor="input-svg-motif" className="sr-only">
                    モチーフヒント（任意）
                  </label>
                  <input
                    id="input-svg-motif"
                    type="text"
                    maxLength={200}
                    className="text-input svg-studio-panel__input"
                    placeholder="モチーフ指定（任意・例：砂漠の赤い太陽と地平線、木漏れ日と窓枠）"
                    value={motifPrompt}
                    disabled={isAnyBusy || isOfflineLive}
                    onChange={(e) => setMotifPrompt(e.target.value)}
                  />

                  <div className="svg-studio-panel__actions">
                    <button
                      id="btn-generate-svg-poster"
                      type="button"
                      className={
                        hasSvgFileId ? 'btn btn--secondary btn--compact' : 'btn btn--primary btn--compact'
                      }
                      disabled={isAnyBusy || isOfflineLive}
                      onClick={() => void handleGenerateSvgPoster()}
                    >
                      <span>
                        {svgGenTimer.isRunning
                          ? 'SVG生成中...'
                          : hasSvgFileId
                            ? '再生成'
                            : 'SVGポスターを生成'}
                      </span>
                      {svgGenTimer.isRunning && (
                        <span className="elapsed-badge" aria-live="polite">
                          {svgGenTimer.formattedElapsed}
                        </span>
                      )}
                    </button>

                    {cachedSvgMarkup && (
                      <button
                        id="btn-download-svg-poster"
                        type="button"
                        className="btn btn--secondary btn--compact"
                        disabled={isAnyBusy}
                        onClick={handleDownloadSvg}
                      >
                        SVGを保存（ダウンロード）
                      </button>
                    )}

                    {hasSvgFileId && (
                      <button
                        id="btn-request-delete-svg-poster"
                        type="button"
                        className="btn btn--ghost btn--danger-text btn--compact"
                        disabled={isAnyBusy || confirmingSvgDelete || isOfflineLive}
                        onClick={() => {
                          setSvgError(null);
                          setSvgNotice(null);
                          setConfirmingSvgDelete(true);
                        }}
                      >
                        削除
                      </button>
                    )}
                  </div>
                </div>

                {isOfflineLive && (
                  <p className="field-hint">
                    オフライン閲覧中のため、SVG ポスターの生成・再生成・削除はオンライン復帰後に利用できます。
                  </p>
                )}

                {svgNotice && (
                  <div className="inline-feedback inline-feedback--ok" role="status">
                    {svgNotice}
                  </div>
                )}

                {svgError && (
                  <div className="inline-feedback inline-feedback--error" role="alert">
                    {svgError}
                  </div>
                )}

                {confirmingSvgDelete && (
                  <div
                    className="confirm-strip confirm-strip--inline"
                    role="alertdialog"
                    aria-label="SVGポスター削除の確認"
                  >
                    <p className="confirm-strip__text">
                      この作品のオリジナル SVG ポスターを削除しますか？（Google Drive 上のファイルもゴミ箱へ移動します）
                    </p>
                    <div className="confirm-strip__actions">
                      <button
                        id="btn-confirm-delete-svg-poster"
                        type="button"
                        className="btn btn--danger btn--compact"
                        disabled={svgDeleteTimer.isRunning}
                        onClick={() => void handleConfirmDeleteSvgPoster()}
                      >
                        <span>{svgDeleteTimer.isRunning ? '削除中...' : '削除する'}</span>
                        {svgDeleteTimer.isRunning && (
                          <span className="elapsed-badge">
                            {svgDeleteTimer.formattedElapsed}
                          </span>
                        )}
                      </button>
                      <button
                        id="btn-cancel-delete-svg-poster"
                        type="button"
                        className="btn btn--secondary btn--compact"
                        disabled={svgDeleteTimer.isRunning}
                        onClick={() => setConfirmingSvgDelete(false)}
                      >
                        キャンセル
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="svg-studio-guard-note">
                ★4以上の作品でミニマルSVGポスターを生成できます
              </p>
            )}
          </section>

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
            disabled={isAnyBusy || confirmingDelete}
            onClick={() => setConfirmingDelete(true)}
          >
            削除
          </button>
          <div className="modal-footer__right">
            <button
              id="btn-footer-close-detail"
              type="button"
              className="btn btn--secondary"
              disabled={isAnyBusy}
              onClick={onClose}
            >
              閉じる
            </button>
            <button
              id="btn-edit-from-detail"
              type="button"
              className="btn btn--primary"
              disabled={isAnyBusy}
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
