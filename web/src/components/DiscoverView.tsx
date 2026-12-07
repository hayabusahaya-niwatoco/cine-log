import { useMemo, useState } from 'react';
import { GasClientError } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import { useCineLogStore } from '../state/CineLogContext';
import type { AiDismissedItem, AiRecommendationItem } from '../types/models';
import { formatCheckedAtLabel, normalizeTitleKey } from '../utils/urlSafety';

interface DiscoverViewProps {
  onOpenSettings: () => void;
  onEnableDemoMode: () => void;
}

const DISMISS_REASON_LABELS: Record<string, string> = {
  not_interested: '興味なし',
  already_watched: '鑑賞済み'
};

function formatDismissReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) {
    return '興味なし';
  }
  return DISMISS_REASON_LABELS[trimmed] ?? trimmed;
}

/**
 * Goodpatch Practical Editorial UI — `発見` (Discover / AI Recommendations) Tab (Step 3).
 * Manual on-demand only to prevent unnecessary Gemini API calls.
 */
export function DiscoverView({
  onOpenSettings,
  onEnableDemoMode
}: DiscoverViewProps) {
  const {
    isReadyToUse,
    movies,
    watchlist,
    aiDismissed,
    lastRecommendations,
    isSyncing,
    syncElapsedFormatted,
    syncError,
    dismissSyncError,
    refreshAll,
    saveWatchlistItem,
    aiRecommend,
    dismissRecommendation,
    deleteDismissed
  } = useCineLogStore();

  const [focusPrompt, setFocusPrompt] = useState(
    () => lastRecommendations?.focus_prompt ?? ''
  );
  const [addedKeys, setAddedKeys] = useState<Set<string>>(() => new Set());
  const [addingTitleKey, setAddingTitleKey] = useState<string | null>(null);
  const [dismissingTitleKey, setDismissingTitleKey] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [isDismissedOpen, setIsDismissedOpen] = useState(false);

  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const recommendTimer = useElapsedTimer();
  const cardActionTimer = useElapsedTimer();

  const highRatedCount = useMemo(
    () =>
      movies.filter((m) => {
        if (m.status !== 'logged') return false;
        const score = Number.parseFloat(m.rating);
        return !Number.isNaN(score) && score >= 4;
      }).length,
    [movies]
  );

  const watchlistTitleKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const item of watchlist) {
      const tk = normalizeTitleKey(item.title);
      const ok = normalizeTitleKey(item.original_title);
      if (tk) keys.add(tk);
      if (ok) keys.add(ok);
    }
    return keys;
  }, [watchlist]);

  const dismissedTitleKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const item of aiDismissed) {
      const tk = normalizeTitleKey(item.title);
      if (tk) keys.add(tk);
    }
    return keys;
  }, [aiDismissed]);

  const visibleRecommendations = useMemo(() => {
    const recs = lastRecommendations?.recommendations ?? [];
    return recs.filter((rec) => {
      const tk = normalizeTitleKey(rec.title);
      const ok = normalizeTitleKey(rec.original_title);
      return !dismissedTitleKeys.has(tk) && !(ok && dismissedTitleKeys.has(ok));
    });
  }, [dismissedTitleKeys, lastRecommendations]);

  const sortedDismissed = useMemo(
    () =>
      aiDismissed
        .slice()
        .sort((a, b) => (b.dismissed_at || '').localeCompare(a.dismissed_at || '')),
    [aiDismissed]
  );

  async function handleRunRecommend() {
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await recommendTimer.runWithTimer(() =>
        aiRecommend({ focus_prompt: focusPrompt.trim() || undefined })
      );
      if (res.recommendations.length === 0) {
        setActionNotice(
          '新しい候補が見つかりませんでした。テーマや気分を変えてもう一度お試しください。'
        );
      } else {
        setActionNotice(
          `${res.recommendations.length} 本のおすすめ作品を更新しました（キャッシュに保存済み）。`
        );
      }
    } catch (err) {
      setActionError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'AI レコメンドの取得中にエラーが発生しました。'
      );
    }
  }

  async function handleAddToWatchlist(rec: AiRecommendationItem) {
    const titleKey = normalizeTitleKey(rec.title);
    setActionError(null);
    setActionNotice(null);
    setAddingTitleKey(titleKey);
    try {
      await cardActionTimer.runWithTimer(() =>
        saveWatchlistItem({
          title: rec.title,
          original_title: rec.original_title,
          director: rec.director,
          release_date: rec.release_year,
          mood_tags: rec.match_tags.join(','),
          note: rec.reason,
          priority: 'medium'
        })
      );
      setAddedKeys((prev) => {
        const next = new Set(prev);
        next.add(titleKey);
        return next;
      });
      setActionNotice(`「${rec.title}」を Watchlist に追加しました。`);
    } catch (err) {
      setActionError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Watchlist への追加中にエラーが発生しました。'
      );
    } finally {
      setAddingTitleKey(null);
    }
  }

  async function handleDismiss(rec: AiRecommendationItem) {
    const titleKey = normalizeTitleKey(rec.title);
    setActionError(null);
    setActionNotice(null);
    setDismissingTitleKey(titleKey);
    try {
      await cardActionTimer.runWithTimer(() =>
        dismissRecommendation({
          title: rec.title,
          reason: 'not_interested'
        })
      );
      setActionNotice(
        `「${rec.title}」を却下リストに追加しました。今後の AI 提案から除外されます。`
      );
    } catch (err) {
      setActionError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : '却下処理中にエラーが発生しました。'
      );
    } finally {
      setDismissingTitleKey(null);
    }
  }

  async function handleRestoreDismissed(item: AiDismissedItem) {
    setActionError(null);
    setActionNotice(null);
    setRestoringId(item.id);
    try {
      await cardActionTimer.runWithTimer(() => deleteDismissed(item.id));
      setActionNotice(`「${item.title}」の却下を取り消しました。`);
    } catch (err) {
      setActionError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : '却下の取り消し中にエラーが発生しました。'
      );
    } finally {
      setRestoringId(null);
    }
  }

  const generatedAtLabel = formatCheckedAtLabel(lastRecommendations?.generated_at);

  return (
    <section aria-labelledby="heading-discover" className="editorial-page">
      <header className="archive-masthead">
        <div className="archive-masthead__top">
          <div>
            <div className="page-header__eyebrow">
              <span className="accent-dot" aria-hidden="true" />
              <span>AI DISCOVERY</span>
            </div>
            <h1 id="heading-discover" className="page-header__title">
              発見
            </h1>
            <p className="page-header__lead">
              高評価ログ（★4以上）と Watchlist の傾向から、まだ出会っていない作品をオンデマンドで厳選します。鑑賞済み・Watchlist・却下済みは自動で除外されます。
            </p>
          </div>

          <div className="archive-masthead__actions">
            {isReadyToUse && (
              <button
                id="btn-sync-discover"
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

        <dl className="editorial-summary-band" aria-label="発見サマリ">
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">参照する高評価ログ</dt>
            <dd className="editorial-summary-band__figure">
              {highRatedCount}
              <span className="editorial-summary-band__unit">本</span>
            </dd>
          </div>
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">現在の提案</dt>
            <dd className="editorial-summary-band__figure">
              {visibleRecommendations.length}
              <span className="editorial-summary-band__unit">本</span>
            </dd>
          </div>
          <div className="editorial-summary-band__item">
            <dt className="editorial-summary-band__label">除外学習済み</dt>
            <dd className="editorial-summary-band__figure">
              {aiDismissed.length}
              <span className="editorial-summary-band__unit">件</span>
            </dd>
          </div>
          {generatedAtLabel && (
            <div className="editorial-summary-band__item">
              <dt className="editorial-summary-band__label">最終生成</dt>
              <dd className="editorial-summary-band__figure editorial-summary-band__figure--meta">
                {generatedAtLabel}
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
              id="btn-dismiss-discover-sync-error"
              type="button"
              className="tmdb-box__text-btn"
              onClick={dismissSyncError}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="inline-feedback inline-feedback--error" role="alert">
          <div className="feedback-row">
            <span>
              <strong>エラー:</strong> {actionError}
            </span>
            <button
              id="btn-dismiss-discover-error"
              type="button"
              className="tmdb-box__text-btn"
              onClick={() => setActionError(null)}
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
              id="btn-dismiss-discover-notice"
              type="button"
              className="tmdb-box__text-btn"
              onClick={() => setActionNotice(null)}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {!isReadyToUse ? (
        <article className="editorial-card">
          <div className="editorial-card__header">
            <h2 className="editorial-card__title">バックエンド未接続</h2>
            <span className="editorial-card__meta">SETUP REQUIRED</span>
          </div>
          <p className="field-hint">
            GAS 接続設定を行うか、<strong>Demo モード</strong> を有効にすると、AI 映画レコメンドや却下リスト学習をすぐに体験できます。
          </p>
          <div className="placeholder-actions">
            <button
              id="btn-discover-goto-settings"
              type="button"
              className="btn btn--primary"
              onClick={onOpenSettings}
            >
              GAS 接続を設定する
            </button>
            <button
              id="btn-discover-enable-demo"
              type="button"
              className="btn btn--secondary"
              onClick={onEnableDemoMode}
            >
              Demo モードで試す
            </button>
          </div>
        </article>
      ) : (
        <div className="discover-workspace">
          {/* Manual On-Demand Prompt Panel */}
          <section className="discover-prompt-panel" aria-label="AI おすすめ検索">
            <div className="discover-prompt-panel__header">
              <div className="tonight-bar__eyebrow">
                <span className="accent-dot" aria-hidden="true" />
                <span>ON-DEMAND CURATION</span>
              </div>
              <span className="discover-prompt-panel__hint">
                ボタンを押したときだけ Gemini API を呼び出し、結果は自動キャッシュされます
              </span>
            </div>

            <div className="discover-prompt-panel__controls">
              <div className="discover-prompt-panel__input-wrap">
                <label htmlFor="discover-focus-input" className="sr-only">
                  希望のテーマ・気分（任意）
                </label>
                <input
                  id="discover-focus-input"
                  type="text"
                  maxLength={200}
                  className="text-input"
                  placeholder="テーマや気分を指定（任意・例: 静かなSF / 90分以内で余韻が残る作品）"
                  value={focusPrompt}
                  onChange={(e) => setFocusPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !recommendTimer.isRunning) {
                      e.preventDefault();
                      void handleRunRecommend();
                    }
                  }}
                />
              </div>

              <button
                id="btn-ai-recommend"
                type="button"
                className="btn btn--primary discover-prompt-panel__cta"
                disabled={recommendTimer.isRunning}
                onClick={() => void handleRunRecommend()}
              >
                <span>
                  {recommendTimer.isRunning ? 'AI が選書中...' : 'AIでおすすめを探す'}
                </span>
                {recommendTimer.isRunning && (
                  <span className="elapsed-badge" aria-live="polite">
                    {recommendTimer.formattedElapsed}
                  </span>
                )}
              </button>
            </div>

            {lastRecommendations?.focus_prompt && (
              <p className="discover-prompt-panel__active-theme">
                前回のリクエスト: 「{lastRecommendations.focus_prompt}」
              </p>
            )}
          </section>

          {/* Curated Recommendation Grid */}
          {visibleRecommendations.length === 0 ? (
            <article className="editorial-card empty-state-card">
              <div className="editorial-card__header">
                <h2 className="editorial-card__title">まだおすすめリストがありません</h2>
                <span className="editorial-card__meta">ON-DEMAND</span>
              </div>
              <p className="field-hint">
                上の「<strong>AIでおすすめを探す</strong>」を押すと、★4以上の高評価ログと Watchlist の傾向をもとに、未鑑賞・未却下の 5 作品を提案します。
              </p>
            </article>
          ) : (
            <section aria-label="AI おすすめ作品リスト" className="discover-grid">
              {visibleRecommendations.map((rec, idx) => {
                const titleKey = normalizeTitleKey(rec.title);
                const origKey = normalizeTitleKey(rec.original_title);
                const isAdded =
                  addedKeys.has(titleKey) ||
                  watchlistTitleKeys.has(titleKey) ||
                  Boolean(origKey && watchlistTitleKeys.has(origKey));
                const isAddingThis = addingTitleKey === titleKey;
                const isDismissingThis = dismissingTitleKey === titleKey;
                const isCardBusy = isAddingThis || isDismissingThis;

                return (
                  <article
                    key={`${titleKey}-${idx}`}
                    className="discover-card"
                  >
                    <div className="discover-card__top">
                      <span className="discover-card__index">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {rec.similar_to && (
                        <span className="discover-similar-pill">
                          『{rec.similar_to}』が好きなあなたへ
                        </span>
                      )}
                    </div>

                    <div className="discover-card__heading">
                      <h2 className="discover-card__title">{rec.title}</h2>
                      {rec.original_title && rec.original_title !== rec.title && (
                        <p className="discover-card__orig">{rec.original_title}</p>
                      )}
                    </div>

                    <div className="discover-card__meta">
                      {rec.director && <span>監督: {rec.director}</span>}
                      {rec.release_year && (
                        <span className="discover-card__year">{rec.release_year}</span>
                      )}
                    </div>

                    {rec.match_tags.length > 0 && (
                      <div className="discover-card__tags">
                        {rec.match_tags.map((tag) => (
                          <span key={tag} className="editorial-chip">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="discover-card__reason">{rec.reason}</p>

                    <div className="discover-card__actions">
                      <button
                        id={`btn-discover-add-watchlist-${idx}`}
                        type="button"
                        className={`btn ${
                          isAdded
                            ? 'btn--secondary discover-card__added-btn'
                            : 'btn--secondary discover-card__add-btn'
                        }`.trim()}
                        disabled={isAdded || isCardBusy}
                        onClick={() => void handleAddToWatchlist(rec)}
                      >
                        <span>
                          {isAddingThis
                            ? '追加中...'
                            : isAdded
                              ? 'Watchlistに追加済み'
                              : '＋ Watchlistに追加'}
                        </span>
                        {isAddingThis && cardActionTimer.isRunning && (
                          <span className="elapsed-badge">
                            {cardActionTimer.formattedElapsed}
                          </span>
                        )}
                      </button>

                      <button
                        id={`btn-discover-dismiss-${idx}`}
                        type="button"
                        className="btn btn--ghost"
                        disabled={isCardBusy}
                        onClick={() => void handleDismiss(rec)}
                      >
                        <span>{isDismissingThis ? '処理中...' : '興味なし'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </section>
          )}

          {/* Collapsible Dismissed History Manager */}
          <section
            className="dismissed-section"
            aria-labelledby="heading-dismissed-list"
          >
            <button
              id="btn-toggle-dismissed-list"
              type="button"
              className="dismissed-section__toggle"
              aria-expanded={isDismissedOpen}
              aria-controls="dismissed-list-panel"
              onClick={() => setIsDismissedOpen((prev) => !prev)}
            >
              <span id="heading-dismissed-list" className="dismissed-section__title">
                却下済みリスト ({sortedDismissed.length}件)
              </span>
              <span className="dismissed-section__chevron" aria-hidden="true">
                {isDismissedOpen ? '閉じる −' : '表示 ＋'}
              </span>
            </button>

            {isDismissedOpen && (
              <div id="dismissed-list-panel" className="dismissed-section__body">
                {sortedDismissed.length === 0 ? (
                  <p className="field-hint">
                    現在、却下済みに登録された作品はありません。
                  </p>
                ) : (
                  <ul className="dismissed-list">
                    {sortedDismissed.map((item) => {
                      const isRestoring = restoringId === item.id;
                      const dismissedDateLabel = formatCheckedAtLabel(item.dismissed_at);

                      return (
                        <li key={item.id} className="dismissed-list__item">
                          <div className="dismissed-list__info">
                            <span className="dismissed-list__title">{item.title}</span>
                            <span className="dismissed-list__meta">
                              <span className="editorial-chip">
                                {formatDismissReason(item.reason)}
                              </span>
                              {dismissedDateLabel && (
                                <span className="movie-meta-date">
                                  {dismissedDateLabel}
                                </span>
                              )}
                            </span>
                          </div>

                          <button
                            id={`btn-restore-dismissed-${item.id}`}
                            type="button"
                            className="btn btn--secondary btn--compact"
                            disabled={isRestoring}
                            onClick={() => void handleRestoreDismissed(item)}
                          >
                            {isRestoring ? '復元中...' : '却下を取り消す'}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
