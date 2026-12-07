import { useEffect, useMemo, useState } from 'react';
import { GasClientError } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import { useCineLogStore } from '../state/CineLogContext';
import type { BatchRankUpdateItem, Movie } from '../types/models';
import {
  getCardReviewPreview,
  isUnknownWatchedDate
} from '../types/models';
import {
  extractWatchedMonth,
  extractWatchedYear,
  formatCheckedAtLabel,
  formatWatchedDateLabel,
  splitTagTokens
} from '../utils/urlSafety';
import { PosterImage } from './PosterImage';
import { StarRatingDisplay } from './StarRating';

interface StatsViewProps {
  onOpenSettings: () => void;
  onEnableDemoMode: () => void;
}

const MAX_ANNUAL_BEST = 10;
const PLAIN_AUDIO_SUBTITLE_TAGS = new Set(['字幕', '吹替', '吹き替え']);

function parseRankInt(rankStr: string): number | null {
  const trimmed = rankStr.trim();
  if (!/^(?:[1-9]|10)$/.test(trimmed)) {
    return null;
  }
  return Number.parseInt(trimmed, 10);
}

function isSpecialFormatTag(tag: string): boolean {
  const cleaned = tag.trim();
  if (!cleaned) return false;
  return !PLAIN_AUDIO_SUBTITLE_TAGS.has(cleaned);
}

function isSpecialFormatMovie(movie: Movie): boolean {
  const tags = splitTagTokens(movie.format_tags);
  if (tags.some(isSpecialFormatTag)) {
    return true;
  }
  return /IMAX|Dolby|35mm|70mm/i.test(movie.watch_method);
}

function buildTopList(counts: Map<string, number>, limit = 6): Array<[string, number]> {
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);
}

/**
 * Goodpatch Practical Editorial UI — `統計` (Editorial Stats, Annual Best Top 10 & AI Profile) Tab (Step 3).
 * Zero external chart libraries — crisp pure CSS / minimal SVG visualizations.
 */
