import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { GasClientError, getTmdbDetail, searchTmdb } from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import type {
  ConnectionSettings,
  TmdbMovieDetail,
  TmdbSearchCandidate
} from '../types/models';
import { PosterImage } from './PosterImage';

interface TmdbSearchBoxProps {
  settings: ConnectionSettings;
  initialQuery?: string;
  linkedTmdbId: string;
  originalTitleForRetry?: string;
  onApplyDetail: (detail: TmdbMovieDetail) => void;
  onUnlinkTmdb: () => void;
  idPrefix?: string;
}

/**
 * TMDb search & candidate picker with elapsed-second indicators and manual fallback.
 */
export function TmdbSearchBox({
  settings,
  initialQuery = '',
  linkedTmdbId,
  originalTitleForRetry = '',
  onApplyDetail,
  onUnlinkTmdb,
  idPrefix = 'tmdb'
}: TmdbSearchBoxProps) {
  const [query, setQuery] = useState(initialQuery);
  const [year, setYear] = useState('');
  const [candidates, setCandidates] = useState<TmdbSearchCandidate[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);

  const searchTimer = useElapsedTimer();
  const detailTimer = useElapsedTimer();

  const canConnect = settings.demoMode || Boolean(settings.gasUrl && settings.passcode);

  async function runSearch(overrideQuery?: string) {
    const targetQuery = (overrideQuery ?? query).trim();
    if (!targetQuery) {
      setErrorMsg('検索する映画タイトルまたは原題を入力してください。');
      return;
    }
    if (!canConnect) {
      setErrorMsg(
        'GAS 接続が未設定のため TMDb 検索を実行できません。下の各欄へ直接手動入力するか、設定タブを確認してください。'
      );
      return;
    }

    setErrorMsg(null);
    setAppliedNotice(null);

    try {
      const res = await searchTimer.runWithTimer(() =>
        searchTmdb(targetQuery, year.trim() || undefined, settings)
      );
      setCandidates(res.results);
      setHasSearched(true);
    } catch (err) {
      setCandidates([]);
      setHasSearched(true);
      setErrorMsg(
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'TMDb 検索中にエラーが発生しました。下の欄から手動入力で保存できます。'
      );
    }
  }

  async function handleSelectCandidate(candidate: TmdbSearchCandidate) {
    setErrorMsg(null);
    setSelectingId(candidate.tmdb_id);
    try {
      const res = await detailTimer.runWithTimer(() =>
        getTmdbDetail(candidate.tmdb_id, settings, candidate.title)
      );
      onApplyDetail(res.detail);
      setCandidates([]);
      setHasSearched(false);
      setAppliedNotice(
        `「${res.detail.title}」のメタデータを自動入力しました（各項目は手動で調整できます）。`
      );
    } catch (err) {
      // Fallback: apply basic candidate fields even if detail lookup fails
      onApplyDetail({
        tmdb_id: candidate.tmdb_id,
        title: candidate.title,
        original_title: candidate.original_title,
        release_date: candidate.release_date,
        poster_url: candidate.poster_url,
        director: '',
        cast: '',
        genres: '',
        runtime_min: '',
        overview: candidate.overview
      });
      setCandidates([]);
      setHasSearched(false);
      setErrorMsg(
        err instanceof GasClientError
          ? `詳細取得に失敗したため基本情報のみ反映しました: ${err.message}`
          : '詳細取得に失敗したため基本情報のみ反映しました。監督名などは手動で入力してください。'
      );
    } finally {
      setSelectingId(null);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runSearch();
    }
  }

  const trimmedOrig = originalTitleForRetry.trim();
  const showRetryWithOriginal =
    Boolean(trimmedOrig) && trimmedOrig.toLowerCase() !== query.trim().toLowerCase();

  return (
    <div className="tmdb-box">
      <div className="tmdb-box__header">
        <div className="tmdb-box__label-row">
          <span className="tmdb-box__eyebrow">TMDB AUTOCOMPLETE</span>
          {linkedTmdbId ? (
            <span className="tmdb-box__linked">
              <span>TMDb #{linkedTmdbId}</span>
              <button
                id={`${idPrefix}-btn-unlink`}
                type="button"
                className="tmdb-box__text-btn"
                onClick={() => {
                  onUnlinkTmdb();
                  setAppliedNotice(null);
                }}
              >
                紐付け解除
              </button>
            </span>
          ) : (
            <span className="tmdb-box__unlinked">未紐付け（手動保存可）</span>
          )}
        </div>
        <p className="field-hint">
          邦題または原題で検索して監督・キャスト・公開日・上映時間・ポスターを自動補完できます。ヒットしない場合はそのまま下の欄に手動入力してください。
        </p>
      </div>

      <div className="tmdb-box__controls">
        <input
          id={`${idPrefix}-search-query`}
          type="search"
          className="text-input tmdb-box__query-input"
          placeholder="映画タイトル・原題を入力（例: オッペンハイマー / Past Lives）"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <input
          id={`${idPrefix}-search-year`}
          type="text"
          inputMode="numeric"
          maxLength={4}
          className="text-input tmdb-box__year-input"
          placeholder="公開年(任意)"
          aria-label="公開年（任意・4桁）"
          value={year}
          onChange={(e) => setYear(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
          onKeyDown={handleKeyDown}
        />
        <button
          id={`${idPrefix}-btn-search`}
          type="button"
          className="btn btn--secondary tmdb-box__search-btn"
          disabled={searchTimer.isRunning || detailTimer.isRunning}
          onClick={() => void runSearch()}
        >
          <span>{searchTimer.isRunning ? '検索中...' : 'TMDb検索'}</span>
          {searchTimer.isRunning && (
            <span className="elapsed-badge" aria-live="polite">
              {searchTimer.formattedElapsed}
            </span>
          )}
        </button>
      </div>

      {showRetryWithOriginal && (
        <div className="tmdb-box__retry-row">
          <button
            id={`${idPrefix}-btn-retry-original`}
            type="button"
            className="tmdb-box__text-btn"
            onClick={() => {
              setQuery(trimmedOrig);
              void runSearch(trimmedOrig);
            }}
          >
            原題「{trimmedOrig}」で再検索する
          </button>
        </div>
      )}

      {detailTimer.isRunning && (
        <div className="tmdb-box__status" aria-live="polite">
          <span>作品詳細・クレジットを取得中...</span>
          <span className="elapsed-badge">{detailTimer.formattedElapsed}</span>
        </div>
      )}

      {appliedNotice && (
        <div className="inline-feedback inline-feedback--ok" role="status">
          {appliedNotice}
        </div>
      )}

      {errorMsg && (
        <div className="inline-feedback inline-feedback--error" role="alert">
          {errorMsg}
        </div>
      )}

      {hasSearched && !searchTimer.isRunning && candidates.length === 0 && !errorMsg && (
        <div className="tmdb-box__empty">
          一致する候補が見つかりませんでした。原題や公開年を変えて再検索するか、下のフォームへ直接入力して保存してください。
        </div>
      )}

      {candidates.length > 0 && (
        <div className="tmdb-candidates" role="region" aria-label="TMDb 検索候補">
          <div className="tmdb-candidates__header">
            <span>候補を選択して自動入力 ({candidates.length}件)</span>
            <button
              id={`${idPrefix}-btn-close-candidates`}
              type="button"
              className="tmdb-box__text-btn"
              onClick={() => {
                setCandidates([]);
                setHasSearched(false);
              }}
            >
              候補を閉じる
            </button>
          </div>
          <ul className="tmdb-candidates__list">
            {candidates.map((cand) => {
              const isSelecting = selectingId === cand.tmdb_id;
              return (
                <li key={cand.tmdb_id} className="tmdb-candidates__item">
                  <button
                    id={`${idPrefix}-candidate-${cand.tmdb_id}`}
                    type="button"
                    className="tmdb-candidate-btn"
                    disabled={detailTimer.isRunning}
                    onClick={() => void handleSelectCandidate(cand)}
                  >
                    <PosterImage
                      posterUrl={cand.poster_url}
                      title={cand.title}
                      releaseDate={cand.release_date}
                      className="tmdb-candidate-btn__poster"
                      compact
                    />
                    <div className="tmdb-candidate-btn__body">
                      <div className="tmdb-candidate-btn__title">{cand.title}</div>
                      {cand.original_title && cand.original_title !== cand.title && (
                        <div className="tmdb-candidate-btn__orig">
                          {cand.original_title}
                        </div>
                      )}
                      <div className="tmdb-candidate-btn__meta">
                        <span>{cand.release_date || '公開日未詳'}</span>
                        <span>TMDb #{cand.tmdb_id}</span>
                      </div>
                      {cand.overview && (
                        <p className="tmdb-candidate-btn__overview">{cand.overview}</p>
                      )}
                    </div>
                    <span className="tmdb-candidate-btn__action">
                      {isSelecting ? '取得中...' : '反映'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
