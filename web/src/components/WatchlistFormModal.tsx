import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { GasClientError } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import type {
  ConnectionSettings,
  TmdbMovieDetail,
  WatchlistItem,
  WatchlistPriority
} from '../types/models';
import { getTodayJstYmd, sanitizePosterUrl } from '../utils/urlSafety';
import { PosterImage } from './PosterImage';
import { TmdbSearchBox } from './TmdbSearchBox';

export const PLANNED_FORMAT_PRESETS = [
  '映画館',
  '配信',
  '配信待ち',
  'その他'
] as const;

const PRIORITY_OPTIONS: Array<{ value: WatchlistPriority; label: string }> = [
  { value: 'high', label: '高' },
  { value: 'medium', label: '中' },
  { value: 'low', label: '低' },
  { value: '', label: '未指定' }
];

interface WatchlistFormState {
  title: string;
  original_title: string;
  tmdb_id: string;
  poster_url: string;
  release_date: string;
  director: string;
  cast: string;
  genres: string;
  runtime_min: string;
  added_date: string;
  priority: WatchlistPriority;
  planned_format: string;
  mood_tags: string;
  note: string;
}

function createInitialWatchlistState(
  existingItem?: WatchlistItem | null
): WatchlistFormState {
  if (existingItem) {
    return {
      title: existingItem.title,
      original_title: existingItem.original_title,
      tmdb_id: existingItem.tmdb_id,
      poster_url: existingItem.poster_url,
      release_date: existingItem.release_date,
      director: existingItem.director,
      cast: existingItem.cast,
      genres: existingItem.genres,
      runtime_min: existingItem.runtime_min,
      added_date: existingItem.added_date || getTodayJstYmd(),
      priority: existingItem.priority,
      planned_format: existingItem.planned_format,
      mood_tags: existingItem.mood_tags,
      note: existingItem.note
    };
  }

  return {
    title: '',
    original_title: '',
    tmdb_id: '',
    poster_url: '',
    release_date: '',
    director: '',
    cast: '',
    genres: '',
    runtime_min: '',
    added_date: getTodayJstYmd(),
    priority: 'medium',
    planned_format: '映画館',
    mood_tags: '',
    note: ''
  };
}

interface WatchlistFormModalProps {
  settings: ConnectionSettings;
  existingItem?: WatchlistItem | null;
  onClose: () => void;
  onSave: (
    payload: Partial<WatchlistItem> & { title?: string; id?: string }
  ) => Promise<WatchlistItem>;
}

/**
 * Add / Edit Watchlist Modal with TMDb autocomplete, `配信待ち`/`映画館`/`配信` presets + free input,
 * and strict No-Backdrop-Close guard.
 */