export function StatsView({
  onOpenSettings,
  onEnableDemoMode
}: StatsViewProps) {
  const {
    isReadyToUse,
    movies,
    svgPosters,
    viewingProfile,
    isSyncing,
    syncElapsedFormatted,
    syncError,
    dismissSyncError,
    refreshAll,
    aiViewingProfile,
    batchUpdateRanks
  } = useCineLogStore();

  const loggedMovies = useMemo(
    () => movies.filter((m) => m.status === 'logged'),
    [movies]
  );

  // Extract valid calendar years (strictly excluding empty and 1900-01-01)
  const { availableYears, unknownDateCount, countsByYear } = useMemo(() => {
    const map = new Map<string, number>();
    let unknown = 0;
    for (const m of loggedMovies) {
      const y = extractWatchedYear(m.watched_date);
      if (!y) {
        unknown += 1;
      } else {
        map.set(y, (map.get(y) ?? 0) + 1);
      }
    }
    const years = Array.from(map.keys()).sort((a, b) => b.localeCompare(a));
    return {
      availableYears: years,
      unknownDateCount: unknown,
      countsByYear: map
    };
  }, [loggedMovies]);

  const [selectedYear, setSelectedYear] = useState<string>(() => availableYears[0] ?? 'all');
  const [rankingYearOverride, setRankingYearOverride] = useState<string>('');

  // Keep selectedYear valid if dataset changes (e.g. demo reset or sync)
  useEffect(() => {
    if (selectedYear !== 'all' && availableYears.length > 0 && !availableYears.includes(selectedYear)) {
      setSelectedYear(availableYears[0]);
    }
  }, [availableYears, selectedYear]);

  // Ranking section targets selectedYear if specific year, otherwise latest available year (or override)
  const effectiveRankingYear = useMemo(() => {
    if (selectedYear !== 'all') {
      return selectedYear;
    }
    if (rankingYearOverride && availableYears.includes(rankingYearOverride)) {
      return rankingYearOverride;
    }
    return availableYears[0] ?? '';
  }, [availableYears, rankingYearOverride, selectedYear]);

  // Annual Best editor state
  const [isEditingRanks, setIsEditingRanks] = useState(false);
  const [draftRankIds, setDraftRankIds] = useState<string[]>([]);
  const [rankNotice, setRankNotice] = useState<string | null>(null);
  const [rankError, setRankError] = useState<string | null>(null);
  const rankSaveTimer = useElapsedTimer();

  // AI Viewing Profile state
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const profileTimer = useElapsedTimer();

  // Movies in active stats scope (yearly excludes unknown dates; all-time includes all logged)
  const scopedMovies = useMemo(() => {
    if (selectedYear === 'all') {
      return loggedMovies;
    }
    return loggedMovies.filter(
      (m) => !isUnknownWatchedDate(m.watched_date) && extractWatchedYear(m.watched_date) === selectedYear
    );
  }, [loggedMovies, selectedYear]);

  // Movies eligible for the active Annual Best ranking year
  const rankingYearMovies = useMemo(() => {
    if (!effectiveRankingYear) {
      return [];
    }
    return loggedMovies
      .filter(
        (m) =>
          !isUnknownWatchedDate(m.watched_date) &&
          extractWatchedYear(m.watched_date) === effectiveRankingYear
      )
      .sort((a, b) => {
        const ra = Number.parseFloat(a.rating) || 0;
        const rb = Number.parseFloat(b.rating) || 0;
        if (rb !== ra) return rb - ra;
        return b.watched_date.localeCompare(a.watched_date);
      });
  }, [effectiveRankingYear, loggedMovies]);

  const savedRankedMovies = useMemo(() => {
    return rankingYearMovies
      .filter((m) => parseRankInt(m.year_best_rank) !== null)
      .sort((a, b) => {
        const ra = parseRankInt(a.year_best_rank) ?? 99;
        const rb = parseRankInt(b.year_best_rank) ?? 99;
        if (ra !== rb) return ra - rb;
        return a.title.localeCompare(b.title);
      })
      .slice(0, MAX_ANNUAL_BEST);
  }, [rankingYearMovies]);

  const savedRankIds = useMemo(
    () => savedRankedMovies.map((m) => m.id),
    [savedRankedMovies]
  );

  // Exit edit mode if ranking year changes
  useEffect(() => {
    setIsEditingRanks(false);
    setDraftRankIds([]);
  }, [effectiveRankingYear]);

  const rankingMovieById = useMemo(
    () => new Map(rankingYearMovies.map((m) => [m.id, m])),
    [rankingYearMovies]
  );

  const hasUnsavedRankChanges = useMemo(() => {
    if (!isEditingRanks) return false;
    if (draftRankIds.length !== savedRankIds.length) return true;
    for (let i = 0; i < draftRankIds.length; i += 1) {
      if (draftRankIds[i] !== savedRankIds[i]) return true;
    }
    return false;
  }, [draftRankIds, isEditingRanks, savedRankIds]);

  function startEditingRanks() {
    setRankError(null);
    setRankNotice(null);
    setDraftRankIds(savedRankIds);
    setIsEditingRanks(true);
  }

  function cancelEditingRanks() {
    setRankError(null);
    setIsEditingRanks(false);
    setDraftRankIds([]);
  }

  function moveDraftRank(index: number, delta: -1 | 1) {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draftRankIds.length) return;
    setDraftRankIds((prev) => {
      const copy = prev.slice();
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  }

  function removeDraftRank(id: string) {
    setDraftRankIds((prev) => prev.filter((itemId) => itemId !== id));
  }

  function addDraftRank(id: string) {
    setDraftRankIds((prev) => {
      if (prev.includes(id) || prev.length >= MAX_ANNUAL_BEST) {
        return prev;
      }
      return [...prev, id];
    });
  }

  async function handleSaveRanks() {
    setRankError(null);
    setRankNotice(null);

    const updates: BatchRankUpdateItem[] = [];
    const nextRankMap = new Map<string, string>();
    draftRankIds.forEach((id, idx) => {
      nextRankMap.set(id, String(idx + 1));
    });

    for (const movie of rankingYearMovies) {
      const currentRank = parseRankInt(movie.year_best_rank);
      const currentStr = currentRank !== null ? String(currentRank) : '';
      const nextStr = nextRankMap.get(movie.id) ?? '';
      if (currentStr !== nextStr) {
        updates.push({ id: movie.id, year_best_rank: nextStr });
      }
    }

    if (updates.length === 0) {
      setIsEditingRanks(false);
      return;
    }

    try {
      await rankSaveTimer.runWithTimer(() => batchUpdateRanks(updates));
      setIsEditingRanks(false);
      setRankNotice(`${effectiveRankingYear}年の年間ベスト順位を保存しました。`);
    } catch (err) {
      setRankError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : '順位の保存中にエラーが発生しました。'
      );
    }
  }

  async function handleAnalyzeProfile() {
    setProfileError(null);
    setProfileNotice(null);
    try {
      const res = await profileTimer.runWithTimer(() =>
        aiViewingProfile({ year: selectedYear })
      );
      const scopeLabel =
        res.profile.scope_year === 'all' ? '全期間' : `${res.profile.scope_year}年`;
      setProfileNotice(
        `${scopeLabel}（${res.profile.movie_count}本）の AI 鑑賞傾向分析を更新しました。`
      );
    } catch (err) {
      setProfileError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'AI 鑑賞傾向分析中にエラーが発生しました。'
      );
    }
  }

  // Core editorial metrics
  const metrics = useMemo(() => {
    let ratedCount = 0;
    let ratingSum = 0;
    let fiveStarCount = 0;
    let theaterCount = 0;
    let streamingCount = 0;
    let otherMethodCount = 0;
    let specialFormatCount = 0;

    const ratingBuckets: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    const formatCounts = new Map<string, number>();
    const directorCounts = new Map<string, number>();
    const genreCounts = new Map<string, number>();
    const monthlyCounts = Array.from({ length: 12 }, () => 0);

    for (const m of scopedMovies) {
      const score = Number.parseFloat(m.rating);
      if (!Number.isNaN(score) && score > 0) {
        ratedCount += 1;
        ratingSum += score;
        if (score >= 5) fiveStarCount += 1;
        const bucket = Math.min(5, Math.max(1, Math.floor(score)));
        ratingBuckets[bucket] = (ratingBuckets[bucket] ?? 0) + 1;
      }

      const method = m.watch_method.trim();
      if (method === '映画館') {
        theaterCount += 1;
      } else if (method === '配信') {
        streamingCount += 1;
      } else if (method) {
        otherMethodCount += 1;
      }

      if (isSpecialFormatMovie(m)) {
        specialFormatCount += 1;
      }

      for (const tag of splitTagTokens(m.format_tags)) {
        if (isSpecialFormatTag(tag)) {
          formatCounts.set(tag, (formatCounts.get(tag) ?? 0) + 1);
        }
      }

      for (const dir of splitTagTokens(m.director)) {
        directorCounts.set(dir, (directorCounts.get(dir) ?? 0) + 1);
      }

      for (const genre of splitTagTokens(m.genres)) {
        genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
      }

      if (selectedYear !== 'all') {
        const month = extractWatchedMonth(m.watched_date);
        if (month !== null) {
          monthlyCounts[month - 1] += 1;
        }
      }
    }

    const avgRating = ratedCount > 0 ? (ratingSum / ratedCount).toFixed(2) : '—';
    const methodTotal = theaterCount + streamingCount + otherMethodCount;
    const theaterPct = methodTotal > 0 ? Math.round((theaterCount / methodTotal) * 100) : 0;
    const streamingPct =
      methodTotal > 0 ? Math.round((streamingCount / methodTotal) * 100) : 0;
    const otherPct =
      methodTotal > 0 ? Math.max(0, 100 - theaterPct - streamingPct) : 0;

    return {
      total: scopedMovies.length,
      ratedCount,
      avgRating,
      fiveStarCount,
      theaterCount,
      streamingCount,
      otherMethodCount,
      theaterPct,
      streamingPct,
      otherPct,
      specialFormatCount,
      ratingBuckets,
      maxRatingBucket: Math.max(1, ...Object.values(ratingBuckets)),
      monthlyCounts,
      maxMonthlyCount: Math.max(1, ...monthlyCounts),
      topFormats: buildTopList(formatCounts, 6),
      topDirectors: buildTopList(directorCounts, 6),
      topGenres: buildTopList(genreCounts, 6)
    };
  }, [scopedMovies, selectedYear]);

  // Yearly trend bar data (for 'all' scope — strictly excludes unknown dates)
  const yearlyTrend = useMemo(() => {
    const ascYears = availableYears.slice().sort((a, b) => a.localeCompare(b));
    const items = ascYears.map((y) => ({ year: y, count: countsByYear.get(y) ?? 0 }));
    const maxCount = Math.max(1, ...items.map((it) => it.count));
    return { items, maxCount };
  }, [availableYears, countsByYear]);

  const heroHeadline = useMemo(() => {
    if (scopedMovies.length === 0) {
      return selectedYear === 'all'
        ? 'まだ鑑賞記録がありません。'
        : `${selectedYear}年の鑑賞記録はまだありません。`;
    }
    if (selectedYear === 'all') {
      return `これまで積み重ねた ${scopedMovies.length} 本の映画体験。`;
    }
    return `${selectedYear}年、あなたの心を動かした ${scopedMovies.length} 本の記録。`;
  }, [scopedMovies.length, selectedYear]);

  const unrankedCandidates = useMemo(() => {
    const draftSet = new Set(draftRankIds);
    return rankingYearMovies.filter((m) => !draftSet.has(m.id));
  }, [draftRankIds, rankingYearMovies]);

  const profileAnalyzedLabel = formatCheckedAtLabel(viewingProfile?.analyzed_at);

  return (
    <section aria-labelledby="heading-stats" className="editorial-page">
      <header className="archive-masthead">
        <div className="archive-masthead__top">
          <div>
            <div className="page-header__eyebrow">
              <span className="accent-dot" aria-hidden="true" />
              <span>EDITORIAL ANALYTICS</span>
            </div>
            <h1 id="heading-stats" className="page-header__title">
              統計・年間ベスト
            </h1>
          </div>

          <div className="archive-masthead__actions">
            {isReadyToUse && (
              <button
                id="btn-sync-stats"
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
            )}
          </div>
        </div>

        {/* Year Selector Tabs */}
        {isReadyToUse && (
          <div className="stats-year-bar" role="tablist" aria-label="集計期間の切り替え">
            <button
              id="stats-year-tab-all"
              type="button"
              role="tab"
              aria-selected={selectedYear === 'all'}
              className={`chip-toggle ${
                selectedYear === 'all' ? 'chip-toggle--active' : ''
              }`.trim()}
              onClick={() => setSelectedYear('all')}
            >
              全期間 ({loggedMovies.length})
            </button>
            {availableYears.map((year) => {
              const active = selectedYear === year;
              return (
                <button
                  key={year}
                  id={`stats-year-tab-${year}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`chip-toggle ${active ? 'chip-toggle--active' : ''}`.trim()}
                  onClick={() => setSelectedYear(year)}
                >
                  {year}年 ({countsByYear.get(year) ?? 0})
                </button>
              );
            })}
          </div>
        )}
      </header>

      {syncError && (
        <div className="inline-feedback inline-feedback--error" role="alert">
          <div className="feedback-row">
            <span>
              <strong>同期エラー:</strong> {syncError}
            </span>
            <button
              id="btn-dismiss-stats-sync-error"
              type="button"
              className="tmdb-box__text-btn"
              onClick={dismissSyncError}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {!isReadyToUse && loggedMovies.length === 0 ? (
        <article className="editorial-card">
          <div className="editorial-card__header">
            <h2 className="editorial-card__title">バックエンド未接続</h2>
            <span className="editorial-card__meta">SETUP REQUIRED</span>
          </div>
          <p className="field-hint">
            GAS 接続設定を行うか、<strong>Demo モード</strong> を有効にすると、エディトリアル統計・年間ベスト Top 10 編集・AI 鑑賞傾向分析をすぐに体験できます。
          </p>
          <div className="placeholder-actions">
            <button
              id="btn-stats-goto-settings"
              type="button"
              className="btn btn--primary"
              onClick={onOpenSettings}
            >
              GAS 接続を設定する
            </button>
            <button
              id="btn-stats-enable-demo"
              type="button"
              className="btn btn--secondary"
              onClick={onEnableDemoMode}
            >
              Demo モードで試す
            </button>
          </div>
        </article>
      ) : (
        <div className="stats-stack">
          {/* Editorial Hero Narrative */}
          <section className="stats-hero" aria-label="鑑賞レトロスペクティブ概要">
            <div className="stats-hero__eyebrow">
              <span>{selectedYear === 'all' ? 'ALL-TIME RETROSPECTIVE' : `${selectedYear} EDITION`}</span>
              {unknownDateCount > 0 && (
                <span className="stats-hero__unknown-note">
                  ※ 鑑賞日不明（{unknownDateCount}本）は年別・月別集計から自動除外
                </span>
              )}
            </div>
            <h2 className="stats-hero__headline">{heroHeadline}</h2>

            <dl className="stats-kpi-grid" aria-label="主要指標">
              <div className="stats-kpi-cell">
                <dt className="stats-kpi-cell__label">鑑賞本数</dt>
                <dd className="stats-kpi-cell__value">
                  {metrics.total}
                  <span className="stats-kpi-cell__unit">本</span>
                </dd>
              </div>
              <div className="stats-kpi-cell">
                <dt className="stats-kpi-cell__label">平均評価</dt>
                <dd className="stats-kpi-cell__value stats-kpi-cell__value--amber">
                  <span aria-hidden="true">★</span> {metrics.avgRating}
                </dd>
              </div>
              <div className="stats-kpi-cell">
                <dt className="stats-kpi-cell__label">★5 最高評価</dt>
                <dd className="stats-kpi-cell__value">
                  {metrics.fiveStarCount}
                  <span className="stats-kpi-cell__unit">本</span>
                </dd>
              </div>
              <div className="stats-kpi-cell">
                <dt className="stats-kpi-cell__label">映画館 / 配信</dt>
                <dd className="stats-kpi-cell__value">
                  {metrics.theaterCount}
                  <span className="editorial-summary-band__sep">/</span>
                  {metrics.streamingCount}
                  <span className="stats-kpi-cell__unit">本</span>
                </dd>
              </div>
              <div className="stats-kpi-cell">
                <dt className="stats-kpi-cell__label">IMAX・特別形式</dt>
                <dd className="stats-kpi-cell__value">
                  {metrics.specialFormatCount}
                  <span className="stats-kpi-cell__unit">本</span>
                </dd>
              </div>
            </dl>
          </section>

          {/* Annual Best Top 10 Section */}
          <section className="editorial-card" aria-labelledby="heading-annual-best">
            <div className="annual-best__header">
              <div>
                <div className="page-header__eyebrow">
                  <span className="accent-dot" aria-hidden="true" />
                  <span>ANNUAL BEST TOP 10</span>
                </div>
                <h2 id="heading-annual-best" className="annual-best__title">
                  {effectiveRankingYear
                    ? `${effectiveRankingYear}年 年間ベスト Top 10`
                    : '年間ベスト Top 10'}
                </h2>
              </div>

              <div className="annual-best__controls">
                {selectedYear === 'all' && availableYears.length > 1 && !isEditingRanks && (
                  <label className="annual-best__year-picker">
                    <span className="sr-only">ランキング対象年</span>
                    <select
                      id="stats-ranking-year-select"
                      className="sort-select"
                      value={effectiveRankingYear}
                      onChange={(e) => setRankingYearOverride(e.target.value)}
                    >
                      {availableYears.map((y) => (
                        <option key={y} value={y}>
                          {y}年
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {effectiveRankingYear && rankingYearMovies.length > 0 && !isEditingRanks && (
                  <button
                    id="btn-edit-annual-best"
                    type="button"
                    className="btn btn--secondary"
                    onClick={startEditingRanks}
                  >
                    順位を編集
                  </button>
                )}
              </div>
            </div>

            {rankError && (
              <div className="inline-feedback inline-feedback--error" role="alert">
                {rankError}
              </div>
            )}

            {rankNotice && (
              <div className="inline-feedback inline-feedback--ok" role="status">
                <div className="feedback-row">
                  <span>{rankNotice}</span>
                  <button
                    id="btn-dismiss-rank-notice"
                    type="button"
                    className="tmdb-box__text-btn"
                    onClick={() => setRankNotice(null)}
                  >
                    閉じる
                  </button>
                </div>
              </div>
            )}

            {!effectiveRankingYear || rankingYearMovies.length === 0 ? (
              <p className="field-hint">
                鑑賞日が記録されている作品が登録されると、年間ベスト Top 10 を編成できます。
              </p>
            ) : isEditingRanks ? (
              <div className="rank-editor">
                <div className="rank-editor__status-bar">
                  <span className="rank-editor__count">
                    選出中: <strong>{draftRankIds.length}</strong> / {MAX_ANNUAL_BEST} 本
                    {hasUnsavedRankChanges && (
                      <span className="rank-editor__unsaved-pill">未保存の変更あり</span>
                    )}
                  </span>

                  <div className="rank-editor__save-actions">
                    <button
                      id="btn-cancel-annual-best"
                      type="button"
                      className="btn btn--secondary"
                      disabled={rankSaveTimer.isRunning}
                      onClick={cancelEditingRanks}
                    >
                      キャンセル
                    </button>
                    <button
                      id="btn-save-annual-best"
                      type="button"
                      className="btn btn--primary"
                      disabled={!hasUnsavedRankChanges || rankSaveTimer.isRunning}
                      onClick={() => void handleSaveRanks()}
                    >
                      <span>{rankSaveTimer.isRunning ? '保存中...' : '順位を保存'}</span>
                      {rankSaveTimer.isRunning && (
                        <span className="elapsed-badge" aria-live="polite">
                          {rankSaveTimer.formattedElapsed}
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                {draftRankIds.length === 0 ? (
                  <p className="field-hint">
                    下の候補リストから作品を選ぶと、1位から順にランキングへ追加されます。
                  </p>
                ) : (
                  <ol className="rank-editor__list">
                    {draftRankIds.map((id, idx) => {
                      const movie = rankingMovieById.get(id);
                      if (!movie) return null;
                      return (
                        <li key={id} className="rank-editor__row">
                          <span className="rank-editor__num">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="rank-editor__poster">
                            <PosterImage
                              posterUrl={movie.poster_url}
                              title={movie.title}
                              releaseDate={movie.release_date}
                              svgMarkup={
                                movie.svg_poster_file_id
                                  ? svgPosters[movie.svg_poster_file_id] ?? null
                                  : null
                              }
                              compact
                            />
                          </div>
                          <div className="rank-editor__meta">
                            <span className="rank-editor__title">{movie.title}</span>
                            <span className="rank-editor__sub">
                              {movie.director || '監督未登録'}
                              {movie.rating ? ` ・ ★${movie.rating}` : ''}
                            </span>
                          </div>
                          <div className="rank-editor__btns">
                            <button
                              id={`btn-rank-up-${idx}`}
                              type="button"
                              className="rank-ctrl-btn"
                              aria-label={`${movie.title} を1つ上へ`}
                              disabled={idx === 0 || rankSaveTimer.isRunning}
                              onClick={() => moveDraftRank(idx, -1)}
                            >
                              ↑
                            </button>
                            <button
                              id={`btn-rank-down-${idx}`}
                              type="button"
                              className="rank-ctrl-btn"
                              aria-label={`${movie.title} を1つ下へ`}
                              disabled={
                                idx === draftRankIds.length - 1 || rankSaveTimer.isRunning
                              }
                              onClick={() => moveDraftRank(idx, 1)}
                            >
                              ↓
                            </button>
                            <button
                              id={`btn-rank-remove-${idx}`}
                              type="button"
                              className="rank-ctrl-btn rank-ctrl-btn--remove"
                              disabled={rankSaveTimer.isRunning}
                              onClick={() => removeDraftRank(id)}
                            >
                              外す
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {unrankedCandidates.length > 0 && (
                  <div className="rank-candidates">
                    <h3 className="rank-candidates__heading">
                      {effectiveRankingYear}年の鑑賞済み作品から追加（残り {unrankedCandidates.length} 本）
                    </h3>
                    <ul className="rank-candidates__list">
                      {unrankedCandidates.map((movie) => (
                        <li key={movie.id} className="rank-candidates__item">
                          <div className="rank-candidates__info">
                            <span className="rank-candidates__title">{movie.title}</span>
                            <span className="rank-candidates__sub">
                              {formatWatchedDateLabel(movie.watched_date)}
                              {movie.director ? ` ・ ${movie.director}` : ''}
                              {movie.rating ? ` ・ ★${movie.rating}` : ''}
                            </span>
                          </div>
                          <button
                            id={`btn-rank-add-${movie.id}`}
                            type="button"
                            className="btn btn--secondary btn--compact"
                            disabled={
                              draftRankIds.length >= MAX_ANNUAL_BEST ||
                              rankSaveTimer.isRunning
                            }
                            onClick={() => addDraftRank(movie.id)}
                          >
                            ＋ 追加
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : savedRankedMovies.length === 0 ? (
              <div className="annual-best__empty">
                <p className="field-hint">
                  {effectiveRankingYear}年の年間ベストはまだ選出されていません。「順位を編集」から最大 10 本まで並び替えできます。
                </p>
              </div>
            ) : (
              <ol className="annual-best__list">
                {savedRankedMovies.map((movie) => {
                  const rankNum = parseRankInt(movie.year_best_rank) ?? 0;
                  const reviewPreview = getCardReviewPreview(movie.one_liner, movie.memo);
                  const isOneLiner = Boolean(movie.one_liner.trim());

                  return (
                    <li key={movie.id} className="annual-best__item">
                      <span className="annual-best__rank">
                        {String(rankNum).padStart(2, '0')}
                      </span>
                      <div className="annual-best__poster">
                        <PosterImage
                          posterUrl={movie.poster_url}
                          title={movie.title}
                          releaseDate={movie.release_date}
                          svgMarkup={
                            movie.svg_poster_file_id
                              ? svgPosters[movie.svg_poster_file_id] ?? null
                              : null
                          }
                          compact
                        />
                      </div>
                      <div className="annual-best__content">
                        <div className="annual-best__top-row">
                          <h3 className="annual-best__movie-title">{movie.title}</h3>
                          <StarRatingDisplay rating={movie.rating} />
                        </div>
                        <p className="annual-best__submeta">
                          {movie.director && <span>{movie.director}</span>}
                          {movie.watched_date && (
                            <span className="movie-meta-date">
                              {formatWatchedDateLabel(movie.watched_date)}
                            </span>
                          )}
                        </p>
                        {reviewPreview && (
                          <p
                            className={`movie-editorial-card__quote ${
                              isOneLiner ? '' : 'movie-editorial-card__quote--memo'
                            }`.trim()}
                          >
                            {reviewPreview}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {/* Minimal Editorial Breakdowns (2-col desktop / 1-col mobile) */}
          <div className="stats-breakdown-grid">
            {/* 1. Monthly Viewing Rhythm (or Yearly Trend when All-Time) */}
            <article className="editorial-card stats-chart-card">
              <div className="editorial-card__header">
                <h2 className="editorial-card__title">
                  {selectedYear === 'all' ? '年別鑑賞ペース' : `${selectedYear}年 月別鑑賞リズム`}
                </h2>
                <span className="editorial-card__meta">
                  {selectedYear === 'all' ? 'BY YEAR' : 'JAN – DEC'}
                </span>
              </div>

              {selectedYear !== 'all' ? (
                <div className="monthly-chart" role="img" aria-label={`${selectedYear}年の月別鑑賞本数チャート`}>
                  <svg
                    className="monthly-chart__svg"
                    viewBox="0 0 360 132"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <line x1="0" y1="104" x2="360" y2="104" stroke="#E5E7EB" strokeWidth="1" />
                    <line
                      x1="0"
                      y1="56"
                      x2="360"
                      y2="56"
                      stroke="#E5E7EB"
                      strokeWidth="1"
                      strokeDasharray="2 3"
                    />
                    {metrics.monthlyCounts.map((count, idx) => {
                      const barWidth = 18;
                      const slot = 30;
                      const x = idx * slot + (slot - barWidth) / 2;
                      const maxBarH = 84;
                      const h = count > 0 ? Math.max(4, Math.round((count / metrics.maxMonthlyCount) * maxBarH)) : 0;
                      const y = 104 - h;
                      return (
                        <g key={idx}>
                          {h > 0 && (
                            <rect
                              x={x}
                              y={y}
                              width={barWidth}
                              height={h}
                              rx="2"
                              fill="#111827"
                            />
                          )}
                          {count > 0 && (
                            <text
                              x={x + barWidth / 2}
                              y={Math.max(12, y - 4)}
                              textAnchor="middle"
                              fontSize="10"
                              fontFamily="ui-monospace, monospace"
                              fill="#111827"
                              fontWeight="600"
                            >
                              {count}
                            </text>
                          )}
                          <text
                            x={x + barWidth / 2}
                            y="122"
                            textAnchor="middle"
                            fontSize="10"
                            fontFamily="ui-monospace, monospace"
                            fill="#6B7280"
                          >
                            {idx + 1}月
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              ) : yearlyTrend.items.length === 0 ? (
                <p className="field-hint">鑑賞日が確定している作品がまだありません。</p>
              ) : (
                <ul className="hbar-list">
                  {yearlyTrend.items.map(({ year, count }) => {
                    const widthPct = Math.round((count / yearlyTrend.maxCount) * 100);
                    return (
                      <li key={year} className="hbar-list__row">
                        <span className="hbar-list__label">{year}年</span>
                        <div className="hbar-list__track" aria-hidden="true">
                          <div
                            className="hbar-list__fill hbar-list__fill--ink"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <span className="hbar-list__count">{count}本</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </article>

            {/* 2. Rating Distribution (Warm Amber #B45309) */}
            <article className="editorial-card stats-chart-card">
              <div className="editorial-card__header">
                <h2 className="editorial-card__title">評価分布</h2>
                <span className="editorial-card__meta">★5 – ★1</span>
              </div>

              {metrics.ratedCount === 0 ? (
                <p className="field-hint">評価スコアが登録された作品がまだありません。</p>
              ) : (
                <ul className="hbar-list">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = metrics.ratingBuckets[star] ?? 0;
                    const widthPct =
                      count > 0
                        ? Math.max(4, Math.round((count / metrics.maxRatingBucket) * 100))
                        : 0;
                    const sharePct = Math.round((count / metrics.ratedCount) * 100);
                    return (
                      <li key={star} className="hbar-list__row">
                        <span className="hbar-list__label hbar-list__label--amber">
                          ★{star}
                        </span>
                        <div className="hbar-list__track" aria-hidden="true">
                          <div
                            className="hbar-list__fill hbar-list__fill--amber"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <span className="hbar-list__count">
                          {count}本 <span className="hbar-list__pct">({sharePct}%)</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </article>

            {/* 3. Watch Method & Format Breakdown */}
            <article className="editorial-card stats-chart-card">
              <div className="editorial-card__header">
                <h2 className="editorial-card__title">鑑賞方法・フォーマット</h2>
                <span className="editorial-card__meta">VENUE &amp; FORMAT</span>
              </div>

              {metrics.theaterCount + metrics.streamingCount + metrics.otherMethodCount === 0 ? (
                <p className="field-hint">鑑賞方法のデータがまだありません。</p>
              ) : (
                <div className="method-breakdown">
                  <div
                    className="method-stacked-bar"
                    role="img"
                    aria-label={`映画館 ${metrics.theaterPct}%、配信 ${metrics.streamingPct}%、その他 ${metrics.otherPct}%`}
                  >
                    {metrics.theaterPct > 0 && (
                      <div
                        className="method-stacked-bar__seg method-stacked-bar__seg--theater"
                        style={{ width: `${metrics.theaterPct}%` }}
                      />
                    )}
                    {metrics.streamingPct > 0 && (
                      <div
                        className="method-stacked-bar__seg method-stacked-bar__seg--streaming"
                        style={{ width: `${metrics.streamingPct}%` }}
                      />
                    )}
                    {metrics.otherPct > 0 && (
                      <div
                        className="method-stacked-bar__seg method-stacked-bar__seg--other"
                        style={{ width: `${metrics.otherPct}%` }}
                      />
                    )}
                  </div>

                  <dl className="method-legend">
                    <div className="method-legend__item">
                      <dt className="method-legend__label">
                        <span className="method-legend__swatch method-legend__swatch--theater" />
                        映画館
                      </dt>
                      <dd className="method-legend__val">
                        {metrics.theaterCount}本 ({metrics.theaterPct}%)
                      </dd>
                    </div>
                    <div className="method-legend__item">
                      <dt className="method-legend__label">
                        <span className="method-legend__swatch method-legend__swatch--streaming" />
                        配信
                      </dt>
                      <dd className="method-legend__val">
                        {metrics.streamingCount}本 ({metrics.streamingPct}%)
                      </dd>
                    </div>
                    {metrics.otherMethodCount > 0 && (
                      <div className="method-legend__item">
                        <dt className="method-legend__label">
                          <span className="method-legend__swatch method-legend__swatch--other" />
                          その他
                        </dt>
                        <dd className="method-legend__val">
                          {metrics.otherMethodCount}本 ({metrics.otherPct}%)
                        </dd>
                      </div>
                    )}
                  </dl>

                  {metrics.topFormats.length > 0 && (
                    <div className="format-tags-breakdown">
                      <span className="detail-section-label">特別上映フォーマット</span>
                      <div className="format-tags-breakdown__chips">
                        {metrics.topFormats.map(([fmt, count]) => (
                          <span key={fmt} className="editorial-chip editorial-chip--ink">
                            {fmt} · {count}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </article>

            {/* 4. Top Directors & Top Genres (1px Hairline Editorial Lists) */}
            <article className="editorial-card stats-chart-card">
              <div className="editorial-card__header">
                <h2 className="editorial-card__title">よく観た監督・ジャンル</h2>
                <span className="editorial-card__meta">DIRECTORS &amp; GENRES</span>
              </div>

              <div className="hairline-split">
                <div>
                  <h3 className="detail-section-label">DIRECTORS</h3>
                  {metrics.topDirectors.length === 0 ? (
                    <p className="field-hint">データなし</p>
                  ) : (
                    <ol className="hairline-rank-list">
                      {metrics.topDirectors.map(([name, count], idx) => (
                        <li key={name} className="hairline-rank-list__item">
                          <span className="hairline-rank-list__name">
                            <span className="hairline-rank-list__idx">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {name}
                          </span>
                          <span className="hairline-rank-list__count">{count}本</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                <div>
                  <h3 className="detail-section-label">GENRES</h3>
                  {metrics.topGenres.length === 0 ? (
                    <p className="field-hint">データなし</p>
                  ) : (
                    <ol className="hairline-rank-list">
                      {metrics.topGenres.map(([name, count], idx) => (
                        <li key={name} className="hairline-rank-list__item">
                          <span className="hairline-rank-list__name">
                            <span className="hairline-rank-list__idx">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {name}
                          </span>
                          <span className="hairline-rank-list__count">{count}本</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            </article>
          </div>

          {/* AI Viewing Profile Editorial Feature Card */}
          <section
            className="editorial-card ai-profile-card"
            aria-labelledby="heading-ai-profile"
          >
            <div className="ai-profile-card__header">
              <div>
                <div className="page-header__eyebrow">
                  <span className="accent-dot" aria-hidden="true" />
                  <span>AI VIEWING PROFILE</span>
                </div>
                <h2 id="heading-ai-profile" className="ai-profile-card__title">
                  AI鑑賞傾向分析
                </h2>
              </div>

              <button
                id="btn-ai-viewing-profile"
                type="button"
                className="btn btn--primary"
                disabled={profileTimer.isRunning || scopedMovies.length === 0}
                onClick={() => void handleAnalyzeProfile()}
              >
                <span>
                  {profileTimer.isRunning
                    ? 'AI が分析中...'
                    : `AIで傾向を分析する（${selectedYear === 'all' ? '全期間' : `${selectedYear}年`}）`}
                </span>
                {profileTimer.isRunning && (
                  <span className="elapsed-badge" aria-live="polite">
                    {profileTimer.formattedElapsed}
                  </span>
                )}
              </button>
            </div>

            {profileError && (
              <div className="inline-feedback inline-feedback--error" role="alert">
                {profileError}
              </div>
            )}

            {profileNotice && (
              <div className="inline-feedback inline-feedback--ok" role="status">
                <div className="feedback-row">
                  <span>{profileNotice}</span>
                  <button
                    id="btn-dismiss-profile-notice"
                    type="button"
                    className="tmdb-box__text-btn"
                    onClick={() => setProfileNotice(null)}
                  >
                    閉じる
                  </button>
                </div>
              </div>
            )}

            {!viewingProfile ? (
              <p className="field-hint">
                まだ鑑賞傾向プロファイルが生成されていません。「AIで傾向を分析する」を押すと、現在の鑑賞ログからテーマ・鑑賞スタイル・次なる開拓領域をエディトリアル記事風に言語化します（結果はキャッシュされます）。
              </p>
            ) : (
              <div className="ai-profile-card__body">
                <div className="ai-profile-card__meta-strip">
                  <span className="editorial-chip editorial-chip--ink">
                    対象: {viewingProfile.scope_year === 'all' ? '全期間' : `${viewingProfile.scope_year}年`}
                    （{viewingProfile.movie_count}本）
                  </span>
                  {profileAnalyzedLabel && (
                    <span className="movie-meta-date">
                      分析日時: {profileAnalyzedLabel}
                    </span>
                  )}
                </div>

                <h3 className="ai-profile-card__headline">{viewingProfile.headline}</h3>
                <p className="ai-profile-card__summary">{viewingProfile.summary}</p>

                {viewingProfile.favorite_themes.length > 0 && (
                  <div className="ai-profile-card__themes">
                    {viewingProfile.favorite_themes.map((theme) => (
                      <span key={theme} className="editorial-chip">
                        #{theme}
                      </span>
                    ))}
                  </div>
                )}

                <div className="ai-profile-card__columns">
                  {viewingProfile.style_tendency && (
                    <div className="ai-profile-card__block">
                      <h4 className="detail-section-label">VIEWING STYLE</h4>
                      <p className="ai-profile-card__text">
                        {viewingProfile.style_tendency}
                      </p>
                    </div>
                  )}
                  {viewingProfile.blind_spot_suggestion && (
                    <div className="ai-profile-card__block">
                      <h4 className="detail-section-label">NEXT HORIZON</h4>
                      <p className="ai-profile-card__text">
                        {viewingProfile.blind_spot_suggestion}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
