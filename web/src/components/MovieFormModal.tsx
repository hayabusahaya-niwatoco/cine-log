import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { GasClientError } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import type {
  ConnectionSettings,
  Movie,
  TmdbMovieDetail,
  WatchlistItem
} from '../types/models';
import { isUnknownWatchedDate } from '../types/models';
import {
  getTodayJstYmd,
  sanitizePosterUrl,
  splitTagTokens
} from '../utils/urlSafety';
import { PosterImage } from './PosterImage';
import { StarRatingSelector } from './StarRating';
import { TmdbSearchBox } from './TmdbSearchBox';

const WATCH_METHOD_PRESETS = ['映画館', '配信', 'その他'] as const;
const FORMAT_TAG_PRESETS = [
  'IMAX',
  'Dolby Cinema',
  '4DX',
  '35mm',
  '字幕',
  '吹替'
] as const;

interface MovieFormState {
  title: string;
  original_title: string;
  tmdb_id: string;
  poster_url: string;
  release_date: string;
  director: string;
  cast: string;
  genres: string;
  runtime_min: string;
  watched_date: string;
  unknown_date: boolean;
  rating: string;
  one_liner: string;
  memo: string;
  watch_method: string;
  venue_or_service: string;
  format_tags: string;
  mood_tags: string;
  year_best_rank: string;
}