export function WatchlistFormModal({
  settings,
  existingItem = null,
  onClose,
  onSave
}: WatchlistFormModalProps) {
  const initialSnapshot = useMemo(
    () => createInitialWatchlistState(existingItem),
    [existingItem]
  );

  const [form, setForm] = useState<WatchlistFormState>(initialSnapshot);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const saveTimer = useElapsedTimer();

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initialSnapshot),
    [form, initialSnapshot]
  );

  function updateField<K extends keyof WatchlistFormState>(
    key: K,
    value: WatchlistFormState[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setConfirmDiscard(false);
  }

  const handleRequestClose = useCallback(() => {
    if (saveTimer.isRunning) {
      return;
    }
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }, [isDirty, onClose, saveTimer.isRunning]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleRequestClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRequestClose]);

  function handleApplyTmdbDetail(detail: TmdbMovieDetail) {
    setForm((prev) => ({
      ...prev,
      title: detail.title || prev.title,
      original_title: detail.original_title || prev.original_title,
      tmdb_id: detail.tmdb_id,
      poster_url: detail.poster_url || prev.poster_url,
      release_date: detail.release_date || prev.release_date,
      director: detail.director || prev.director,
      cast: detail.cast || prev.cast,
      genres: detail.genres || prev.genres,
      runtime_min: detail.runtime_min || prev.runtime_min
    }));
    setConfirmDiscard(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    const trimmedTitle = form.title.trim();
    if (!trimmedTitle) {
      setSubmitError('作品タイトルを入力してください。');
      return;
    }

    const rawPoster = form.poster_url.trim();
    const safePoster = sanitizePosterUrl(rawPoster);
    if (rawPoster && !safePoster) {
      setSubmitError(
        'ポスター画像 URL は http:// または https:// で始まる有効な URL を指定してください。'
      );
      return;
    }

    const payload: Partial<WatchlistItem> & { title: string; id?: string } = {
      ...(existingItem ? { id: existingItem.id } : {}),
      title: trimmedTitle,
      original_title: form.original_title.trim(),
      tmdb_id: form.tmdb_id.trim(),
      poster_url: safePoster,
      release_date: form.release_date.trim(),
      director: form.director.trim(),
      cast: form.cast.trim(),
      genres: form.genres.trim(),
      runtime_min: form.runtime_min.trim(),
      added_date: form.added_date.trim() || getTodayJstYmd(),
      priority: form.priority,
      planned_format: form.planned_format.trim(),
      mood_tags: form.mood_tags.trim(),
      note: form.note.trim()
    };

    try {
      await saveTimer.runWithTimer(() => onSave(payload));
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : '保存中にエラーが発生しました。'
      );
    }
  }

  return (
    /* Mandatory UX Guardrail: NEVER close on backdrop click */
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal-panel modal-panel--form"
        role="dialog"
        aria-modal="true"
        aria-labelledby="watchlist-form-modal-title"
      >
        <header className="modal-header">
          <div>
            <div className="modal-header__eyebrow">
              <span className="accent-dot" aria-hidden="true" />
              <span>{existingItem ? 'EDIT WATCHLIST ITEM' : 'ADD TO WATCHLIST'}</span>
            </div>
            <h2 id="watchlist-form-modal-title" className="modal-header__title">
              {existingItem ? 'Watchlist を編集' : 'Watchlist に追加'}
            </h2>
          </div>
          <button
            id="btn-close-watchlist-form"
            type="button"
            className="modal-close-btn"
            aria-label="モーダルを閉じる"
            disabled={saveTimer.isRunning}
            onClick={handleRequestClose}
          >
            ×
          </button>
        </header>

        <form
          id="watchlist-item-form"
          className="modal-body form-stack"
          onSubmit={handleSubmit}
        >
          <TmdbSearchBox
            settings={settings}
            initialQuery={form.title}
            linkedTmdbId={form.tmdb_id}
            originalTitleForRetry={form.original_title}
            onApplyDetail={handleApplyTmdbDetail}
            onUnlinkTmdb={() => updateField('tmdb_id', '')}
            idPrefix="watchlist-form-tmdb"
          />

          <fieldset className="form-section">
            <legend className="form-section__legend">優先度・鑑賞予定</legend>

            <div className="form-grid-2">
              <div className="field-group">
                <span className="field-label">優先度</span>
                <div className="chip-selector-row" role="radiogroup" aria-label="優先度">
                  {PRIORITY_OPTIONS.map((opt) => {
                    const active = form.priority === opt.value;
                    return (
                      <button
                        key={opt.label}
                        id={`watchlist-priority-${opt.value || 'none'}`}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`chip-toggle ${active ? 'chip-toggle--active' : ''}`.trim()}
                        onClick={() => updateField('priority', opt.value)}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="watchlist-input-added-date" className="field-label">
                  追加日
                </label>
                <input
                  id="watchlist-input-added-date"
                  type="date"
                  className="text-input"
                  value={form.added_date}
                  onChange={(e) => updateField('added_date', e.target.value)}
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="watchlist-input-planned-format" className="field-label">
                鑑賞予定形式
              </label>
              <div
                className="chip-selector-row"
                role="group"
                aria-label="鑑賞予定形式の候補"
              >
                {PLANNED_FORMAT_PRESETS.map((preset) => {
                  const active = form.planned_format === preset;
                  return (
                    <button
                      key={preset}
                      id={`watchlist-format-${preset}`}
                      type="button"
                      aria-pressed={active}
                      className={`chip-toggle ${active ? 'chip-toggle--active' : ''}`.trim()}
                      onClick={() =>
                        updateField('planned_format', active ? '' : preset)
                      }
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
              <input
                id="watchlist-input-planned-format"
                type="text"
                className="text-input"
                placeholder="映画館 / 配信 / 配信待ち（名画座・IMAXなど自由入力も可）"
                value={form.planned_format}
                onChange={(e) => updateField('planned_format', e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="watchlist-input-mood-tags" className="field-label">
                観たい気分・ムードタグ
              </label>
              <input
                id="watchlist-input-mood-tags"
                type="text"
                className="text-input"
                placeholder="例: 休日にじっくり, 100分前後, 音響設計"
                value={form.mood_tags}
                onChange={(e) => updateField('mood_tags', e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="watchlist-input-note" className="field-label">
                メモ・気になった理由
              </label>
              <textarea
                id="watchlist-input-note"
                rows={3}
                className="text-input text-area"
                placeholder="おすすめされた経緯、公開劇場メモ、観たいタイミングなど..."
                value={form.note}
                onChange={(e) => updateField('note', e.target.value)}
              />
            </div>
          </fieldset>

          <fieldset className="form-section">
            <legend className="form-section__legend">
              作品メタデータ（TMDb 自動入力・手動編集可）
            </legend>

            <div className="metadata-preview-grid">
              <PosterImage
                posterUrl={form.poster_url}
                title={form.title}
                releaseDate={form.release_date}
                className="metadata-preview-grid__poster"
              />
              <div className="metadata-preview-grid__fields form-stack">
                <div className="form-grid-2">
                  <div className="field-group">
                    <label htmlFor="watchlist-input-title" className="field-label">
                      タイトル（必須）
                    </label>
                    <input
                      id="watchlist-input-title"
                      type="text"
                      required
                      className="text-input"
                      placeholder="邦題または表示タイトル"
                      value={form.title}
                      onChange={(e) => updateField('title', e.target.value)}
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="watchlist-input-orig-title" className="field-label">
                      原題
                    </label>
                    <input
                      id="watchlist-input-orig-title"
                      type="text"
                      className="text-input"
                      placeholder="Original Title"
                      value={form.original_title}
                      onChange={(e) => updateField('original_title', e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field-group">
                    <label htmlFor="watchlist-input-director" className="field-label">
                      監督
                    </label>
                    <input
                      id="watchlist-input-director"
                      type="text"
                      className="text-input"
                      placeholder="監督名"
                      value={form.director}
                      onChange={(e) => updateField('director', e.target.value)}
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="watchlist-input-cast" className="field-label">
                      主要キャスト
                    </label>
                    <input
                      id="watchlist-input-cast"
                      type="text"
                      className="text-input"
                      placeholder="出演者1、出演者2"
                      value={form.cast}
                      onChange={(e) => updateField('cast', e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-grid-3">
                  <div className="field-group">
                    <label htmlFor="watchlist-input-release" className="field-label">
                      公開日
                    </label>
                    <input
                      id="watchlist-input-release"
                      type="text"
                      className="text-input"
                      placeholder="例: 2025-02-21"
                      value={form.release_date}
                      onChange={(e) => updateField('release_date', e.target.value)}
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="watchlist-input-runtime" className="field-label">
                      上映時間（分）
                    </label>
                    <input
                      id="watchlist-input-runtime"
                      type="text"
                      inputMode="numeric"
                      className="text-input"
                      placeholder="例: 139"
                      value={form.runtime_min}
                      onChange={(e) =>
                        updateField('runtime_min', e.target.value.replace(/[^\d]/g, ''))
                      }
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="watchlist-input-genres" className="field-label">
                      ジャンル
                    </label>
                    <input
                      id="watchlist-input-genres"
                      type="text"
                      className="text-input"
                      placeholder="例: ドラマ"
                      value={form.genres}
                      onChange={(e) => updateField('genres', e.target.value)}
                    />
                  </div>
                </div>

                <div className="field-group">
                  <label htmlFor="watchlist-input-poster-url" className="field-label">
                    ポスター画像 URL（任意）
                  </label>
                  <input
                    id="watchlist-input-poster-url"
                    type="url"
                    className="text-input text-input--mono"
                    placeholder="https://image.tmdb.org/t/p/w500/..."
                    value={form.poster_url}
                    onChange={(e) => updateField('poster_url', e.target.value)}
                  />
                </div>
              </div>
            </div>
          </fieldset>

          {submitError && (
            <div className="inline-feedback inline-feedback--error" role="alert">
              {submitError}
            </div>
          )}

          {confirmDiscard && (
            <div className="confirm-strip" role="alertdialog" aria-label="未保存変更の確認">
              <p className="confirm-strip__text">
                未保存の入力内容があります。破棄してモーダルを閉じますか？
              </p>
              <div className="confirm-strip__actions">
                <button
                  id="btn-confirm-discard-watchlist"
                  type="button"
                  className="btn btn--danger"
                  onClick={onClose}
                >
                  破棄して閉じる
                </button>
                <button
                  id="btn-keep-editing-watchlist"
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setConfirmDiscard(false)}
                >
                  編集を続ける
                </button>
              </div>
            </div>
          )}
        </form>

        <footer className="modal-footer">
          <span className="modal-footer__guard-note">
            ※誤閉じ防止のため背景クリックでは閉じません
          </span>
          <div className="modal-footer__right">
            <button
              id="btn-cancel-watchlist-form"
              type="button"
              className="btn btn--secondary"
              disabled={saveTimer.isRunning}
              onClick={handleRequestClose}
            >
              キャンセル
            </button>
            <button
              id="btn-submit-watchlist-form"
              type="submit"
              form="watchlist-item-form"
              className="btn btn--primary"
              disabled={saveTimer.isRunning}
            >
              <span>{saveTimer.isRunning ? '保存中...' : '保存'}</span>
              {saveTimer.isRunning && (
                <span className="elapsed-badge">{saveTimer.formattedElapsed}</span>
              )}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
