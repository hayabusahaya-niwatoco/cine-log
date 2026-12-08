import { useMemo, useState } from 'react';
import { GasClientError } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import { useCineLogStore } from '../state/CineLogContext';
import type { Movie } from '../types/models';
import {
  getCardReviewPreview,
  isUnknownWatchedDate
} from '../types/models';
import {
  extractWatchedYear,
  formatReleaseYear,
  formatWatchedDateLabel,
  getCurrentJstYear,
  splitTagTokens
} from '../utils/urlSafety';
import { MovieDetailModal } from './MovieDetailModal';
import { MovieFormModal } from './MovieFormModal';
import { PosterImage } from './PosterImage';
import { StarRatingDisplay } from './StarRating';

type ViewMode = 'editorial' | 'poster';
type MethodFilter = 'all' | '映画館' | 'IMAX' | '配信' | 'その他';
type SortMode = 'watched_desc' | 'rating_desc' | 'release_desc';

const UNKNOWN_YEAR_BUCKET = '__unknown__';

interface LogsViewProps {
  onOpenSettings: () => void;
  onEnableDemoMode: () => void;
}

function matchesRatingFilter(ratingStr: string, filterVal: string): boolean {
  if (filterVal === 'all') {
    return true;
  }
  const num = Number.parseFloat(ratingStr.trim());
  if (Number.isNaN(num)) {
    return false;
  }
  const target = Number.parseInt(filterVal, 10);
  return Math.floor(num) === target;
}

function matchesMethodFilter(movie: Movie, filterVal: MethodFilter): boolean {
  if (filterVal === 'all') {
    return true;
  }
  if (filterVal === 'IMAX') {
    const tags = splitTagTokens(movie.format_tags).map((t) => t.toUpperCase());
    return (
      tags.some((t) => t.includes('IMAX')) ||
      movie.watch_method.toUpperCase().includes('IMAX')
    );
  }
  if (filterVal === '映画館' || filterVal === '配信') {
    return movie.watch_method.trim() === filterVal;
  }
  // 'その他' matches anything non-empty other than 映画館 / 配信 (or explicit 'その他')
  const method = movie.watch_method.trim();
  return method !== '' && method !== '映画館' && method !== '配信';
}

function compareMovies(a: Movie, b: Movie, sortMode: SortMode): number {
  if (sortMode === 'rating_desc') {
    const ra = Number.parseFloat(a.rating) || 0;
    const rb = Number.parseFloat(b.rating) || 0;
    if (rb !== ra) {
      return rb - ra;
    }
  } else if (sortMode === 'release_desc') {
    const ya = formatReleaseYear(a.release_date);
    const yb = formatReleaseYear(b.release_date);
    if (yb !== ya) {
      return yb.localeCompare(ya);
    }
  }

  const aUnknown = isUnknownWatchedDate(a.watched_date);
  const bUnknown = isUnknownWatchedDate(b.watched_date);
  if (aUnknown !== bUnknown) {
    return aUnknown ? 1 : -1;
  }
  if (!aUnknown && !bUnknown && a.watched_date !== b.watched_date) {
    return b.watched_date.localeCompare(a.watched_date);
  }
  return (b.updated_at || '').localeCompare(a.updated_at || '');
}

/**
 * Goodpatch Practical Editorial UI — `ログ` (Logs) Tab.
 */
