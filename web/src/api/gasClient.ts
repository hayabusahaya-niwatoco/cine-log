import {
  buildDemoAiRecommendations,
  buildDemoAiViewingProfile,
  buildDemoGeometricSvgPoster,
  buildDemoGmailImportCandidates,
  buildDemoStreamingInfo,
  DEMO_AI_DISMISSED_SEED,
  DEMO_MOVIES_SEED,
  DEMO_SETTINGS_CACHE_SEED,
  DEMO_SVG_POSTERS_SEED,
  DEMO_WATCHLIST_SEED,
  getDemoTmdbCatalogDetail,
  pickDemoTonightMovie,
  searchDemoTmdbCatalog
} from '../data/demoData';
import type {
  AiDismissedItem,
  AiRecommendParams,
  AiRecommendResponse,
  AiViewingProfileParams,
  AiViewingProfileResponse,
  BatchRankUpdateItem,
  BatchUpdateRanksResponse,
  CheckStreamingParams,
  CheckStreamingResult,
  ConnectionSettings,
  DeleteRecordResponse,
  DeleteSvgPosterResponse,
  DismissRecommendationParams,
  DismissRecommendationResponse,
  GasAction,
  GasApiResponse,
  GenerateSvgPosterParams,
  GetSvgPosterResponse,
  GetTmdbDetailResponse,
  GmailSyncResult,
  ListAllResponse,
  MoveWatchlistToMovieResponse,
  Movie,
  PingResponse,
  SearchTmdbResponse,
  SettingsCacheItem,
  SvgPosterResult,
  TonightPickParams,
  TonightPickResult,
  UpsertMovieResponse,
  UpsertWatchlistResponse,
  WatchlistItem,
  WatchlistPriority
} from '../types/models';
import { isUnknownWatchedDate, parseStreamingJpJson } from '../types/models';
import { sanitizeClientSvgMarkup } from '../utils/svgSafety';
import {
  extractWatchedYear,
  getTodayJstYmd,
  normalizeTitleKey
} from '../utils/urlSafety';

const STORAGE_KEY = 'cine_log_v2_connection_v1';
const DEMO_STORE_KEY = 'cine_log_v2_demo_data_v4';

const DEFAULT_SETTINGS: ConnectionSettings = {
  gasUrl: '',
  passcode: '',
  demoMode: false
};

export interface DemoStoreSnapshot {
  movies: Movie[];
  watchlist: WatchlistItem[];
  aiDismissed: AiDismissedItem[];
  settingsCache: SettingsCacheItem[];
  svgPosters: Record<string, string>;
}

export class GasClientError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'GasClientError';
    this.code = code;
  }
}

/**
 * Reads GAS connection & Demo Mode settings from browser localStorage.
 */
export function loadConnectionSettings(): ConnectionSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_SETTINGS };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<ConnectionSettings>;
    return {
      gasUrl: typeof parsed.gasUrl === 'string' ? parsed.gasUrl.trim() : '',
      passcode: typeof parsed.passcode === 'string' ? parsed.passcode : '',
      demoMode: Boolean(parsed.demoMode)
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Persists GAS connection & Demo Mode settings exclusively in browser localStorage.
 */
export function saveConnectionSettings(settings: ConnectionSettings): ConnectionSettings {
  const normalized: ConnectionSettings = {
    gasUrl: settings.gasUrl.trim(),
    passcode: settings.passcode,
    demoMode: Boolean(settings.demoMode)
  };

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  }
  return normalized;
}

/**
 * Clears stored GAS URL and passcode from localStorage while preserving or resetting Demo Mode.
 */
export function clearConnectionCredentials(keepDemoMode = false): ConnectionSettings {
  const next: ConnectionSettings = {
    gasUrl: '',
    passcode: '',
    demoMode: keepDemoMode
  };
  return saveConnectionSettings(next);
}

function createFreshDemoSnapshot(): DemoStoreSnapshot {
  return {
    movies: DEMO_MOVIES_SEED.map((m) => ({ ...m })),
    watchlist: DEMO_WATCHLIST_SEED.map((w) => ({ ...w })),
    aiDismissed: DEMO_AI_DISMISSED_SEED.map((d) => ({ ...d })),
    settingsCache: DEMO_SETTINGS_CACHE_SEED.map((c) => ({ ...c })),
    svgPosters: { ...DEMO_SVG_POSTERS_SEED }
  };
}

/**
 * Loads isolated Demo Mode dataset from localStorage, seeding from fixtures if absent.
 */
export function loadDemoDataset(): DemoStoreSnapshot {
  const defaultSnapshot = createFreshDemoSnapshot();

  if (typeof window === 'undefined') {
    return defaultSnapshot;
  }

  try {
    const raw = window.localStorage.getItem(DEMO_STORE_KEY);
    if (!raw) {
      window.localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(defaultSnapshot));
      return defaultSnapshot;
    }
    const parsed = JSON.parse(raw) as Partial<DemoStoreSnapshot>;
    if (!Array.isArray(parsed.movies) || !Array.isArray(parsed.watchlist)) {
      window.localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(defaultSnapshot));
      return defaultSnapshot;
    }
    const parsedSvgMap =
      parsed.svgPosters && typeof parsed.svgPosters === 'object'
        ? (parsed.svgPosters as Record<string, string>)
        : defaultSnapshot.svgPosters;
    return {
      movies: parsed.movies,
      watchlist: parsed.watchlist,
      aiDismissed: Array.isArray(parsed.aiDismissed)
        ? parsed.aiDismissed
        : defaultSnapshot.aiDismissed,
      settingsCache: Array.isArray(parsed.settingsCache)
        ? parsed.settingsCache
        : defaultSnapshot.settingsCache,
      svgPosters: parsedSvgMap
    };
  } catch {
    return defaultSnapshot;
  }
}

