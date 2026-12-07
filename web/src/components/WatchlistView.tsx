import { useMemo, useState } from 'react';
import { GasClientError } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import { useCineLogStore } from '../state/CineLogContext';
import type { WatchlistItem, WatchlistPriority } from '../types/models';
import {
  formatDotDate,
  splitTagTokens
} from '../utils/urlSafety';
import { MovieFormModal } from './MovieFormModal';
import { PosterImage } from './PosterImage';
import {
  PLANNED_FORMAT_PRESETS,
  WatchlistFormModal
} from './WatchlistFormModal';

type WatchlistSortMode = 'added_desc' | 'priority_desc';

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
 * Goodpatch Practical Editorial UI — `Watchlist` Tab.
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
    promoteWatchlistToMovie
  } = useCineLogStore();

  const [keyword, setKeyword] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [formatFilter, setFormatFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<WatchlistSortMode>('added_desc');

  const [isAdding, setIsAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<WatchlistItem | null>(null);
  const [promotingItem, setPromotingItem] = useState<WatchlistItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deleteTimer = useElapsedTimer();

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

  const summaryCounts = useMemo(() => {
    let highCount = 0;
    let theaterCount = 0;
    let waitingStreamCount = 0;
    for (const w of watchlist) {
      if (w.priority === 'high') highCount += 1;
      if (w.planned_format === '映画館') theaterCount += 1;
      if (w.planned_format === '配信待ち') waitingStreamCount += 1;
    }
    return {
      total: watchlist.length,
      highCount,
      theaterCount,
      waitingStreamCount
    };
  }, [watchlist]);

  const filteredWatchlist = useMemo(() => {
    const q = keyword.trim().toLowerCase();

    return watchlist
      .filter((item) => {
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
            item.planned_format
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
  }, [formatFilter, keyword, priorityFilter, sortMode, watchlist]);

  const hasActiveFilters =
    keyword.trim() !== '' || priorityFilter !== 'all' || formatFilter !== 'all';

  function resetFilters() {
    setKeyword('');
    setPriorityFilter('all');
    setFormatFilter('all');
  }

  async function handleConfirmDelete(item: WatchlistItem) {
    setDeleteError(null);
    try {
      await deleteTimer.runWithTimer(() => removeWatchlistItem(item.id));
      setConfirmDeleteId(null);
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
          {/* Watchlist Filter & Sort Controls */}
          <div className="watchlist-filter-panel" aria-label="Watchlist 絞り込みと並び替え">
            <div className="watchlist-filter-panel__row">
              <input
                id="watchlist-search-input"
                type="search"
                className="text-input watchlist-filter-panel__search"
                placeholder="タイトル・監督・メモ・気分タグで検索..."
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
                  : '検索条件や優先度・予定形式フィルタを変更してみてください。'}
              </p>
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