export function LogsView({ onOpenSettings, onEnableDemoMode }: LogsViewProps) {
  const {
    settings,
    isReadyToUse,
    movies,
    svgPosters,
    isSyncing,
    syncElapsedFormatted,
    syncError,
    dismissSyncError,
    refreshAll,
    saveMovie,
    removeMovie,
    syncGmailTickets
  } = useCineLogStore();

  const [keyword, setKeyword] = useState('');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [ratingFilter, setRatingFilter] = useState<string>('all');
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('watched_desc');
  const [viewMode, setViewMode] = useState<ViewMode>('editorial');

  const [selectedMovieId, setSelectedMovieId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);

  const [confirmSkipInboxId, setConfirmSkipInboxId] = useState<string | null>(null);
  const [triageNotice, setTriageNotice] = useState<string | null>(null);
  const [triageError, setTriageError] = useState<string | null>(null);

  const gmailSyncTimer = useElapsedTimer();
  const skipDeleteTimer = useElapsedTimer();

  const inboxMovies = useMemo(
    () =>
      movies
        .filter((m) => m.status === 'inbox')
        .sort((a, b) => compareMovies(a, b, 'watched_desc')),
    [movies]
  );

  const loggedMovies = useMemo(
    () => movies.filter((m) => m.status !== 'inbox'),
    [movies]
  );

  async function handleSyncGmail() {
    setTriageError(null);
    setTriageNotice(null);
    try {
      const res = await gmailSyncTimer.runWithTimer(() => syncGmailTickets());
      if (res.added > 0) {
        setTriageNotice(
          `Gmail 取込完了: 新規 ${res.added} 件を鑑賞直後トリアージに追加しました（既処理スキップ ${res.skipped} 件）。`
        );
      } else {
        setTriageNotice(
          `Gmail 取込完了: 新しい映画チケットメールはありませんでした（走査 ${res.scanned} 件 / 既処理スキップ ${res.skipped} 件）。`
        );
      }
    } catch (err) {
      setTriageError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gmail チケット取込中にエラーが発生しました。'
      );
    }
  }

  async function handleConfirmSkipInbox(movie: Movie) {
    setTriageError(null);
    try {
      await skipDeleteTimer.runWithTimer(() => removeMovie(movie.id));
      setConfirmSkipInboxId(null);
      setTriageNotice(`「${movie.title}」をトリアージからスキップ削除しました。`);
    } catch (err) {
      setTriageError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'スキップ削除中にエラーが発生しました。'
      );
    }
  }

  const currentYear = getCurrentJstYear();

  const summaryStats = useMemo(() => {
    let thisYearCount = 0;
    let fiveStarCount = 0;

    for (const m of loggedMovies) {
      const y = extractWatchedYear(m.watched_date);
      if (y === currentYear) {
        thisYearCount += 1;
      }
      const score = Number.parseFloat(m.rating);
      if (!Number.isNaN(score) && score >= 5) {
        fiveStarCount += 1;
      }
    }

    return {
      totalCount: loggedMovies.length,
      thisYearCount,
      fiveStarCount
    };
  }, [currentYear, loggedMovies]);

  const yearBuckets = useMemo(() => {
    const countsByYear = new Map<string, number>();
    let unknownCount = 0;

    for (const m of loggedMovies) {
      const y = extractWatchedYear(m.watched_date);
      if (!y) {
        unknownCount += 1;
      } else {
        countsByYear.set(y, (countsByYear.get(y) ?? 0) + 1);
      }
    }

    const sortedYears = Array.from(countsByYear.entries()).sort((a, b) =>
      b[0].localeCompare(a[0])
    );

    return {
      years: sortedYears,
      unknownCount
    };
  }, [loggedMovies]);

  const filteredMovies = useMemo(() => {
    const q = keyword.trim().toLowerCase();

    return loggedMovies
      .filter((movie) => {
        if (yearFilter !== 'all') {
          if (yearFilter === UNKNOWN_YEAR_BUCKET) {
            if (!isUnknownWatchedDate(movie.watched_date)) {
              return false;
            }
          } else if (extractWatchedYear(movie.watched_date) !== yearFilter) {
            return false;
          }
        }

        if (!matchesRatingFilter(movie.rating, ratingFilter)) {
          return false;
        }

        if (!matchesMethodFilter(movie, methodFilter)) {
          return false;
        }

        if (q) {
          const haystack = [
            movie.title,
            movie.original_title,
            movie.director,
            movie.cast,
            movie.one_liner,
            movie.memo,
            movie.venue_or_service,
            movie.genres,
            movie.mood_tags,
            movie.format_tags
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => compareMovies(a, b, sortMode));
  }, [keyword, loggedMovies, methodFilter, ratingFilter, sortMode, yearFilter]);

  const selectedMovie = useMemo(
    () =>
      selectedMovieId
        ? loggedMovies.find((m) => m.id === selectedMovieId) ?? null
        : null,
    [loggedMovies, selectedMovieId]
  );

  const hasActiveFilters =
    keyword.trim() !== '' ||
    yearFilter !== 'all' ||
    ratingFilter !== 'all' ||
    methodFilter !== 'all';

  function resetFilters() {
    setKeyword('');
    setYearFilter('all');
    setRatingFilter('all');
    setMethodFilter('all');
  }

  return (
    <section aria-labelledby="heading-logs" className="editorial-page">
      {/* Typography-Driven Editorial Summary Band */}
      <header className="archive-masthead">
        <div className="archive-masthead__top">
          <div>
            <div className="page-header__eyebrow">
              <span className="accent-dot" aria-hidden="true" />
              <span>VIEWING ARCHIVE</span>
            </div>
            <h1 id="heading-logs" className="page-header__title">
              鑑賞ログ
            </h1>
          </div>

          <div className="archive-masthead__actions">
            {isReadyToUse && (
              <>
                <button
                  id="btn-sync-gmail-tickets"
                  type="button"
                  className="btn btn--secondary"
                  disabled={gmailSyncTimer.isRunning || isSyncing}
                  onClick={() => void handleSyncGmail()}
                >
                  <span>{gmailSyncTimer.isRunning ? 'Gmail取込中...' : 'Gmail取込'}</span>
                  {gmailSyncTimer.isRunning && (
                    <span className="elapsed-badge" aria-live="polite">
                      {gmailSyncTimer.formattedElapsed}
                    </span>
                  )}
                </button>
                <button
                  id="btn-sync-logs"
                  type="button"
                  className="btn btn--secondary"
                  disabled={isSyncing}
                  onClick={() => void refreshAll()}
                >
                  <span>{isSyncing ? '同期中...' : '同期'}</span>
                  {isSyncing && (
                    <span className="elapsed-badge" aria-live="polite">
                      {syncElapsedFormatted}
                    </span>
                  )}
                </button>
              </>
            )}
            <button
              id="btn-open-create-movie"
              type="button"
              className="btn btn--primary"
              disabled={!isReadyToUse}
              onClick={() => setIsCreating(true)}
            >
              ＋ 映画を記録する
            </button>
          </div>
        </div>

        <dl className="editorial-summary-band" aria-label="鑑賞サマリ">
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">通算鑑賞</dt>
            <dd className="editorial-summary-band__figure">
              {summaryStats.totalCount}
              <span className="editorial-summary-band__unit">本</span>
            </dd>
          </div>
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">{currentYear}年 鑑賞</dt>
            <dd className="editorial-summary-band__figure">
              {summaryStats.thisYearCount}
              <span className="editorial-summary-band__unit">本</span>
            </dd>
          </div>
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">★5 評価</dt>
            <dd className="editorial-summary-band__figure">
              {summaryStats.fiveStarCount}
              <span className="editorial-summary-band__unit">本</span>
            </dd>
          </div>
          {inboxMovies.length > 0 && (
            <div className="editorial-summary-band__item">
              <dt className="editorial-summary-band__label">要確認トリアージ</dt>
              <dd className="editorial-summary-band__figure">
                {inboxMovies.length}
                <span className="editorial-summary-band__unit">件</span>
              </dd>
            </div>
          )}
        </dl>
      </header>

      {syncError && (
        <div className="inline-feedback inline-feedback--error" role="alert">
          <div className="feedback-row">
            <span>
              <strong>同期エラー:</strong> {syncError}
            </span>
            <button
              id="btn-dismiss-logs-sync-error"
              type="button"
              className="tmdb-box__text-btn"
              onClick={dismissSyncError}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {triageError && (
        <div className="inline-feedback inline-feedback--error" role="alert">
          <div className="feedback-row">
            <span>
              <strong>Gmail 取込 / トリアージエラー:</strong> {triageError}
            </span>
            <button
              id="btn-dismiss-triage-error"
              type="button"
              className="tmdb-box__text-btn"
              onClick={() => setTriageError(null)}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {triageNotice && (
        <div className="inline-feedback inline-feedback--ok" role="status">
          <div className="feedback-row">
            <span>{triageNotice}</span>
            <button
              id="btn-dismiss-triage-notice"
              type="button"
              className="tmdb-box__text-btn"
              onClick={() => setTriageNotice(null)}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {!isReadyToUse && movies.length === 0 ? (
        <article className="editorial-card">
          <div className="editorial-card__header">
            <h2 className="editorial-card__title">バックエンド未接続</h2>
            <span className="editorial-card__meta">SETUP REQUIRED</span>
          </div>
          <p className="field-hint">
            GAS Web API の接続設定を行うか、バックエンド不要の <strong>Demo モード</strong> を有効にすると、鑑賞ログの閲覧・TMDb 検索・2層レビュー記録をすぐに試せます。
          </p>
          <div className="placeholder-actions">
            <button
              id="btn-logs-goto-settings"
              type="button"
              className="btn btn--primary"
              onClick={onOpenSettings}
            >
              GAS 接続を設定する
            </button>
            <button
              id="btn-logs-enable-demo"
              type="button"
              className="btn btn--secondary"
              onClick={onEnableDemoMode}
            >
              Demo モードで試す
            </button>
          </div>
        </article>
      ) : (
        <>
          {inboxMovies.length > 0 && (
            <section
              className="triage-tray"
              aria-labelledby="heading-triage-tray"
            >
              <header className="triage-tray__header">
                <div>
                  <div className="triage-tray__eyebrow">
                    <span className="accent-dot" aria-hidden="true" />
                    <span>POST-THEATER TRIAGE</span>
                  </div>
                  <h2 id="heading-triage-tray" className="triage-tray__title">
                    鑑賞直後トリアージ（要確認 {inboxMovies.length}件）
                  </h2>
                </div>
                <span className="triage-tray__hint">
                  Gmail チケットから自動取込された候補です。評価と感想を添えて確定できます。
                </span>
              </header>

              <div className="triage-tray__grid">
                {inboxMovies.map((item) => {
                  const formatChips = splitTagTokens(item.format_tags);
                  const isConfirmingSkip = confirmSkipInboxId === item.id;

                  return (
                    <article key={item.id} className="triage-card">
                      <div className="triage-card__body">
                        <div className="movie-meta-strip">
                          <span className="editorial-chip">Gmail取込</span>
                          <span className="movie-meta-date">
                            {formatWatchedDateLabel(item.watched_date)}
                          </span>
                          {item.venue_or_service && (
                            <span className="movie-meta-venue">
                              {item.venue_or_service}
                            </span>
                          )}
                          {formatChips.map((chip) => (
                            <span
                              key={chip}
                              className="editorial-chip editorial-chip--ink"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>

                        <h3 className="triage-card__title">{item.title}</h3>
                      </div>

                      {isConfirmingSkip ? (
                        <div
                          className="confirm-strip confirm-strip--inline"
                          role="alertdialog"
                          aria-label="トリアージ削除確認"
                        >
                          <span className="confirm-strip__text">
                            「{item.title}」をログに残さずスキップ削除しますか？
                          </span>
                          <div className="confirm-strip__actions">
                            <button
                              id={`btn-confirm-skip-inbox-${item.id}`}
                              type="button"
                              className="btn btn--danger btn--compact"
                              disabled={skipDeleteTimer.isRunning}
                              onClick={() => void handleConfirmSkipInbox(item)}
                            >
                              <span>
                                {skipDeleteTimer.isRunning ? '削除中...' : 'スキップ削除する'}
                              </span>
                              {skipDeleteTimer.isRunning && (
                                <span className="elapsed-badge">
                                  {skipDeleteTimer.formattedElapsed}
                                </span>
                              )}
                            </button>
                            <button
                              id={`btn-cancel-skip-inbox-${item.id}`}
                              type="button"
                              className="btn btn--secondary btn--compact"
                              disabled={skipDeleteTimer.isRunning}
                              onClick={() => setConfirmSkipInboxId(null)}
                            >
                              キャンセル
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="triage-card__actions">
                          <button
                            id={`btn-triage-confirm-${item.id}`}
                            type="button"
                            className="btn btn--secondary triage-card__confirm-btn"
                            onClick={() => {
                              setTriageNotice(null);
                              setTriageError(null);
                              setConfirmSkipInboxId(null);
                              setEditingMovie(item);
                            }}
                          >
                            感想を書いて確定
                          </button>
                          <button
                            id={`btn-triage-skip-${item.id}`}
                            type="button"
                            className="btn btn--ghost btn--danger-text"
                            onClick={() => setConfirmSkipInboxId(item.id)}
                          >
                            スキップ削除
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          <div className="archive-workspace">
            {/* Desktop Sticky Left Index/Filter Rail (~240px) */}
            <aside className="archive-rail" aria-label="検索・アーカイブ絞り込み">
            <div className="archive-rail__block">
              <label htmlFor="desktop-logs-search" className="archive-rail__heading">
                SEARCH
              </label>
              <input
                id="desktop-logs-search"
                type="search"
                className="text-input text-input--compact"
                placeholder="作品名・監督・感想..."
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>

            <div className="archive-rail__block">
              <div className="archive-rail__heading">VIEW MODE</div>
              <div className="view-mode-switch" role="group" aria-label="表示モード切替">
                <button
                  id="desktop-view-editorial"
                  type="button"
                  aria-pressed={viewMode === 'editorial'}
                  className={`view-mode-switch__btn ${
                    viewMode === 'editorial' ? 'view-mode-switch__btn--active' : ''
                  }`.trim()}
                  onClick={() => setViewMode('editorial')}
                >
                  エディトリアル
                </button>
                <button
                  id="desktop-view-poster"
                  type="button"
                  aria-pressed={viewMode === 'poster'}
                  className={`view-mode-switch__btn ${
                    viewMode === 'poster' ? 'view-mode-switch__btn--active' : ''
                  }`.trim()}
                  onClick={() => setViewMode('poster')}
                >
                  ポスター
                </button>
              </div>
            </div>

            <div className="archive-rail__block">
              <div className="archive-rail__heading">YEAR ARCHIVE</div>
              <ul className="rail-index-list">
                <li>
                  <button
                    id="rail-year-all"
                    type="button"
                    className={`rail-index-btn ${
                      yearFilter === 'all' ? 'rail-index-btn--active' : ''
                    }`.trim()}
                    onClick={() => setYearFilter('all')}
                  >
                    <span className="rail-index-btn__label">
                      {yearFilter === 'all' && (
                        <span className="accent-dot" aria-hidden="true" />
                      )}
                      <span>すべて</span>
                    </span>
                    <span className="rail-index-btn__count">
                      {loggedMovies.length}
                    </span>
                  </button>
                </li>
                {yearBuckets.years.map(([year, count]) => {
                  const active = yearFilter === year;
                  return (
                    <li key={year}>
                      <button
                        id={`rail-year-${year}`}
                        type="button"
                        className={`rail-index-btn ${
                          active ? 'rail-index-btn--active' : ''
                        }`.trim()}
                        onClick={() => setYearFilter(active ? 'all' : year)}
                      >
                        <span className="rail-index-btn__label">
                          {active && (
                            <span className="accent-dot" aria-hidden="true" />
                          )}
                          <span>{year}年</span>
                        </span>
                        <span className="rail-index-btn__count">{count}</span>
                      </button>
                    </li>
                  );
                })}
                {yearBuckets.unknownCount > 0 && (
                  <li>
                    <button
                      id="rail-year-unknown"
                      type="button"
                      className={`rail-index-btn ${
                        yearFilter === UNKNOWN_YEAR_BUCKET
                          ? 'rail-index-btn--active'
                          : ''
                      }`.trim()}
                      onClick={() =>
                        setYearFilter(
                          yearFilter === UNKNOWN_YEAR_BUCKET
                            ? 'all'
                            : UNKNOWN_YEAR_BUCKET
                        )
                      }
                    >
                      <span className="rail-index-btn__label">
                        {yearFilter === UNKNOWN_YEAR_BUCKET && (
                          <span className="accent-dot" aria-hidden="true" />
                        )}
                        <span>日付不明</span>
                      </span>
                      <span className="rail-index-btn__count">
                        {yearBuckets.unknownCount}
                      </span>
                    </button>
                  </li>
                )}
              </ul>
            </div>

            <div className="archive-rail__block">
              <div className="archive-rail__heading">RATING</div>
              <div className="rail-chip-wrap">
                {(['all', '5', '4', '3', '2', '1'] as const).map((r) => {
                  const active = ratingFilter === r;
                  return (
                    <button
                      key={r}
                      id={`rail-rating-${r}`}
                      type="button"
                      aria-pressed={active}
                      className={`chip-toggle chip-toggle--sm ${
                        active ? 'chip-toggle--active' : ''
                      }`.trim()}
                      onClick={() => setRatingFilter(active && r !== 'all' ? 'all' : r)}
                    >
                      {r === 'all' ? 'すべて' : `★${r}`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="archive-rail__block">
              <div className="archive-rail__heading">FORMAT &amp; VENUE</div>
              <div className="rail-chip-wrap">
                {(['all', '映画館', 'IMAX', '配信', 'その他'] as const).map((m) => {
                  const active = methodFilter === m;
                  return (
                    <button
                      key={m}
                      id={`rail-method-${m}`}
                      type="button"
                      aria-pressed={active}
                      className={`chip-toggle chip-toggle--sm ${
                        active ? 'chip-toggle--active' : ''
                      }`.trim()}
                      onClick={() =>
                        setMethodFilter(active && m !== 'all' ? 'all' : m)
                      }
                    >
                      {m === 'all' ? 'すべて' : m}
                    </button>
                  );
                })}
              </div>
            </div>

            {hasActiveFilters && (
              <button
                id="btn-rail-reset-filters"
                type="button"
                className="rail-reset-btn"
                onClick={resetFilters}
              >
                絞り込みをクリア
              </button>
            )}
          </aside>

          {/* Main Content Column */}
          <div className="archive-content">
            {/* Mobile Compact Search & Filter Bar (Pixel 7a friendly, >= 44px targets) */}
            <div className="mobile-filter-bar" aria-label="モバイル検索・絞り込み">
              <div className="mobile-filter-bar__top">
                <input
                  id="mobile-logs-search"
                  type="search"
                  className="text-input mobile-filter-bar__search"
                  placeholder="作品名・監督・感想を検索..."
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
                <div className="view-mode-switch" role="group" aria-label="表示切替">
                  <button
                    id="mobile-view-editorial"
                    type="button"
                    aria-pressed={viewMode === 'editorial'}
                    className={`view-mode-switch__btn ${
                      viewMode === 'editorial' ? 'view-mode-switch__btn--active' : ''
                    }`.trim()}
                    onClick={() => setViewMode('editorial')}
                  >
                    一覧
                  </button>
                  <button
                    id="mobile-view-poster"
                    type="button"
                    aria-pressed={viewMode === 'poster'}
                    className={`view-mode-switch__btn ${
                      viewMode === 'poster' ? 'view-mode-switch__btn--active' : ''
                    }`.trim()}
                    onClick={() => setViewMode('poster')}
                  >
                    ポスター
                  </button>
                </div>
              </div>

              <div className="mobile-filter-bar__selects">
                <select
                  id="mobile-select-year"
                  aria-label="鑑賞年で絞り込む"
                  className="text-input mobile-filter-select"
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value)}
                >
                  <option value="all">鑑賞年: すべて ({loggedMovies.length})</option>
                  {yearBuckets.years.map(([year, count]) => (
                    <option key={year} value={year}>
                      {year}年 ({count})
                    </option>
                  ))}
                  {yearBuckets.unknownCount > 0 && (
                    <option value={UNKNOWN_YEAR_BUCKET}>
                      日付不明 ({yearBuckets.unknownCount})
                    </option>
                  )}
                </select>

                <select
                  id="mobile-select-rating"
                  aria-label="評価で絞り込む"
                  className="text-input mobile-filter-select"
                  value={ratingFilter}
                  onChange={(e) => setRatingFilter(e.target.value)}
                >
                  <option value="all">評価: すべて</option>
                  <option value="5">★5 のみ</option>
                  <option value="4">★4 のみ</option>
                  <option value="3">★3 のみ</option>
                  <option value="2">★2 のみ</option>
                  <option value="1">★1 のみ</option>
                </select>

                <select
                  id="mobile-select-method"
                  aria-label="鑑賞方法で絞り込む"
                  className="text-input mobile-filter-select"
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value as MethodFilter)}
                >
                  <option value="all">形式: すべて</option>
                  <option value="映画館">映画館</option>
                  <option value="IMAX">IMAX</option>
                  <option value="配信">配信</option>
                  <option value="その他">その他</option>
                </select>
              </div>
            </div>

            {/* Result Count & Sort Strip */}
            <div className="content-toolbar">
              <div className="content-toolbar__count">
                <span>
                  {hasActiveFilters
                    ? `${filteredMovies.length} / ${loggedMovies.length} 本を表示`
                    : `全 ${loggedMovies.length} 本`}
                </span>
                {hasActiveFilters && (
                  <button
                    id="btn-toolbar-reset-filters"
                    type="button"
                    className="tmdb-box__text-btn"
                    onClick={resetFilters}
                  >
                    解除
                  </button>
                )}
              </div>

              <div className="content-toolbar__sort">
                <label htmlFor="logs-sort-select" className="sr-only">
                  並び順
                </label>
                <select
                  id="logs-sort-select"
                  className="sort-select"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                >
                  <option value="watched_desc">鑑賞日（新しい順）</option>
                  <option value="rating_desc">評価（高い順）</option>
                  <option value="release_desc">公開年（新しい順）</option>
                </select>
              </div>
            </div>

            {filteredMovies.length === 0 ? (
              <article className="editorial-card empty-state-card">
                <h2 className="editorial-card__title">
                  {loggedMovies.length === 0
                    ? 'まだ鑑賞ログがありません'
                    : '条件に一致する作品がありません'}
                </h2>
                <p className="field-hint" style={{ marginTop: '8px' }}>
                  {loggedMovies.length === 0
                    ? '右上の「＋ 映画を記録する」から最初の1本を記録してみましょう。'
                    : '検索キーワードや年・評価フィルタを変更してみてください。'}
                </p>
                {hasActiveFilters && (
                  <div className="placeholder-actions">
                    <button
                      id="btn-empty-reset-filters"
                      type="button"
                      className="btn btn--secondary"
                      onClick={resetFilters}
                    >
                      すべてのフィルタを解除
                    </button>
                  </div>
                )}
              </article>
            ) : viewMode === 'editorial' ? (
              <div className="movie-editorial-list">
                {filteredMovies.map((movie) => {
                  const previewText = getCardReviewPreview(
                    movie.one_liner,
                    movie.memo
                  );
                  const isFallbackMemo =
                    !movie.one_liner.trim() && Boolean(previewText);
                  const formatChips = splitTagTokens(movie.format_tags);
                  const releaseYear = formatReleaseYear(movie.release_date);
                  const subMetaParts = [
                    movie.director,
                    releaseYear ? `${releaseYear}` : '',
                    movie.runtime_min ? `${movie.runtime_min}分` : ''
                  ].filter(Boolean);

                  return (
                    <article key={movie.id} className="movie-editorial-card">
                      <button
                        id={`movie-card-${movie.id}`}
                        type="button"
                        className="movie-editorial-card__hit"
                        onClick={() => setSelectedMovieId(movie.id)}
                      >
                        <PosterImage
                          posterUrl={movie.poster_url}
                          title={movie.title}
                          releaseDate={movie.release_date}
                          svgMarkup={
                            movie.svg_poster_file_id
                              ? svgPosters[movie.svg_poster_file_id] ?? null
                              : null
                          }
                          className="movie-editorial-card__poster"
                        />

                        <div className="movie-editorial-card__content">
                          <div className="movie-meta-strip">
                            <span className="movie-meta-date">
                              {formatWatchedDateLabel(movie.watched_date)}
                            </span>
                            {movie.watch_method && (
                              <span className="editorial-chip">
                                {movie.watch_method}
                              </span>
                            )}
                            {formatChips.map((chip) => (
                              <span
                                key={chip}
                                className="editorial-chip editorial-chip--ink"
                              >
                                {chip}
                              </span>
                            ))}
                            {movie.venue_or_service && (
                              <span className="movie-meta-venue">
                                {movie.venue_or_service}
                              </span>
                            )}
                            {movie.year_best_rank && (
                              <span className="editorial-chip editorial-chip--rank">
                                BEST #{movie.year_best_rank}
                              </span>
                            )}
                          </div>

                          <div className="movie-editorial-card__heading">
                            <h2 className="movie-editorial-card__title">
                              {movie.title}
                            </h2>
                            {movie.original_title &&
                              movie.original_title !== movie.title && (
                                <span className="movie-editorial-card__orig">
                                  {movie.original_title}
                                </span>
                              )}
                          </div>

                          {subMetaParts.length > 0 && (
                            <div className="movie-editorial-card__submeta">
                              {subMetaParts.join(' · ')}
                            </div>
                          )}

                          <div className="movie-editorial-card__rating">
                            <StarRatingDisplay rating={movie.rating} />
                          </div>

                          {previewText && (
                            <p
                              className={`movie-editorial-card__quote ${
                                isFallbackMemo
                                  ? 'movie-editorial-card__quote--memo'
                                  : ''
                              }`.trim()}
                            >
                              {previewText}
                            </p>
                          )}
                        </div>
                      </button>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="poster-grid" role="list">
                {filteredMovies.map((movie) => (
                  <div key={movie.id} className="poster-grid__cell" role="listitem">
                    <button
                      id={`poster-card-${movie.id}`}
                      type="button"
                      className="poster-grid__btn"
                      onClick={() => setSelectedMovieId(movie.id)}
                    >
                      <PosterImage
                        posterUrl={movie.poster_url}
                        title={movie.title}
                        releaseDate={movie.release_date}
                        svgMarkup={
                          movie.svg_poster_file_id
                            ? svgPosters[movie.svg_poster_file_id] ?? null
                            : null
                        }
                        className="poster-grid__poster"
                      />
                      <div className="poster-grid__caption">
                        <div className="poster-grid__title">{movie.title}</div>
                        <div className="poster-grid__meta">
                          <StarRatingDisplay rating={movie.rating} />
                        </div>
                      </div>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
        </>
      )}

      {selectedMovie && (
        <MovieDetailModal
          movie={selectedMovie}
          onClose={() => setSelectedMovieId(null)}
          onEdit={(target) => {
            setSelectedMovieId(null);
            setEditingMovie(target);
          }}
          onDelete={removeMovie}
        />
      )}

      {(isCreating || editingMovie) && (
        <MovieFormModal
          settings={settings}
          existingMovie={editingMovie}
          onClose={() => {
            setIsCreating(false);
            setEditingMovie(null);
          }}
          onSaveMovie={async (payload) => {
            const wasInbox = editingMovie?.status === 'inbox';
            const saved = await saveMovie(payload);
            if (wasInbox) {
              setTriageNotice(`「${saved.title}」を鑑賞ログとして確定しました。`);
            }
            return saved;
          }}
        />
      )}
    </section>
  );
}