function saveDemoDataset(snapshot: DemoStoreSnapshot): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore quota errors
    }
  }
}

function upsertDemoSettingsCache(
  demo: DemoStoreSnapshot,
  key: string,
  valueObj: unknown,
  nowIso: string
): void {
  const entry: SettingsCacheItem = {
    key,
    value_json: JSON.stringify(valueObj),
    updated_at: nowIso
  };
  const idx = demo.settingsCache.findIndex((c) => c.key === key);
  if (idx >= 0) {
    demo.settingsCache[idx] = entry;
  } else {
    demo.settingsCache.push(entry);
  }
}

/**
 * Resets Demo Mode dataset back to initial fixture state.
 */
export function resetDemoDataset(): DemoStoreSnapshot {
  const fresh = createFreshDemoSnapshot();
  saveDemoDataset(fresh);
  return fresh;
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `demo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizePriority(val: string | undefined): WatchlistPriority {
  const trimmed = (val ?? '').trim().toLowerCase();
  if (trimmed === 'high' || val === '高') return 'high';
  if (trimmed === 'medium' || val === '中') return 'medium';
  if (trimmed === 'low' || val === '低') return 'low';
  return '';
}

function validateGasUrl(urlStr: string): string {
  const trimmed = urlStr.trim();
  if (!trimmed) {
    throw new GasClientError(
      'MISSING_URL',
      'GAS Web App URL (/exec) が設定されていません。'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new GasClientError(
      'INVALID_URL',
      '有効な https:// 形式の GAS Web App URL を入力してください。'
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new GasClientError(
      'INSECURE_URL',
      'GAS Web App URL は https:// で始まる必要があります。'
    );
  }

  return parsed.toString();
}

/**
 * Sends a POST request to GAS using `Content-Type: text/plain; charset=utf-8`
 * to avoid browser CORS preflight and automatically follow GAS 302 redirects.
 */
export async function callGasApi<T extends { ok: true }>(
  action: GasAction,
  payload: Record<string, unknown> = {},
  overrideSettings?: ConnectionSettings
): Promise<T> {
  const settings = overrideSettings ?? loadConnectionSettings();
  const endpoint = validateGasUrl(settings.gasUrl);

  if (!settings.passcode) {
    throw new GasClientError(
      'MISSING_PASSCODE',
      'API パスコードが入力されていません。'
    );
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain; charset=utf-8'
      },
      body: JSON.stringify({
        passcode: settings.passcode,
        action,
        payload
      }),
      redirect: 'follow'
    });
  } catch (err) {
    throw new GasClientError(
      'NETWORK_ERROR',
      `GAS エンドポイントへ接続できませんでした。URL またはデプロイ権限（「全員」）を確認してください。(${
        err instanceof Error ? err.message : String(err)
      })`
    );
  }

  const rawText = await response.text();
  let parsed: GasApiResponse<T>;
  try {
    parsed = JSON.parse(rawText) as GasApiResponse<T>;
  } catch {
    throw new GasClientError(
      'NON_JSON_RESPONSE',
      'GAS から JSON 以外のレスポンスが返されました。URL が /exec で終わっているか、アクセス権限が「全員」になっているか確認してください。'
    );
  }

  if (!parsed || typeof parsed !== 'object' || !('ok' in parsed)) {
    throw new GasClientError(
      'MALFORMED_RESPONSE',
      'GAS レスポンスの形式が不正です。'
    );
  }

  if (!parsed.ok) {
    let message = parsed.message || 'GAS API エラーが発生しました。';
    if (parsed.error === 'UNAUTHORIZED') {
      message = 'パスコードが一致しないか、GAS 側の API_PASSCODE が未設定です。';
    } else if (parsed.error === 'MISSING_TMDB_API_KEY') {
      message =
        'GAS のスクリプトプロパティに TMDB_API_KEY が設定されていません。手動入力で保存するか、GAS 設定を確認してください。';
    } else if (parsed.error === 'MISSING_GEMINI_API_KEY') {
      message =
        'GAS のスクリプトプロパティに GEMINI_API_KEY が設定されていません。GAS 設定を確認してください。';
    } else if (parsed.error === 'MISSING_API_KEYS') {
      message =
        'GAS のスクリプトプロパティに TMDB_API_KEY / GEMINI_API_KEY が設定されていません。';
    } else if (parsed.error === 'GMAIL_UNAVAILABLE') {
      message =
        'GAS 側で Gmail 権限が未承認です。GAS エディタから syncGmailTicketsTrigger を一度実行し、新バージョンで再デプロイしてください。';
    } else if (parsed.error === 'RATING_GUARD') {
      message = parsed.message || 'SVGポスター生成は★4以上の作品のみ利用できます。';
    } else if (parsed.error === 'MISSING_SVG_FOLDER_ID') {
      message =
        'GAS のスクリプトプロパティに SVG_FOLDER_ID が設定されていません。gas/SETUP.md の Step 4 手順を確認してください。';
    } else if (parsed.error === 'DRIVE_UNAVAILABLE' || parsed.error === 'DRIVE_FOLDER_ERROR') {
      message =
        'Google Drive の svg-posters フォルダにアクセスできません。GAS エディタで verifySvgFolderAccess を実行し、新バージョンで再デプロイしてください。';
    } else if (parsed.error === 'FORBIDDEN') {
      message = '指定された SVG ポスターへのアクセス権が確認できませんでした。';
    }
    throw new GasClientError(parsed.error || 'API_ERROR', message);
  }

  return parsed;
}

/**
 * Executes `ping` against GAS, or returns a realistic mock response when Demo Mode is active.
 */
export async function pingBackend(
  overrideSettings?: ConnectionSettings
): Promise<PingResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(360);
    const demo = loadDemoDataset();
    return {
      ok: true,
      isDemoMock: true,
      sheets: {
        movies: { exists: true, count: demo.movies.length },
        watchlist: { exists: true, count: demo.watchlist.length },
        ai_dismissed: { exists: true, count: demo.aiDismissed.length },
        settings_cache: { exists: true, count: demo.settingsCache.length }
      },
      config: {
        hasTmdbKey: true,
        hasGeminiKey: true,
        fastModel: 'gemini-4-hydrogen',
        deepModel: 'gemini-4-hydrogen',
        hasSvgFolder: true
      },
      server_time: new Date().toISOString()
    };
  }

  return callGasApi<PingResponse>('ping', {}, settings);
}

/**
 * Fetches all 4 sheets (or incremental `since` records) from GAS or Demo Mode store.
 */
export async function listAll(
  since?: string,
  overrideSettings?: ConnectionSettings
): Promise<ListAllResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(340);
    const demo = loadDemoDataset();
    return {
      ok: true,
      movies: demo.movies,
      watchlist: demo.watchlist,
      ai_dismissed: demo.aiDismissed,
      settings_cache: demo.settingsCache,
      server_time: new Date().toISOString()
    };
  }

  return callGasApi<ListAllResponse>(
    'list_all',
    since ? { since } : {},
    settings
  );
}

export const fetchAllRecords = listAll;

/**
 * Creates or updates a `Movie` record by UUID.
 */
export async function upsertMovie(
  movieInput: Partial<Movie> & { title?: string; id?: string },
  overrideSettings?: ConnectionSettings
): Promise<UpsertMovieResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(300);
    const demo = loadDemoDataset();
    const nowIso = new Date().toISOString();
    const targetId = (movieInput.id ?? '').trim() || generateClientUuid();
    const existingIdx = demo.movies.findIndex((m) => m.id === targetId);
    const existing = existingIdx >= 0 ? demo.movies[existingIdx] : null;

    if (!existing && !(movieInput.title ?? '').trim()) {
      throw new GasClientError('VALIDATION_ERROR', '作品タイトルを入力してください。');
    }

    const merged: Movie = {
      id: targetId,
      status: movieInput.status ?? existing?.status ?? 'logged',
      source: movieInput.source ?? existing?.source ?? 'manual',
      gmail_message_id: movieInput.gmail_message_id ?? existing?.gmail_message_id ?? '',
      title: (movieInput.title ?? existing?.title ?? '').trim(),
      original_title: (movieInput.original_title ?? existing?.original_title ?? '').trim(),
      tmdb_id: (movieInput.tmdb_id ?? existing?.tmdb_id ?? '').trim(),
      poster_url: (movieInput.poster_url ?? existing?.poster_url ?? '').trim(),
      svg_poster_file_id: movieInput.svg_poster_file_id ?? existing?.svg_poster_file_id ?? '',
      release_date: (movieInput.release_date ?? existing?.release_date ?? '').trim(),
      director: (movieInput.director ?? existing?.director ?? '').trim(),
      cast: (movieInput.cast ?? existing?.cast ?? '').trim(),
      genres: (movieInput.genres ?? existing?.genres ?? '').trim(),
      runtime_min: (movieInput.runtime_min ?? existing?.runtime_min ?? '').trim(),
      watched_date:
        movieInput.watched_date !== undefined
          ? movieInput.watched_date.trim()
          : existing?.watched_date ?? '',
      rating:
        movieInput.rating !== undefined
          ? movieInput.rating.trim()
          : existing?.rating ?? '',
      one_liner:
        movieInput.one_liner !== undefined
          ? movieInput.one_liner.trim()
          : existing?.one_liner ?? '',
      memo:
        movieInput.memo !== undefined
          ? movieInput.memo.trim()
          : existing?.memo ?? '',
      watch_method:
        movieInput.watch_method !== undefined
          ? movieInput.watch_method.trim()
          : existing?.watch_method ?? '',
      venue_or_service:
        movieInput.venue_or_service !== undefined
          ? movieInput.venue_or_service.trim()
          : existing?.venue_or_service ?? '',
      format_tags:
        movieInput.format_tags !== undefined
          ? movieInput.format_tags.trim()
          : existing?.format_tags ?? '',
      mood_tags:
        movieInput.mood_tags !== undefined
          ? movieInput.mood_tags.trim()
          : existing?.mood_tags ?? '',
      year_best_rank:
        movieInput.year_best_rank !== undefined
          ? movieInput.year_best_rank.trim()
          : existing?.year_best_rank ?? '',
      created_at: existing?.created_at ?? nowIso,
      updated_at: nowIso
    };

    if (existingIdx >= 0) {
      demo.movies[existingIdx] = merged;
    } else {
      demo.movies.unshift(merged);
    }
    saveDemoDataset(demo);

    return {
      ok: true,
      movie: merged,
      server_time: nowIso
    };
  }

  return callGasApi<UpsertMovieResponse>('upsert_movie', { movie: movieInput }, settings);
}

/**
 * Deletes a `Movie` record by UUID.
 */
export async function deleteMovie(
  id: string,
  overrideSettings?: ConnectionSettings
): Promise<DeleteRecordResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(260);
    const demo = loadDemoDataset();
    const before = demo.movies.length;
    demo.movies = demo.movies.filter((m) => m.id !== id);
    saveDemoDataset(demo);
    return {
      ok: true,
      id,
      deleted: demo.movies.length < before,
      server_time: new Date().toISOString()
    };
  }

  return callGasApi<DeleteRecordResponse>('delete_movie', { id }, settings);
}

/**
 * Creates or updates a `WatchlistItem` record by UUID.
 */
export async function upsertWatchlist(
  itemInput: Partial<WatchlistItem> & { title?: string; id?: string },
  overrideSettings?: ConnectionSettings
): Promise<UpsertWatchlistResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(300);
    const demo = loadDemoDataset();
    const nowIso = new Date().toISOString();
    const targetId = (itemInput.id ?? '').trim() || generateClientUuid();
    const existingIdx = demo.watchlist.findIndex((w) => w.id === targetId);
    const existing = existingIdx >= 0 ? demo.watchlist[existingIdx] : null;

    if (!existing && !(itemInput.title ?? '').trim()) {
      throw new GasClientError('VALIDATION_ERROR', '作品タイトルを入力してください。');
    }

    const merged: WatchlistItem = {
      id: targetId,
      added_date:
        itemInput.added_date !== undefined
          ? itemInput.added_date.trim()
          : existing?.added_date ?? getTodayJstYmd(),
      title: (itemInput.title ?? existing?.title ?? '').trim(),
      original_title: (itemInput.original_title ?? existing?.original_title ?? '').trim(),
      tmdb_id: (itemInput.tmdb_id ?? existing?.tmdb_id ?? '').trim(),
      poster_url: (itemInput.poster_url ?? existing?.poster_url ?? '').trim(),
      release_date: (itemInput.release_date ?? existing?.release_date ?? '').trim(),
      director: (itemInput.director ?? existing?.director ?? '').trim(),
      cast: (itemInput.cast ?? existing?.cast ?? '').trim(),
      genres: (itemInput.genres ?? existing?.genres ?? '').trim(),
      runtime_min: (itemInput.runtime_min ?? existing?.runtime_min ?? '').trim(),
      mood_tags:
        itemInput.mood_tags !== undefined
          ? itemInput.mood_tags.trim()
          : existing?.mood_tags ?? '',
      priority:
        itemInput.priority !== undefined
          ? normalizePriority(itemInput.priority)
          : existing?.priority ?? '',
      planned_format:
        itemInput.planned_format !== undefined
          ? itemInput.planned_format.trim()
          : existing?.planned_format ?? '',
      note:
        itemInput.note !== undefined
          ? itemInput.note.trim()
          : existing?.note ?? '',
      streaming_jp_json: itemInput.streaming_jp_json ?? existing?.streaming_jp_json ?? '',
      streaming_checked_at:
        itemInput.streaming_checked_at ?? existing?.streaming_checked_at ?? '',
      created_at: existing?.created_at ?? nowIso,
      updated_at: nowIso
    };

    if (existingIdx >= 0) {
      demo.watchlist[existingIdx] = merged;
    } else {
      demo.watchlist.unshift(merged);
    }
    saveDemoDataset(demo);

    return {
      ok: true,
      item: merged,
      server_time: nowIso
    };
  }

  return callGasApi<UpsertWatchlistResponse>(
    'upsert_watchlist',
    { item: itemInput },
    settings
  );
}

export const upsertWatchlistItem = upsertWatchlist;

/**
 * Deletes a `WatchlistItem` record by UUID.
 */
export async function deleteWatchlist(
  id: string,
  overrideSettings?: ConnectionSettings
): Promise<DeleteRecordResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(260);
    const demo = loadDemoDataset();
    const before = demo.watchlist.length;
    demo.watchlist = demo.watchlist.filter((w) => w.id !== id);
    saveDemoDataset(demo);
    return {
      ok: true,
      id,
      deleted: demo.watchlist.length < before,
      server_time: new Date().toISOString()
    };
  }

  return callGasApi<DeleteRecordResponse>('delete_watchlist', { id }, settings);
}

export const deleteWatchlistItem = deleteWatchlist;

/**
 * Atomically promotes a Watchlist item into a logged `Movie` and removes it from Watchlist.
 */
export async function moveWatchlistToMovie(
  watchlistId: string,
  movieOverrides: Partial<Movie> = {},
  overrideSettings?: ConnectionSettings
): Promise<MoveWatchlistToMovieResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(340);
    const demo = loadDemoDataset();
    const watchItem = demo.watchlist.find((w) => w.id === watchlistId);
    if (!watchItem) {
      throw new GasClientError('NOT_FOUND', '対象の Watchlist アイテムが見つかりません。');
    }

    const nowIso = new Date().toISOString();
    const newMovie: Movie = {
      id: generateClientUuid(),
      status: 'logged',
      source: 'manual',
      gmail_message_id: '',
      title: (movieOverrides.title ?? watchItem.title).trim(),
      original_title: (movieOverrides.original_title ?? watchItem.original_title).trim(),
      tmdb_id: (movieOverrides.tmdb_id ?? watchItem.tmdb_id).trim(),
      poster_url: (movieOverrides.poster_url ?? watchItem.poster_url).trim(),
      svg_poster_file_id: '',
      release_date: (movieOverrides.release_date ?? watchItem.release_date).trim(),
      director: (movieOverrides.director ?? watchItem.director).trim(),
      cast: (movieOverrides.cast ?? watchItem.cast).trim(),
      genres: (movieOverrides.genres ?? watchItem.genres).trim(),
      runtime_min: (movieOverrides.runtime_min ?? watchItem.runtime_min).trim(),
      watched_date:
        movieOverrides.watched_date !== undefined
          ? movieOverrides.watched_date.trim()
          : getTodayJstYmd(),
      rating: (movieOverrides.rating ?? '').trim(),
      one_liner: (movieOverrides.one_liner ?? '').trim(),
      memo: (movieOverrides.memo ?? '').trim(),
      watch_method: (
        movieOverrides.watch_method ??
        (watchItem.planned_format === '配信待ち' ? '配信' : watchItem.planned_format)
      ).trim(),
      venue_or_service: (movieOverrides.venue_or_service ?? '').trim(),
      format_tags: (movieOverrides.format_tags ?? '').trim(),
      mood_tags: (movieOverrides.mood_tags ?? watchItem.mood_tags).trim(),
      year_best_rank: (movieOverrides.year_best_rank ?? '').trim(),
      created_at: nowIso,
      updated_at: nowIso
    };

    demo.movies.unshift(newMovie);
    demo.watchlist = demo.watchlist.filter((w) => w.id !== watchlistId);
    saveDemoDataset(demo);

    return {
      ok: true,
      movie: newMovie,
      deleted_watchlist_id: watchlistId,
      server_time: nowIso
    };
  }

  return callGasApi<MoveWatchlistToMovieResponse>(
    'move_watchlist_to_movie',
    {
      watchlist_id: watchlistId,
      movie: movieOverrides
    },
    settings
  );
}

/**
 * Searches TMDb movie candidates via GAS (`search_tmdb`) or Demo Mode mock catalog.
 */
export async function searchTmdb(
  query: string,
  year?: string,
  overrideSettings?: ConnectionSettings
): Promise<SearchTmdbResponse> {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    throw new GasClientError('VALIDATION_ERROR', '検索キーワードを入力してください。');
  }

  const settings = overrideSettings ?? loadConnectionSettings();
  if (settings.demoMode) {
    await delayMs(350);
    return {
      ok: true,
      results: searchDemoTmdbCatalog(trimmedQuery, year),
      server_time: new Date().toISOString()
    };
  }

  const payload: Record<string, unknown> = { query: trimmedQuery };
  if (year && year.trim()) {
    payload.year = year.trim();
  }
  return callGasApi<SearchTmdbResponse>('search_tmdb', payload, settings);
}

/**
 * Fetches full Japanese TMDb movie detail & credits (`get_tmdb_detail`) via GAS or Demo Mode mock catalog.
 */
export async function getTmdbDetail(
  tmdbId: string,
  overrideSettings?: ConnectionSettings,
  demoFallbackTitle?: string
): Promise<GetTmdbDetailResponse> {
  const trimmedId = tmdbId.trim();
  if (!trimmedId) {
    throw new GasClientError('VALIDATION_ERROR', 'TMDb ID が指定されていません。');
  }

  const settings = overrideSettings ?? loadConnectionSettings();
  if (settings.demoMode) {
    await delayMs(310);
    return {
      ok: true,
      detail: getDemoTmdbCatalogDetail(trimmedId, demoFallbackTitle),
      server_time: new Date().toISOString()
    };
  }

  return callGasApi<GetTmdbDetailResponse>(
    'get_tmdb_detail',
    { tmdb_id: trimmedId },
    settings
  );
}

/**
 * Imports cinema booking confirmation emails from Gmail into `movies` (`status: 'inbox'`).
 */
export async function syncGmailTickets(
  overrideSettings?: ConnectionSettings
): Promise<GmailSyncResult> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(420);
    const demo = loadDemoDataset();
    const nowIso = new Date().toISOString();
    const existingMsgIds = new Set(
      demo.movies.map((m) => m.gmail_message_id).filter(Boolean)
    );
    const candidates = buildDemoGmailImportCandidates(nowIso);
    const addedItems: Movie[] = [];
    let skipped = 0;

    for (const candidate of candidates) {
      if (candidate.gmail_message_id && existingMsgIds.has(candidate.gmail_message_id)) {
        skipped += 1;
        continue;
      }
      demo.movies.unshift(candidate);
      addedItems.push(candidate);
      if (candidate.gmail_message_id) {
        existingMsgIds.add(candidate.gmail_message_id);
      }
    }

    if (addedItems.length > 0) {
      saveDemoDataset(demo);
    }

    return {
      ok: true,
      scanned: addedItems.length,
      added: addedItems.length,
      skipped,
      items: addedItems,
      server_time: nowIso
    };
  }

  return callGasApi<GmailSyncResult>('sync_gmail_tickets', {}, settings);
}

/**
 * Checks Japanese streaming availability (TMDb Watch Providers JP + Gemini Search Grounding)
 * for a Watchlist item and persists it to `watchlist.streaming_jp_json`.
 */
export async function checkStreaming(
  params: CheckStreamingParams,
  overrideSettings?: ConnectionSettings
): Promise<CheckStreamingResult> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(440);
    const demo = loadDemoDataset();
    const nowIso = new Date().toISOString();
    const watchlistId = (params.watchlist_id ?? '').trim();
    const targetIdx = watchlistId
      ? demo.watchlist.findIndex((w) => w.id === watchlistId)
      : -1;
    const existingItem = targetIdx >= 0 ? demo.watchlist[targetIdx] : null;

    if (watchlistId && !existingItem) {
      throw new GasClientError('NOT_FOUND', '対象の Watchlist アイテムが見つかりません。');
    }

    const streaming = buildDemoStreamingInfo(
      {
        title: params.title ?? existingItem?.title,
        tmdb_id: params.tmdb_id ?? existingItem?.tmdb_id
      },
      nowIso
    );

    let updatedItem: WatchlistItem | null = null;
    if (existingItem && targetIdx >= 0) {
      updatedItem = {
        ...existingItem,
        streaming_jp_json: JSON.stringify(streaming),
        streaming_checked_at: nowIso,
        updated_at: nowIso
      };
      demo.watchlist[targetIdx] = updatedItem;
      saveDemoDataset(demo);
    }

    return {
      ok: true,
      item: updatedItem,
      streaming,
      server_time: nowIso
    };
  }

  return callGasApi<CheckStreamingResult>(
    'check_streaming',
    params as Record<string, unknown>,
    settings
  );
}

/**
 * Asks Gemini 4 Hydrogen to pick 1 movie from the filtered Watchlist candidates for tonight.
 */
export async function aiTonightPick(
  params: TonightPickParams = {},
  overrideSettings?: ConnectionSettings
): Promise<TonightPickResult> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(450);
    const demo = loadDemoDataset();
    let candidates = demo.watchlist.slice();

    if (Array.isArray(params.watchlist_ids)) {
      const idSet = new Set(params.watchlist_ids);
      candidates = candidates.filter((w) => idSet.has(w.id));
    }
    if (params.streaming_only) {
      candidates = candidates.filter((w) => {
        const info = parseStreamingJpJson(w.streaming_jp_json);
        return Boolean(info && info.flatrate.length > 0);
      });
    }
    if (typeof params.max_runtime_min === 'number' && params.max_runtime_min > 0) {
      const limit = params.max_runtime_min;
      candidates = candidates.filter((w) => {
        const rt = Number.parseInt(w.runtime_min, 10);
        return !Number.isNaN(rt) && rt > 0 && rt <= limit;
      });
    }

    if (candidates.length === 0) {
      throw new GasClientError(
        'VALIDATION_ERROR',
        '条件に一致する Watchlist 候補がありません。フィルタ条件を緩めて再度お試しください。'
      );
    }

    return {
      ok: true,
      pick: pickDemoTonightMovie(candidates, params.mood),
      server_time: new Date().toISOString()
    };
  }

  return callGasApi<TonightPickResult>(
    'ai_tonight_pick',
    params as Record<string, unknown>,
    settings
  );
}

/**
 * Generates up to 5 curated AI movie recommendations (`ai_recommend`) using GEMINI_DEEP_MODEL
 * or Demo Mode mock handler, persisting results to `settings_cache.ai_last_recommendations`.
 */
export async function aiRecommend(
  params: AiRecommendParams = {},
  overrideSettings?: ConnectionSettings
): Promise<AiRecommendResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();
  const focusPrompt = (params.focus_prompt ?? '').trim().slice(0, 200);

  if (settings.demoMode) {
    await delayMs(420);
    const demo = loadDemoDataset();
    const nowIso = new Date().toISOString();
    const recommendations = buildDemoAiRecommendations(
      demo.movies,
      demo.watchlist,
      demo.aiDismissed,
      focusPrompt
    );
    upsertDemoSettingsCache(
      demo,
      'ai_last_recommendations',
      {
        recommendations,
        generated_at: nowIso,
        focus_prompt: focusPrompt
      },
      nowIso
    );
    saveDemoDataset(demo);

    return {
      ok: true,
      recommendations,
      generated_at: nowIso,
      focus_prompt: focusPrompt,
      server_time: nowIso
    };
  }

  return callGasApi<AiRecommendResponse>(
    'ai_recommend',
    focusPrompt ? { focus_prompt: focusPrompt } : {},
    settings
  );
}

/**
 * Records a dismissed recommendation in `ai_dismissed` and removes it from cached recommendations.
 */
export async function dismissRecommendation(
  params: DismissRecommendationParams,
  overrideSettings?: ConnectionSettings
): Promise<DismissRecommendationResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();
  const title = params.title.trim();
  if (!title) {
    throw new GasClientError('VALIDATION_ERROR', '作品タイトルが指定されていません。');
  }

  if (settings.demoMode) {
    await delayMs(380);
    const demo = loadDemoDataset();
    const nowIso = new Date().toISOString();
    const targetKey = normalizeTitleKey(title);

    const existing = demo.aiDismissed.find(
      (d) => normalizeTitleKey(d.title) === targetKey
    );
    let item: AiDismissedItem;
    let alreadyDismissed = false;

    if (existing) {
      item = existing;
      alreadyDismissed = true;
    } else {
      item = {
        id: generateClientUuid(),
        tmdb_id: (params.tmdb_id ?? '').trim(),
        title,
        reason: (params.reason ?? '').trim() || 'not_interested',
        dismissed_at: nowIso
      };
      demo.aiDismissed.unshift(item);
    }

    // Prune dismissed title from cached recommendations
    const recCacheIdx = demo.settingsCache.findIndex(
      (c) => c.key === 'ai_last_recommendations'
    );
    if (recCacheIdx >= 0) {
      try {
        const parsed = JSON.parse(demo.settingsCache[recCacheIdx].value_json) as {
          recommendations?: Array<{ title?: string; original_title?: string }>;
          generated_at?: string;
          focus_prompt?: string;
        };
        if (parsed && Array.isArray(parsed.recommendations)) {
          const filtered = parsed.recommendations.filter((rec) => {
            const tk = normalizeTitleKey(rec.title ?? '');
            const ok = normalizeTitleKey(rec.original_title ?? '');
            return tk !== targetKey && ok !== targetKey;
          });
          upsertDemoSettingsCache(
            demo,
            'ai_last_recommendations',
            {
              recommendations: filtered,
              generated_at: parsed.generated_at ?? nowIso,
              focus_prompt: parsed.focus_prompt ?? ''
            },
            nowIso
          );
        }
      } catch {
        // Ignore malformed cache
      }
    }

    saveDemoDataset(demo);
    return {
      ok: true,
      item,
      already_dismissed: alreadyDismissed,
      server_time: nowIso
    };
  }

  return callGasApi<DismissRecommendationResponse>(
    'dismiss_recommendation',
    {
      tmdb_id: params.tmdb_id ?? '',
      title,
      reason: params.reason ?? 'not_interested'
    },
    settings
  );
}

/**
 * Deletes an entry from `ai_dismissed` by UUID so the title can be recommended again.
 */
export async function deleteDismissed(
  id: string,
  overrideSettings?: ConnectionSettings
): Promise<DeleteRecordResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();

  if (settings.demoMode) {
    await delayMs(360);
    const demo = loadDemoDataset();
    const before = demo.aiDismissed.length;
    demo.aiDismissed = demo.aiDismissed.filter((d) => d.id !== id);
    saveDemoDataset(demo);
    return {
      ok: true,
      id,
      deleted: demo.aiDismissed.length < before,
      server_time: new Date().toISOString()
    };
  }

  return callGasApi<DeleteRecordResponse>('delete_dismissed', { id }, settings);
}

/**
 * Generates an on-demand editorial AI viewing profile (`ai_viewing_profile`) and caches it.
 */
export async function aiViewingProfile(
  params: AiViewingProfileParams = {},
  overrideSettings?: ConnectionSettings
): Promise<AiViewingProfileResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();
  const scopeYear = (params.year ?? 'all').trim() || 'all';

  if (settings.demoMode) {
    await delayMs(440);
    const demo = loadDemoDataset();
    const nowIso = new Date().toISOString();
    const logged = demo.movies.filter((m) => m.status === 'logged');
    const qualifying =
      scopeYear === 'all'
        ? logged
        : logged.filter(
            (m) =>
              !isUnknownWatchedDate(m.watched_date) &&
              extractWatchedYear(m.watched_date) === scopeYear
          );
    if (qualifying.length === 0) {
      throw new GasClientError(
        'VALIDATION_ERROR',
        scopeYear === 'all'
          ? '分析対象の鑑賞済みログがありません。'
          : `${scopeYear}年の鑑賞済みログ（日付確定分）がありません。`
      );
    }

    const profile = buildDemoAiViewingProfile(demo.movies, scopeYear, nowIso);
    upsertDemoSettingsCache(demo, 'ai_viewing_profile', profile, nowIso);
    saveDemoDataset(demo);

    return {
      ok: true,
      profile,
      server_time: nowIso
    };
  }

  return callGasApi<AiViewingProfileResponse>(
    'ai_viewing_profile',
    { year: scopeYear },
    settings
  );
}

/**
 * Atomically updates `year_best_rank` (`""` or `"1"`–`"10"`) on multiple `movies` rows.
 */
export async function batchUpdateRanks(
  updates: BatchRankUpdateItem[],
  overrideSettings?: ConnectionSettings
): Promise<BatchUpdateRanksResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();
  if (!Array.isArray(updates) || updates.length === 0) {
    throw new GasClientError('VALIDATION_ERROR', '更新対象のランキング変更がありません。');
  }

  if (settings.demoMode) {
    await delayMs(400);
    const demo = loadDemoDataset();
    const nowIso = new Date().toISOString();
    const updateMap = new Map<string, string>();
    for (const u of updates) {
      const rank = u.year_best_rank.trim();
      if (rank !== '' && !/^(?:[1-9]|10)$/.test(rank)) {
        throw new GasClientError(
          'VALIDATION_ERROR',
          '年間ベスト順位は 1〜10 または空欄で指定してください。'
        );
      }
      updateMap.set(u.id, rank);
    }

    const updatedMovies: Movie[] = [];
    const foundIds = new Set<string>();
    demo.movies = demo.movies.map((m) => {
      if (!updateMap.has(m.id)) {
        return m;
      }
      foundIds.add(m.id);
      const updated: Movie = {
        ...m,
        year_best_rank: updateMap.get(m.id) ?? '',
        updated_at: nowIso
      };
      updatedMovies.push(updated);
      return updated;
    });

    const notFoundIds = Array.from(updateMap.keys()).filter((id) => !foundIds.has(id));
    saveDemoDataset(demo);

    return {
      ok: true,
      updated_movies: updatedMovies,
      updated_count: updatedMovies.length,
      not_found_ids: notFoundIds,
      server_time: nowIso
    };
  }

  return callGasApi<BatchUpdateRanksResponse>(
    'batch_update_ranks',
    { updates },
    settings
  );
}

/**
 * Generates (or regenerates) a minimalist geometric SVG poster for a logged ★4+ movie
 * (`generate_svg_poster`), storing it in Google Drive (`SVG_FOLDER_ID`) or Demo Mode local store.
 */
export async function generateSvgPoster(
  params: GenerateSvgPosterParams,
  overrideSettings?: ConnectionSettings
): Promise<SvgPosterResult> {
  const settings = overrideSettings ?? loadConnectionSettings();
  const movieId = params.movie_id.trim();
  const motifPrompt = (params.motif_prompt ?? '').trim().slice(0, 200);

  if (!movieId) {
    throw new GasClientError('VALIDATION_ERROR', '対象作品 ID が指定されていません。');
  }

  if (settings.demoMode) {
    await delayMs(450);
    const demo = loadDemoDataset();
    const targetIdx = demo.movies.findIndex((m) => m.id === movieId);
    if (targetIdx < 0) {
      throw new GasClientError('NOT_FOUND', '対象の鑑賞ログが見つかりません。');
    }

    const movie = demo.movies[targetIdx];
    const ratingNum = Number.parseFloat(movie.rating);
    if (movie.status !== 'logged' || Number.isNaN(ratingNum) || ratingNum < 4) {
      throw new GasClientError(
        'RATING_GUARD',
        'SVGポスター生成は★4以上の作品のみ利用できます。'
      );
    }

    const nowIso = new Date().toISOString();
    const salt = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const rawSvg = buildDemoGeometricSvgPoster(movie, motifPrompt, salt);
    const safeSvg = sanitizeClientSvgMarkup(rawSvg);
    if (!safeSvg) {
      throw new GasClientError('VALIDATION_ERROR', '生成された SVG の検証に失敗しました。');
    }

    const prevFileId = movie.svg_poster_file_id;
    const newFileId = `demo-svg-${movieId.slice(0, 16)}-${Date.now()}`;
    const updatedMovie: Movie = {
      ...movie,
      svg_poster_file_id: newFileId,
      updated_at: nowIso
    };

    demo.movies[targetIdx] = updatedMovie;
    if (prevFileId && prevFileId in demo.svgPosters) {
      delete demo.svgPosters[prevFileId];
    }
    demo.svgPosters[newFileId] = safeSvg;
    saveDemoDataset(demo);

    return {
      ok: true,
      movie: updatedMovie,
      file_id: newFileId,
      svg_markup: safeSvg,
      server_time: nowIso
    };
  }

  const res = await callGasApi<SvgPosterResult>(
    'generate_svg_poster',
    motifPrompt ? { movie_id: movieId, motif_prompt: motifPrompt } : { movie_id: movieId },
    settings
  );

  const safeSvg = sanitizeClientSvgMarkup(res.svg_markup);
  if (!safeSvg) {
    throw new GasClientError(
      'VALIDATION_ERROR',
      'サーバーから返却された SVG ポスターの安全性検証に失敗しました。'
    );
  }

  return {
    ...res,
    svg_markup: safeSvg
  };
}

/**
 * Fetches an SVG poster by Drive `file_id` (`get_svg_poster`) with server ownership verification
 * and defensive client-side SVG sanitization.
 */
export async function getSvgPoster(
  fileId: string,
  overrideSettings?: ConnectionSettings
): Promise<GetSvgPosterResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();
  const trimmedId = fileId.trim();

  if (!trimmedId) {
    throw new GasClientError('VALIDATION_ERROR', 'SVG ファイル ID が指定されていません。');
  }

  if (settings.demoMode) {
    await delayMs(420);
    const demo = loadDemoDataset();
    const isLinked = demo.movies.some((m) => m.svg_poster_file_id === trimmedId);
    if (!isLinked) {
      throw new GasClientError(
        'FORBIDDEN',
        '指定された SVG ポスターは鑑賞ログに紐付いていません。'
      );
    }

    const rawSvg = demo.svgPosters[trimmedId] ?? DEMO_SVG_POSTERS_SEED[trimmedId];
    const safeSvg = sanitizeClientSvgMarkup(rawSvg);
    if (!safeSvg) {
      throw new GasClientError('NOT_FOUND', 'SVG ポスターデータが見つかりません。');
    }

    return {
      ok: true,
      file_id: trimmedId,
      svg_markup: safeSvg,
      server_time: new Date().toISOString()
    };
  }

  const res = await callGasApi<GetSvgPosterResponse>(
    'get_svg_poster',
    { file_id: trimmedId },
    settings
  );

  const safeSvg = sanitizeClientSvgMarkup(res.svg_markup);
  if (!safeSvg) {
    throw new GasClientError(
      'VALIDATION_ERROR',
      '取得した SVG ポスターの安全性検証に失敗しました。'
    );
  }

  return {
    ...res,
    svg_markup: safeSvg
  };
}

/**
 * Clears `movies.svg_poster_file_id` and safely trashes the linked Drive SVG file (`delete_svg_poster`).
 */
export async function deleteSvgPoster(
  movieId: string,
  overrideSettings?: ConnectionSettings
): Promise<DeleteSvgPosterResponse> {
  const settings = overrideSettings ?? loadConnectionSettings();
  const trimmedId = movieId.trim();

  if (!trimmedId) {
    throw new GasClientError('VALIDATION_ERROR', '対象作品 ID が指定されていません。');
  }

  if (settings.demoMode) {
    await delayMs(430);
    const demo = loadDemoDataset();
    const targetIdx = demo.movies.findIndex((m) => m.id === trimmedId);
    if (targetIdx < 0) {
      throw new GasClientError('NOT_FOUND', '対象の鑑賞ログが見つかりません。');
    }

    const movie = demo.movies[targetIdx];
    const prevFileId = movie.svg_poster_file_id;
    const nowIso = new Date().toISOString();
    const updatedMovie: Movie = {
      ...movie,
      svg_poster_file_id: '',
      updated_at: nowIso
    };
    demo.movies[targetIdx] = updatedMovie;
    if (prevFileId && prevFileId in demo.svgPosters) {
      delete demo.svgPosters[prevFileId];
    }
    saveDemoDataset(demo);

    return {
      ok: true,
      movie: updatedMovie,
      deleted_file_id: prevFileId,
      server_time: nowIso
    };
  }

  return callGasApi<DeleteSvgPosterResponse>(
    'delete_svg_poster',
    { movie_id: trimmedId },
    settings
  );
}

