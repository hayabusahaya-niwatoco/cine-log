import { useMemo, useState } from 'react';
import { GasClientError } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import { useCineLogStore } from '../state/CineLogContext';
import type {
  StreamingJpInfo,
  TonightPickRecommendation,
  WatchlistItem,
  WatchlistPriority
} from '../types/models';
import { parseStreamingJpJson } from '../types/models';
import {
  formatCheckedAtLabel,
  formatDotDate,
  sanitizeExternalUrl,
  splitTagTokens
} from '../utils/urlSafety';
import { MovieFormModal } from './MovieFormModal';
import { PosterImage } from './PosterImage';
import {
  PLANNED_FORMAT_PRESETS,
  WatchlistFormModal
} from './WatchlistFormModal';

type WatchlistSortMode = 'added_desc' | 'priority_desc';
type RuntimeFilterMode = 'all' | '90' | '120';

const PRIORITY_RANK: Record<WatchlistPriority, number> = {
  high: 3,
  medium: 2,
  low: 1,
  '': 0
};

function priorityLabel(priority: WatchlistPriority): string {
  if (priority === 'high') return '高';
  if (priority === 'medium') return '中';
  if (priority === 'low') return '低';
  return '未指定';
}

interface WatchlistViewProps {
  onOpenSettings: () => void;
  onEnableDemoMode: () => void;
}

/**
 * Goodpatch Practical Editorial UI — `Watchlist` Tab (Step 1 + Step 2 Tonight's Pick & Streaming).
 */