function createInitialState(
  existingMovie?: Movie | null,
  promotingWatchlist?: WatchlistItem | null
): MovieFormState {
  if (existingMovie) {
    const unknown = isUnknownWatchedDate(existingMovie.watched_date);
    return {
      title: existingMovie.title,
      original_title: existingMovie.original_title,
      tmdb_id: existingMovie.tmdb_id,
      poster_url: existingMovie.poster_url,
      release_date: existingMovie.release_date,
      director: existingMovie.director,
      cast: existingMovie.cast,
      genres: existingMovie.genres,
      runtime_min: existingMovie.runtime_min,
      watched_date: unknown ? getTodayJstYmd() : existingMovie.watched_date,
      unknown_date: unknown,
      rating: existingMovie.rating,
      one_liner: existingMovie.one_liner,
      memo: existingMovie.memo,
      watch_method: existingMovie.watch_method || '映画館',
      venue_or_service: existingMovie.venue_or_service,
      format_tags: existingMovie.format_tags,
      mood_tags: existingMovie.mood_tags,
      year_best_rank: existingMovie.year_best_rank
    };
  }

  if (promotingWatchlist) {
    const mappedMethod =
      promotingWatchlist.planned_format === '配信待ち'
        ? '配信'
        : promotingWatchlist.planned_format || '映画館';
    return {
      title: promotingWatchlist.title,
      original_title: promotingWatchlist.original_title,
      tmdb_id: promotingWatchlist.tmdb_id,
      poster_url: promotingWatchlist.poster_url,
      release_date: promotingWatchlist.release_date,
      director: promotingWatchlist.director,
      cast: promotingWatchlist.cast,
      genres: promotingWatchlist.genres,
      runtime_min: promotingWatchlist.runtime_min,
      watched_date: getTodayJstYmd(),
      unknown_date: false,
      rating: '',
      one_liner: '',
      memo: '',
      watch_method: mappedMethod,
      venue_or_service: '',
      format_tags: '',
      mood_tags: promotingWatchlist.mood_tags,
      year_best_rank: ''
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
    watched_date: getTodayJstYmd(),
    unknown_date: false,
    rating: '',
    one_liner: '',
    memo: '',
    watch_method: '映画館',
    venue_or_service: '',
    format_tags: '',
    mood_tags: '',
    year_best_rank: ''
  };
}

interface MovieFormModalProps {
  settings: ConnectionSettings;
  existingMovie?: Movie | null;
  promotingWatchlist?: WatchlistItem | null;
  onClose: () => void;
  onSaveMovie: (
    payload: Partial<Movie> & { title?: string; id?: string }
  ) => Promise<Movie>;
  onPromoteWatchlist?: (
    watchlistId: string,
    movieOverrides: Partial<Movie>
  ) => Promise<Movie>;
}

/**
 * Create / Edit / Watchlist-Promotion Movie Modal.
 * Strictly enforces No-Backdrop-Close and prompts before discarding unsaved edits.
 */
export function MovieFormModal({
  settings,
  existingMovie = null,
  promotingWatchlist = null,
  onClose,
  onSaveMovie,
  onPromoteWatchlist
}: MovieFormModalProps) {
  const initialSnapshot = useMemo(
    () => createInitialState(existingMovie, promotingWatchlist),
    [existingMovie, promotingWatchlist]
  );

  const [form, setForm] = useState<MovieFormState>(initialSnapshot);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const saveTimer = useElapsedTimer();

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initialSnapshot),
    [form, initialSnapshot]
  );

  function updateField<K extends keyof MovieFormState>(
    key: K,
    value: MovieFormState[K]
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

  function handleToggleFormatTag(tag: string) {
    const tokens = splitTagTokens(form.format_tags);
    const exists = tokens.some((t) => t.toLowerCase() === tag.toLowerCase());
    const nextTokens = exists
      ? tokens.filter((t) => t.toLowerCase() !== tag.toLowerCase())
      : [...tokens, tag];
    updateField('format_tags', nextTokens.join(','));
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

    const resolvedWatchedDate = form.unknown_date
      ? existingMovie?.watched_date === '1900-01-01'
        ? '1900-01-01'
        : ''
      : form.watched_date.trim();

    const isTriageConfirm = Boolean(existingMovie && existingMovie.status === 'inbox');

    const payload: Partial<Movie> & { title: string; id?: string } = {
      ...(existingMovie ? { id: existingMovie.id } : {}),
      status: isTriageConfirm ? 'logged' : existingMovie?.status ?? 'logged',
      source: existingMovie?.source ?? 'manual',
      ...(existingMovie?.gmail_message_id
        ? { gmail_message_id: existingMovie.gmail_message_id }
        : {}),
      title: trimmedTitle,
      original_title: form.original_title.trim(),
      tmdb_id: form.tmdb_id.trim(),
      poster_url: safePoster,
      release_date: form.release_date.trim(),
      director: form.director.trim(),
      cast: form.cast.trim(),
      genres: form.genres.trim(),
      runtime_min: form.runtime_min.trim(),
      watched_date: resolvedWatchedDate,
      rating: form.rating.trim(),
      one_liner: form.one_liner.trim(),
      memo: form.memo.trim(),
      watch_method: form.watch_method.trim(),
      venue_or_service: form.venue_or_service.trim(),
      format_tags: form.format_tags.trim(),
      mood_tags: form.mood_tags.trim(),
      year_best_rank: form.year_best_rank.trim()
    };

    try {
      await saveTimer.runWithTimer(async () => {
        if (promotingWatchlist && onPromoteWatchlist) {
          await onPromoteWatchlist(promotingWatchlist.id, payload);
        } else {
          await onSaveMovie(payload);
        }
      });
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

  const isTriageConfirm = Boolean(existingMovie && existingMovie.status === 'inbox');
  const activeFormatTokens = splitTagTokens(form.format_tags);
  const modalTitle = promotingWatchlist
    ? '観た！ログへ移す'
    : isTriageConfirm
      ? '鑑賞ログを確定する'
      : existingMovie
        ? '鑑賞ログを編集'
        : '映画を記録する';

  return (
    /* Mandatory UX Guardrail: NEVER attach onClick={onClose} to backdrop */
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal-panel modal-panel--form"
        role="dialog"
        aria-modal="true"
        aria-labelledby="movie-form-modal-title"
      >
        <header className="modal-header">
          <div>
            <div className="modal-header__eyebrow">
              <span className="accent-dot" aria-hidden="true" />
              <span>
                {promotingWatchlist
                  ? 'PROMOTE FROM WATCHLIST'
                  : isTriageConfirm
                    ? 'POST-THEATER TRIAGE'
                    : existingMovie
                      ? 'EDIT ARCHIVE ENTRY'
                      : 'NEW ARCHIVE ENTRY'}
              </span>
            </div>
            <h2 id="movie-form-modal-title" className="modal-header__title">
              {modalTitle}
            </h2>
          </div>
          <button
            id="btn-close-movie-form"
            type="button"
            className="modal-close-btn"
            aria-label="モーダルを閉じる"
            disabled={saveTimer.isRunning}
            onClick={handleRequestClose}
          >
            ×
          </button>
        </header>

        <form id="movie-log-form" className="modal-body form-stack" onSubmit={handleSubmit}>
          {promotingWatchlist && (
            <div className="promotion-callout">
              <div className="promotion-callout__title">
                Watchlist から「{promotingWatchlist.title}」のメタデータを引き継ぎました
              </div>
              {promotingWatchlist.note && (
                <p className="promotion-callout__note">
                  Watchlist メモ: {promotingWatchlist.note}
                </p>
              )}
            </div>
          )}

          {isTriageConfirm && existingMovie && (
            <div className="promotion-callout">
              <div className="promotion-callout__title">
                Gmail 予約チケットから自動取込された候補です（保存すると鑑賞ログとして確定します）
              </div>
              <p className="promotion-callout__note">
                {[
                  existingMovie.watched_date ? `鑑賞日: ${existingMovie.watched_date}` : '',
                  existingMovie.venue_or_service ? `劇場: ${existingMovie.venue_or_service}` : '',
                  existingMovie.format_tags ? `形式: ${existingMovie.format_tags}` : ''
                ]
                  .filter(Boolean)
                  .join(' / ')}
              </p>
            </div>
          )}

          <TmdbSearchBox
            settings={settings}
            initialQuery={form.title}
            linkedTmdbId={form.tmdb_id}
            originalTitleForRetry={form.original_title}
            onApplyDetail={handleApplyTmdbDetail}
            onUnlinkTmdb={() => updateField('tmdb_id', '')}
            idPrefix="movie-form-tmdb"
          />

          {/* Practical Viewing Context */}
          <fieldset className="form-section">
            <legend className="form-section__legend">鑑賞情報・評価</legend>

            <div className="form-grid-2">
              <div className="field-group">
                <div className="field-label-row">
                  <label htmlFor="movie-input-watched-date" className="field-label">
                    鑑賞日
                  </label>
                  <label className="inline-check">
                    <input
                      id="movie-check-unknown-date"
                      type="checkbox"
                      checked={form.unknown_date}
                      onChange={(e) => updateField('unknown_date', e.target.checked)}
                    />
                    <span>日付不明</span>
                  </label>
                </div>
                <input
                  id="movie-input-watched-date"
                  type="date"
                  className="text-input"
                  disabled={form.unknown_date}
                  value={form.watched_date}
                  onChange={(e) => updateField('watched_date', e.target.value)}
                />
                {form.unknown_date && (
                  <span className="field-hint">
                    「日付不明」として記録され、年別アーカイブや今年の鑑賞本数母数からは除外されます。
                  </span>
                )}
              </div>

              <div className="field-group">
                <span className="field-label">評価 (★1〜5)</span>
                <StarRatingSelector
                  value={form.rating}
                  onChange={(val) => updateField('rating', val)}
                  idPrefix="movie-form-rating"
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="movie-input-watch-method" className="field-label">
                  鑑賞方法
                </label>
                <div className="chip-selector-row" role="group" aria-label="鑑賞方法の選択">
                  {WATCH_METHOD_PRESETS.map((preset) => {
                    const active = form.watch_method === preset;
                    return (
                      <button
                        key={preset}
                        id={`movie-method-${preset}`}
                        type="button"
                        aria-pressed={active}
                        className={`chip-toggle ${active ? 'chip-toggle--active' : ''}`.trim()}
                        onClick={() => updateField('watch_method', preset)}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
                <input
                  id="movie-input-watch-method"
                  type="text"
                  className="text-input"
                  placeholder="映画館 / 配信 / その他（試写・BD/DVDなど自由入力可）"
                  value={form.watch_method}
                  onChange={(e) => updateField('watch_method', e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="movie-input-venue" className="field-label">
                  劇場名・配信サービス名
                </label>
                <input
                  id="movie-input-venue"
                  type="text"
                  className="text-input"
                  placeholder="例: TOHOシネマズ日比谷 / U-NEXT / Netflix"
                  value={form.venue_or_service}
                  onChange={(e) => updateField('venue_or_service', e.target.value)}
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="movie-input-format-tags" className="field-label">
                上映フォーマットタグ
              </label>
              <div className="chip-selector-row" role="group" aria-label="フォーマットクイック選択">
                {FORMAT_TAG_PRESETS.map((tag) => {
                  const active = activeFormatTokens.some(
                    (t) => t.toLowerCase() === tag.toLowerCase()
                  );
                  return (
                    <button
                      key={tag}
                      id={`movie-format-chip-${tag}`}
                      type="button"
                      aria-pressed={active}
                      className={`chip-toggle chip-toggle--sm ${
                        active ? 'chip-toggle--active' : ''
                      }`.trim()}
                      onClick={() => handleToggleFormatTag(tag)}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
              <input
                id="movie-input-format-tags"
                type="text"
                className="text-input"
                placeholder="カンマ区切りで自由入力可（例: IMAX,字幕）"
                value={form.format_tags}
                onChange={(e) => updateField('format_tags', e.target.value)}
              />
            </div>

            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="movie-input-mood-tags" className="field-label">
                  ムード・印象タグ
                </label>
                <input
                  id="movie-input-mood-tags"
                  type="text"
                  className="text-input"
                  placeholder="例: 余韻, 音響体験, 静かな夜"
                  value={form.mood_tags}
                  onChange={(e) => updateField('mood_tags', e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="movie-select-year-rank" className="field-label">
                  年間ベスト順位（任意）
                </label>
                <select
                  id="movie-select-year-rank"
                  className="text-input"
                  value={form.year_best_rank}
                  onChange={(e) => updateField('year_best_rank', e.target.value)}
                >
                  <option value="">指定なし</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((rank) => (
                    <option key={rank} value={String(rank)}>
                      年間ベスト 第{rank}位
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </fieldset>

          {/* 2-Layer Review */}
          <fieldset className="form-section">
            <legend className="form-section__legend">2層レビュー・鑑賞メモ</legend>

            <div className="field-group">
              <label htmlFor="movie-input-one-liner" className="field-label">
                ひとこと感想（一覧に表示）
              </label>
              <input
                id="movie-input-one-liner"
                type="text"
                className="text-input"
                placeholder="作品の印象を一行で（空欄の場合は詳細メモの先頭2行が自動表示されます）"
                value={form.one_liner}
                onChange={(e) => updateField('one_liner', e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="movie-input-memo" className="field-label">
                詳細メモ・ネタバレ（詳細画面に表示）
              </label>
              <textarea
                id="movie-input-memo"
                rows={5}
                className="text-input text-area"
                placeholder="心に残ったシーン、演出、ネタバレを含む感想などを自由に記録..."
                value={form.memo}
                onChange={(e) => updateField('memo', e.target.value)}
              />
            </div>
          </fieldset>

          {/* Work Metadata */}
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
                    <label htmlFor="movie-input-title" className="field-label">
                      タイトル（必須）
                    </label>
                    <input
                      id="movie-input-title"
                      type="text"
                      required
                      className="text-input"
                      placeholder="邦題または表示タイトル"
                      value={form.title}
                      onChange={(e) => updateField('title', e.target.value)}
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="movie-input-original-title" className="field-label">
                      原題
                    </label>
                    <input
                      id="movie-input-original-title"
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
                    <label htmlFor="movie-input-director" className="field-label">
                      監督
                    </label>
                    <input
                      id="movie-input-director"
                      type="text"
                      className="text-input"
                      placeholder="監督名"
                      value={form.director}
                      onChange={(e) => updateField('director', e.target.value)}
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="movie-input-cast" className="field-label">
                      主要キャスト
                    </label>
                    <input
                      id="movie-input-cast"
                      type="text"
                      className="text-input"
                      placeholder="出演者1、出演者2、出演者3"
                      value={form.cast}
                      onChange={(e) => updateField('cast', e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-grid-3">
                  <div className="field-group">
                    <label htmlFor="movie-input-release-date" className="field-label">
                      公開日
                    </label>
                    <input
                      id="movie-input-release-date"
                      type="text"
                      className="text-input"
                      placeholder="例: 2024-03-15"
                      value={form.release_date}
                      onChange={(e) => updateField('release_date', e.target.value)}
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="movie-input-runtime" className="field-label">
                      上映時間（分）
                    </label>
                    <input
                      id="movie-input-runtime"
                      type="text"
                      inputMode="numeric"
                      className="text-input"
                      placeholder="例: 124"
                      value={form.runtime_min}
                      onChange={(e) =>
                        updateField('runtime_min', e.target.value.replace(/[^\d]/g, ''))
                      }
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="movie-input-genres" className="field-label">
                      ジャンル
                    </label>
                    <input
                      id="movie-input-genres"
                      type="text"
                      className="text-input"
                      placeholder="例: ドラマ,SF"
                      value={form.genres}
                      onChange={(e) => updateField('genres', e.target.value)}
                    />
                  </div>
                </div>

                <div className="field-group">
                  <label htmlFor="movie-input-poster-url" className="field-label">
                    ポスター画像 URL（任意）
                  </label>
                  <input
                    id="movie-input-poster-url"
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
                  id="btn-confirm-discard-movie"
                  type="button"
                  className="btn btn--danger"
                  onClick={onClose}
                >
                  破棄して閉じる
                </button>
                <button
                  id="btn-keep-editing-movie"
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
              id="btn-cancel-movie-form"
              type="button"
              className="btn btn--secondary"
              disabled={saveTimer.isRunning}
              onClick={handleRequestClose}
            >
              キャンセル
            </button>
            <button
              id="btn-submit-movie-form"
              type="submit"
              form="movie-log-form"
              className="btn btn--primary"
              disabled={saveTimer.isRunning}
            >
              <span>
                {saveTimer.isRunning
                  ? '保存中...'
                  : promotingWatchlist
                    ? 'ログへ移す'
                    : isTriageConfirm
                      ? '確定してログへ保存'
                      : '保存'}
              </span>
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