export function WatchlistView({
  onOpenSettings,
  onEnableDemoMode
}: WatchlistViewProps) {
  const {
    settings,
    isReadyToUse,
    watchlist,
    isSyncing,
    syncElapsedFormatted,
    syncError,
    dismissSyncError,
    refreshAll,
    saveMovie,
    saveWatchlistItem,
    removeWatchlistItem,
    promoteWatchlistToMovie,
    checkStreaming,
    aiTonightPick
  } = useCineLogStore();

  const [keyword, setKeyword] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [formatFilter, setFormatFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<WatchlistSortMode>('added_desc');

  // Step 2: 2-tap Tonight's Pick quick filters
  const [streamingOnly, setStreamingOnly] = useState(false);
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  const [runtimeFilter, setRuntimeFilter] = useState<RuntimeFilterMode>('all');
  const [moodFilter, setMoodFilter] = useState<string>('all');

  // Step 2: Per-item streaming check state
  const [checkingItemId, setCheckingItemId] = useState<string | null>(null);
  const [streamingError, setStreamingError] = useState<string | null>(null);
  const streamingTimer = useElapsedTimer();

  // Step 2: AI Tonight's Pick state
  const [tonightMoodInput, setTonightMoodInput] = useState('');
  const [tonightPick, setTonightPick] = useState<TonightPickRecommendation | null>(null);
  const [tonightPickError, setTonightPickError] = useState<string | null>(null);
  const tonightPickTimer = useElapsedTimer();

  const [isAdding, setIsAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<WatchlistItem | null>(null);
  const [promotingItem, setPromotingItem] = useState<WatchlistItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deleteTimer = useElapsedTimer();

  const streamingById = useMemo(() => {
    const map = new Map<string, StreamingJpInfo | null>();
    for (const item of watchlist) {
      map.set(item.id, parseStreamingJpJson(item.streaming_jp_json));
    }
    return map;
  }, [watchlist]);

  const formatFilterOptions = useMemo(() => {
    const base: string[] = [...PLANNED_FORMAT_PRESETS];
    for (const item of watchlist) {
      const pf = item.planned_format.trim();
      if (pf && !base.includes(pf)) {
        base.push(pf);
      }
    }
    return base;
  }, [watchlist]);

  const availableServices = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of watchlist) {
      const info = streamingById.get(item.id);
      if (!info) continue;
      for (const svc of info.flatrate) {
        counts.set(svc, (counts.get(svc) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name]) => name);
  }, [streamingById, watchlist]);

  const availableMoodTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of watchlist) {
      for (const tag of splitTagTokens(item.mood_tags)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag]) => tag);
  }, [watchlist]);

  const summaryCounts = useMemo(() => {
    let highCount = 0;
    let theaterCount = 0;
    let waitingStreamCount = 0;
    let flatrateCount = 0;
    for (const w of watchlist) {
      if (w.priority === 'high') highCount += 1;
      if (w.planned_format === '映画館') theaterCount += 1;
      if (w.planned_format === '配信待ち') waitingStreamCount += 1;
      const info = streamingById.get(w.id);
      if (info && info.flatrate.length > 0) flatrateCount += 1;
    }
    return {
      total: watchlist.length,
      highCount,
      theaterCount,
      waitingStreamCount,
      flatrateCount
    };
  }, [streamingById, watchlist]);

  const filteredWatchlist = useMemo(() => {
    const q = keyword.trim().toLowerCase();

    return watchlist
      .filter((item) => {
        const streamingInfo = streamingById.get(item.id);
        const flatrate = streamingInfo?.flatrate ?? [];

        if (streamingOnly && flatrate.length === 0) {
          return false;
        }

        if (serviceFilter !== 'all') {
          if (!flatrate.some((svc) => svc === serviceFilter)) {
            return false;
          }
        }

        if (runtimeFilter !== 'all') {
          const limit = Number.parseInt(runtimeFilter, 10);
          const rt = Number.parseInt(item.runtime_min, 10);
          if (Number.isNaN(rt) || rt <= 0 || rt > limit) {
            return false;
          }
        }

        if (moodFilter !== 'all') {
          const tokens = splitTagTokens(item.mood_tags);
          if (!tokens.includes(moodFilter)) {
            return false;
          }
        }

        if (priorityFilter !== 'all') {
          if (priorityFilter === 'none') {
            if (item.priority !== '') return false;
          } else if (item.priority !== priorityFilter) {
            return false;
          }
        }

        if (formatFilter !== 'all') {
          if (item.planned_format.trim() !== formatFilter) {
            return false;
          }
        }

        if (q) {
          const haystack = [
            item.title,
            item.original_title,
            item.director,
            item.cast,
            item.note,
            item.genres,
            item.mood_tags,
            item.planned_format,
            flatrate.join(' '),
            (streamingInfo?.rent ?? []).join(' ')
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        if (sortMode === 'priority_desc') {
          const diff = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
          if (diff !== 0) {
            return diff;
          }
        }
        if (a.added_date !== b.added_date) {
          return (b.added_date || '').localeCompare(a.added_date || '');
        }
        return (b.updated_at || '').localeCompare(a.updated_at || '');
      });
  }, [
    formatFilter,
    keyword,
    moodFilter,
    priorityFilter,
    runtimeFilter,
    serviceFilter,
    sortMode,
    streamingById,
    streamingOnly,
    watchlist
  ]);

  const hasActiveFilters =
    keyword.trim() !== '' ||
    priorityFilter !== 'all' ||
    formatFilter !== 'all' ||
    streamingOnly ||
    serviceFilter !== 'all' ||
    runtimeFilter !== 'all' ||
    moodFilter !== 'all';

  function resetFilters() {
    setKeyword('');
    setPriorityFilter('all');
    setFormatFilter('all');
    setStreamingOnly(false);
    setServiceFilter('all');
    setRuntimeFilter('all');
    setMoodFilter('all');
  }

  async function handleConfirmDelete(item: WatchlistItem) {
    setDeleteError(null);
    try {
      await deleteTimer.runWithTimer(() => removeWatchlistItem(item.id));
      setConfirmDeleteId(null);
      if (tonightPick?.watchlist_id === item.id) {
        setTonightPick(null);
      }
      setActionNotice(`「${item.title}」を Watchlist から削除しました。`);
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

  async function handleCheckStreaming(item: WatchlistItem) {
    setStreamingError(null);
    setActionNotice(null);
    setCheckingItemId(item.id);
    try {
      const res = await streamingTimer.runWithTimer(() =>
        checkStreaming({
          watchlist_id: item.id,
          tmdb_id: item.tmdb_id,
          title: item.title,
          original_title: item.original_title,
          release_date: item.release_date
        })
      );
      const flatCount = res.streaming.flatrate.length;
      const rentCount = res.streaming.rent.length;
      if (flatCount > 0) {
        setActionNotice(
          `「${item.title}」の配信状況を確認しました（見放題: ${res.streaming.flatrate.join(' / ')}）。`
        );
      } else if (rentCount > 0) {
        setActionNotice(
          `「${item.title}」の配信状況を確認しました（レンタル可: ${res.streaming.rent.join(' / ')}）。`
        );
      } else {
        setActionNotice(
          `「${item.title}」の配信状況を確認しました（${res.streaming.note || '主要サブスク見放題なし'}）。`
        );
      }
    } catch (err) {
      setStreamingError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : '配信状況の確認中にエラーが発生しました。'
      );
    } finally {
      setCheckingItemId(null);
    }
  }

  async function handleRequestTonightPick() {
    setTonightPickError(null);
    if (filteredWatchlist.length === 0) {
      setTonightPickError('絞り込み結果に候補がありません。条件を緩めてお試しください。');
      return;
    }

    const combinedMood = [
      moodFilter !== 'all' ? `#${moodFilter}` : '',
      tonightMoodInput.trim()
    ]
      .filter(Boolean)
      .join(' / ');

    try {
      const res = await tonightPickTimer.runWithTimer(() =>
        aiTonightPick({
          watchlist_ids: filteredWatchlist.map((w) => w.id),
          mood: combinedMood || undefined,
          max_runtime_min:
            runtimeFilter !== 'all' ? Number.parseInt(runtimeFilter, 10) : undefined,
          streaming_only: streamingOnly || serviceFilter !== 'all'
        })
      );
      setTonightPick(res.pick);
    } catch (err) {
      setTonightPickError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'AI おすすめ選定中にエラーが発生しました。'
      );
    }
  }

  const pickedWatchlistItem = useMemo(
    () =>
      tonightPick
        ? watchlist.find((w) => w.id === tonightPick.watchlist_id) ?? null
        : null,
    [tonightPick, watchlist]
  );

  return (
    <section aria-labelledby="heading-watchlist" className="editorial-page">
      <header className="archive-masthead">
        <div className="archive-masthead__top">
          <div>
            <div className="page-header__eyebrow">
              <span className="accent-dot" aria-hidden="true" />
              <span>CURATED QUEUE</span>
            </div>
            <h1 id="heading-watchlist" className="page-header__title">
              Watchlist
            </h1>
          </div>

          <div className="archive-masthead__actions">
            {isReadyToUse && (
              <button
                id="btn-sync-watchlist"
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
            <button
              id="btn-open-add-watchlist"
              type="button"
              className="btn btn--primary"
              disabled={!isReadyToUse}
              onClick={() => {
                setActionNotice(null);
                setIsAdding(true);
              }}
            >
              ＋ Watchlistに追加
            </button>
          </div>
        </div>

        <dl className="editorial-summary-band" aria-label="Watchlist サマリ">
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">未鑑賞ストック</dt>
            <dd className="editorial-summary-band__figure">
              {summaryCounts.total}
              <span className="editorial-summary-band__unit">本</span>
            </dd>
          </div>
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">見放題配信中</dt>
            <dd className="editorial-summary-band__figure">
              {summaryCounts.flatrateCount}
              <span className="editorial-summary-band__unit">本</span>
            </dd>
          </div>
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">優先度・高</dt>
            <dd className="editorial-summary-band__figure">
              {summaryCounts.highCount}
              <span className="editorial-summary-band__unit">本</span>
            </dd>
          </div>
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">劇場予定 / 配信待ち</dt>
            <dd className="editorial-summary-band__figure">
              {summaryCounts.theaterCount}
              <span className="editorial-summary-band__sep">/</span>
              {summaryCounts.waitingStreamCount}
              <span className="editorial-summary-band__unit">本</span>
            </dd>
          </div>
        </dl>
      </header>

      {syncError && (
        <div className="inline-feedback inline-feedback--error" role="alert">
          <div className="feedback-row">
            <span>
              <strong>同期エラー:</strong> {syncError}
            </span>
            <button
              id="btn-dismiss-watchlist-sync-error"
              type="button"
              className="tmdb-box__text-btn"
              onClick={dismissSyncError}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {actionNotice && (
        <div className="inline-feedback inline-feedback--ok" role="status">
          <div className="feedback-row">
            <span>{actionNotice}</span>
            <button
              id="btn-dismiss-watchlist-notice"
              type="button"
              className="tmdb-box__text-btn"
              onClick={() => setActionNotice(null)}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {streamingError && (
        <div className="inline-feedback inline-feedback--error" role="alert">
          <div className="feedback-row">
            <span>
              <strong>配信確認エラー:</strong> {streamingError}
            </span>
            <button
              id="btn-dismiss-streaming-error"
              type="button"
              className="tmdb-box__text-btn"
              onClick={() => setStreamingError(null)}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {deleteError && (
        <div className="inline-feedback inline-feedback--error" role="alert">
          {deleteError}
        </div>
      )}

      {!isReadyToUse && watchlist.length === 0 ? (
        <article className="editorial-card">
          <div className="editorial-card__header">
            <h2 className="editorial-card__title">バックエンド未接続</h2>
            <span className="editorial-card__meta">SETUP REQUIRED</span>
          </div>
          <p className="field-hint">
            GAS 接続設定を行うか、<strong>Demo モード</strong> を有効にすると、Watchlist 管理やワンタップでの鑑賞ログ移行をすぐに体験できます。
          </p>
          <div className="placeholder-actions">
            <button
              id="btn-watchlist-goto-settings"
              type="button"
              className="btn btn--primary"
              onClick={onOpenSettings}
            >
              GAS 接続を設定する
            </button>
            <button
              id="btn-watchlist-enable-demo"
              type="button"
              className="btn btn--secondary"
              onClick={onEnableDemoMode}
            >
              Demo モードで試す
            </button>
          </div>
        </article>
      ) : (
        <div className="watchlist-container">
          {/* Tonight's Pick AI Recommendation Bar */}
          <section className="tonight-bar" aria-label="今夜の1本 AI おすすめ">
            <div className="tonight-bar__header">
              <div className="tonight-bar__eyebrow">
                <span className="accent-dot" aria-hidden="true" />
                <span>TONIGHT&apos;S PICK</span>
              </div>
              <span className="tonight-bar__caption">
                現在の絞り込み候補（{filteredWatchlist.length}本）から AI が今夜に合う 1 本を提案
              </span>
            </div>

            <div className="tonight-bar__controls">
              <input
                id="watchlist-tonight-mood-input"
                type="text"
                className="text-input tonight-bar__input"
                placeholder="今夜の気分を一言で（任意・例: 静かな余韻、軽めに90分前後）"
                value={tonightMoodInput}
                onChange={(e) => setTonightMoodInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !tonightPickTimer.isRunning) {
                    e.preventDefault();
                    void handleRequestTonightPick();
                  }
                }}
              />
              <button
                id="btn-ai-tonight-pick"
                type="button"
                className="btn btn--secondary tonight-bar__btn"
                disabled={tonightPickTimer.isRunning || filteredWatchlist.length === 0}
                onClick={() => void handleRequestTonightPick()}
              >
                <span>
                  {tonightPickTimer.isRunning ? 'AI 選定中...' : '今夜の1本をAIに聞く'}
                </span>
                {tonightPickTimer.isRunning && (
                  <span className="elapsed-badge" aria-live="polite">
                    {tonightPickTimer.formattedElapsed}
                  </span>
                )}
              </button>
            </div>

            {tonightPickError && (
              <div className="inline-feedback inline-feedback--error" role="alert">
                {tonightPickError}
              </div>
            )}

            {tonightPick && (
              <article
                className="tonight-spotlight"
                aria-labelledby="heading-tonight-spotlight"
              >
                <div className="tonight-spotlight__top">
                  <div className="tonight-spotlight__eyebrow">
                    <span className="accent-dot" aria-hidden="true" />
                    <span>TONIGHT&apos;S PICK</span>
                  </div>
                  <button
                    id="btn-dismiss-tonight-pick"
                    type="button"
                    className="tmdb-box__text-btn"
                    onClick={() => setTonightPick(null)}
                  >
                    閉じる
                  </button>
                </div>

                <h2 id="heading-tonight-spotlight" className="tonight-spotlight__title">
                  {tonightPick.title}
                </h2>

                {tonightPick.highlight_tags.length > 0 && (
                  <div className="tonight-spotlight__tags">
                    {tonightPick.highlight_tags.map((tag) => (
                      <span key={tag} className="editorial-chip editorial-chip--ink">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                <p className="tonight-spotlight__reason">{tonightPick.reason}</p>

                {pickedWatchlistItem && (
                  <div className="tonight-spotlight__actions">
                    <button
                      id="btn-tonight-pick-promote"
                      type="button"
                      className="btn btn--primary"
                      onClick={() => {
                        setActionNotice(null);
                        setPromotingItem(pickedWatchlistItem);
                      }}
                    >
                      観た！ログへ移す
                    </button>
                  </div>
                )}
              </article>
            )}
          </section>

          {/* 2-Tap Quick Filters (Streaming, Runtime, Mood) */}
          <div className="quick-filter-panel" aria-label="クイック絞り込み">
            <div className="quick-filter-group">
              <span className="quick-filter-group__label">配信状況</span>
              <div className="quick-filter-chips" role="group" aria-label="配信状況フィルタ">
                <button
                  id="quick-filter-streaming-only"
                  type="button"
                  aria-pressed={streamingOnly}
                  className={`chip-toggle chip-toggle--sm ${
                    streamingOnly ? 'chip-toggle--active' : ''
                  }`.trim()}
                  onClick={() => {
                    const next = !streamingOnly;
                    setStreamingOnly(next);
                    if (!next) {
                      setServiceFilter('all');
                    }
                  }}
                >
                  配信中のみ ({summaryCounts.flatrateCount})
                </button>
                {availableServices.map((service) => {
                  const active = serviceFilter === service;
                  return (
                    <button
                      key={service}
                      id={`quick-filter-service-${service}`}
                      type="button"
                      aria-pressed={active}
                      className={`chip-toggle chip-toggle--sm ${
                        active ? 'chip-toggle--active' : ''
                      }`.trim()}
                      onClick={() => {
                        if (active) {
                          setServiceFilter('all');
                        } else {
                          setServiceFilter(service);
                          setStreamingOnly(true);
                        }
                      }}
                    >
                      {service}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="quick-filter-group">
              <span className="quick-filter-group__label">上映時間</span>
              <div className="quick-filter-chips" role="group" aria-label="上映時間フィルタ">
                {(
                  [
                    ['all', 'すべて'],
                    ['90', '90分以下'],
                    ['120', '120分以内']
                  ] as const
                ).map(([val, label]) => {
                  const active = runtimeFilter === val;
                  return (
                    <button
                      key={val}
                      id={`quick-filter-runtime-${val}`}
                      type="button"
                      aria-pressed={active}
                      className={`chip-toggle chip-toggle--sm ${
                        active ? 'chip-toggle--active' : ''
                      }`.trim()}
                      onClick={() =>
                        setRuntimeFilter(active && val !== 'all' ? 'all' : val)
                      }
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {availableMoodTags.length > 0 && (
              <div className="quick-filter-group">
                <span className="quick-filter-group__label">気分タグ</span>
                <div className="quick-filter-chips" role="group" aria-label="気分タグフィルタ">
                  <button
                    id="quick-filter-mood-all"
                    type="button"
                    aria-pressed={moodFilter === 'all'}
                    className={`chip-toggle chip-toggle--sm ${
                      moodFilter === 'all' ? 'chip-toggle--active' : ''
                    }`.trim()}
                    onClick={() => setMoodFilter('all')}
                  >
                    すべて
                  </button>
                  {availableMoodTags.map((tag) => {
                    const active = moodFilter === tag;
                    return (
                      <button
                        key={tag}
                        id={`quick-filter-mood-${tag}`}
                        type="button"
                        aria-pressed={active}
                        className={`chip-toggle chip-toggle--sm ${
                          active ? 'chip-toggle--active' : ''
                        }`.trim()}
                        onClick={() => setMoodFilter(active ? 'all' : tag)}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Watchlist Search, Priority, Format & Sort Controls */}
          <div className="watchlist-filter-panel" aria-label="Watchlist 絞り込みと並び替え">
            <div className="watchlist-filter-panel__row">
              <input
                id="watchlist-search-input"
                type="search"
                className="text-input watchlist-filter-panel__search"
                placeholder="タイトル・監督・メモ・配信サービスで検索..."
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />

              <select
                id="watchlist-filter-priority"
                aria-label="優先度で絞り込む"
                className="text-input watchlist-filter-panel__select"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
              >
                <option value="all">優先度: すべて</option>
                <option value="high">高 (High)</option>
                <option value="medium">中 (Medium)</option>
                <option value="low">低 (Low)</option>
                <option value="none">未指定</option>
              </select>

              <select
                id="watchlist-filter-format"
                aria-label="予定形式で絞り込む"
                className="text-input watchlist-filter-panel__select"
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value)}
              >
                <option value="all">予定形式: すべて</option>
                {formatFilterOptions.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt}
                  </option>
                ))}
              </select>
            </div>

            <div className="content-toolbar">
              <div className="content-toolbar__count">
                <span>
                  {hasActiveFilters
                    ? `${filteredWatchlist.length} / ${watchlist.length} 本を表示`
                    : `全 ${watchlist.length} 本`}
                </span>
                {hasActiveFilters && (
                  <button
                    id="btn-watchlist-reset-filters"
                    type="button"
                    className="tmdb-box__text-btn"
                    onClick={resetFilters}
                  >
                    フィルタ解除
                  </button>
                )}
              </div>

              <div className="content-toolbar__sort">
                <label htmlFor="watchlist-sort-select" className="sr-only">
                  並び順
                </label>
                <select
                  id="watchlist-sort-select"
                  className="sort-select"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as WatchlistSortMode)}
                >
                  <option value="added_desc">追加日順（新しい順）</option>
                  <option value="priority_desc">優先度順（高 → 低）</option>
                </select>
              </div>
            </div>
          </div>

          {filteredWatchlist.length === 0 ? (
            <article className="editorial-card empty-state-card">
              <h2 className="editorial-card__title">
                {watchlist.length === 0
                  ? 'Watchlist は空です'
                  : '条件に一致する作品がありません'}
              </h2>
              <p className="field-hint" style={{ marginTop: '8px' }}>
                {watchlist.length === 0
                  ? '気になっている作品を「＋ Watchlistに追加」からストックしておきましょう。'
                  : '配信状況・上映時間・気分タグや検索キーワードを変更してみてください。'}
              </p>
              {hasActiveFilters && (
                <div className="placeholder-actions">
                  <button
                    id="btn-watchlist-empty-reset"
                    type="button"
                    className="btn btn--secondary"
                    onClick={resetFilters}
                  >
                    すべてのフィルタを解除
                  </button>
                </div>
              )}
            </article>
          ) : (
            <div className="watchlist-editorial-list">
              {filteredWatchlist.map((item) => {
                const subMetaParts = [
                  item.director,
                  item.release_date ? `公開 ${item.release_date}` : '',
                  item.runtime_min ? `${item.runtime_min}分` : ''
                ].filter(Boolean);
                const moodChips = splitTagTokens(item.mood_tags);
                const isConfirming = confirmDeleteId === item.id;
                const streamingInfo = streamingById.get(item.id) ?? null;
                const safeSources = (streamingInfo?.sources ?? [])
                  .map((src) => ({
                    title: src.title,
                    url: sanitizeExternalUrl(src.url)
                  }))
                  .filter((src) => Boolean(src.url));
                const checkedLabel = formatCheckedAtLabel(
                  item.streaming_checked_at || streamingInfo?.checked_at
                );
                const isCheckingThis = checkingItemId === item.id && streamingTimer.isRunning;

                return (
                  <article key={item.id} className="watchlist-card">
                    <PosterImage
                      posterUrl={item.poster_url}
                      title={item.title}
                      releaseDate={item.release_date}
                      className="watchlist-card__poster"
                    />

                    <div className="watchlist-card__body">
                      <div className="movie-meta-strip">
                        {item.priority && (
                          <span
                            className={`priority-badge priority-badge--${item.priority}`}
                            aria-label={`優先度: ${priorityLabel(item.priority)}`}
                          >
                            {priorityLabel(item.priority)}
                          </span>
                        )}
                        {item.planned_format && (
                          <span className="editorial-chip">
                            {item.planned_format}
                          </span>
                        )}
                        {item.added_date && (
                          <span className="movie-meta-date">
                            追加 {formatDotDate(item.added_date)}
                          </span>
                        )}
                      </div>

                      <div className="movie-editorial-card__heading">
                        <h2 className="movie-editorial-card__title">
                          {item.title}
                        </h2>
                        {item.original_title &&
                          item.original_title !== item.title && (
                            <span className="movie-editorial-card__orig">
                              {item.original_title}
                            </span>
                          )}
                      </div>

                      {subMetaParts.length > 0 && (
                        <div className="movie-editorial-card__submeta">
                          {subMetaParts.join(' · ')}
                        </div>
                      )}

                      {streamingInfo && (
                        <div className="streaming-strip" aria-label="日本国内の配信状況">
                          <div className="streaming-strip__chips">
                            {streamingInfo.flatrate.map((svc) => (
                              <span
                                key={`flat-${svc}`}
                                className="streaming-chip streaming-chip--flatrate"
                              >
                                見放題: {svc}
                              </span>
                            ))}
                            {streamingInfo.rent.length > 0 && (
                              <span className="streaming-chip streaming-chip--rent">
                                レンタル可: {streamingInfo.rent.slice(0, 2).join(' / ')}
                                {streamingInfo.rent.length > 2
                                  ? ` +${streamingInfo.rent.length - 2}`
                                  : ''}
                              </span>
                            )}
                            {streamingInfo.flatrate.length === 0 &&
                              streamingInfo.rent.length === 0 &&
                              streamingInfo.buy.length > 0 && (
                                <span className="streaming-chip">
                                  購入可: {streamingInfo.buy.slice(0, 2).join(' / ')}
                                </span>
                              )}
                            {streamingInfo.flatrate.length === 0 &&
                              streamingInfo.rent.length === 0 &&
                              streamingInfo.buy.length === 0 && (
                                <span className="streaming-chip">
                                  見放題配信なし
                                </span>
                              )}
                          </div>

                          {(streamingInfo.note || checkedLabel || safeSources.length > 0) && (
                            <div className="streaming-strip__meta">
                              {streamingInfo.note && (
                                <span className="streaming-strip__note">
                                  {streamingInfo.note}
                                </span>
                              )}
                              {checkedLabel && (
                                <span className="streaming-strip__checked">
                                  確認 {checkedLabel}
                                </span>
                              )}
                              {safeSources.map((src) => (
                                <a
                                  key={src.url}
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="streaming-source-link"
                                >
                                  {src.title} ↗
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {moodChips.length > 0 && (
                        <div className="watchlist-card__moods">
                          {moodChips.map((chip) => (
                            <span key={chip} className="mood-tag">
                              #{chip}
                            </span>
                          ))}
                        </div>
                      )}

                      {item.note && (
                        <p className="watchlist-card__note">{item.note}</p>
                      )}

                      {isConfirming ? (
                        <div
                          className="confirm-strip confirm-strip--inline"
                          role="alertdialog"
                          aria-label="Watchlist 削除確認"
                        >
                          <span className="confirm-strip__text">
                            「{item.title}」を削除しますか？
                          </span>
                          <div className="confirm-strip__actions">
                            <button
                              id={`btn-confirm-del-wl-${item.id}`}
                              type="button"
                              className="btn btn--danger btn--compact"
                              disabled={deleteTimer.isRunning}
                              onClick={() => void handleConfirmDelete(item)}
                            >
                              <span>
                                {deleteTimer.isRunning ? '削除中...' : '削除する'}
                              </span>
                              {deleteTimer.isRunning && (
                                <span className="elapsed-badge">
                                  {deleteTimer.formattedElapsed}
                                </span>
                              )}
                            </button>
                            <button
                              id={`btn-cancel-del-wl-${item.id}`}
                              type="button"
                              className="btn btn--secondary btn--compact"
                              disabled={deleteTimer.isRunning}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              キャンセル
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="watchlist-card__actions">
                          <button
                            id={`btn-promote-wl-${item.id}`}
                            type="button"
                            className="btn btn--secondary watchlist-card__promote-btn"
                            onClick={() => {
                              setActionNotice(null);
                              setPromotingItem(item);
                            }}
                          >
                            観た！ログへ移す
                          </button>
                          <button
                            id={`btn-check-streaming-${item.id}`}
                            type="button"
                            className="btn btn--secondary btn--compact"
                            disabled={checkingItemId !== null}
                            onClick={() => void handleCheckStreaming(item)}
                          >
                            <span>
                              {isCheckingThis ? '確認中...' : '配信確認'}
                            </span>
                            {isCheckingThis && (
                              <span className="elapsed-badge" aria-live="polite">
                                {streamingTimer.formattedElapsed}
                              </span>
                            )}
                          </button>
                          <button
                            id={`btn-edit-wl-${item.id}`}
                            type="button"
                            className="btn btn--ghost"
                            onClick={() => {
                              setActionNotice(null);
                              setEditingItem(item);
                            }}
                          >
                            編集
                          </button>
                          <button
                            id={`btn-delete-wl-${item.id}`}
                            type="button"
                            className="btn btn--ghost btn--danger-text"
                            onClick={() => setConfirmDeleteId(item.id)}
                          >
                            削除
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {(isAdding || editingItem) && (
        <WatchlistFormModal
          settings={settings}
          existingItem={editingItem}
          onClose={() => {
            setIsAdding(false);
            setEditingItem(null);
          }}
          onSave={saveWatchlistItem}
        />
      )}

      {promotingItem && (
        <MovieFormModal
          settings={settings}
          promotingWatchlist={promotingItem}
          onClose={() => setPromotingItem(null)}
          onSaveMovie={saveMovie}
          onPromoteWatchlist={async (watchlistId, overrides) => {
            const created = await promoteWatchlistToMovie(watchlistId, overrides);
            if (tonightPick?.watchlist_id === watchlistId) {
              setTonightPick(null);
            }
            setActionNotice(
              `「${created.title}」を鑑賞ログへ移動しました（「ログ」タブで確認できます）。`
            );
            return created;
          }}
        />
      )}
    </section>
  );
}
