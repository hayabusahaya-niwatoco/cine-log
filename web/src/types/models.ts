/**
 * CINE LOG v2 — Strict TypeScript Data Models & GAS Web API Contracts
 * Matches docs/SPEC.md and gas/Code.gs 4-sheet schema 1:1.
 */

export type MovieStatus = 'logged' | 'inbox';
export type MovieSource = 'manual' | 'gmail' | 'migrated';
export type WatchlistPriority = 'high' | 'medium' | 'low' | '';

export type NavTabId = 'logs' | 'watchlist' | 'discover' | 'stats' | 'settings';

/**
 * Sheet 1: `movies` (25 columns)
 * All dates and numeric-like fields are persisted/serialized as strings.
 */
export interface Movie {
  id: string;
  status: MovieStatus;
  source: MovieSource;
  gmail_message_id: string;
  title: string;
  original_title: string;
  tmdb_id: string;
  poster_url: string;
  svg_poster_file_id: string;
  release_date: string;
  director: string;
  cast: string;
  genres: string;
  runtime_min: string;
  watched_date: string;
  rating: string;
  one_liner: string;
  memo: string;
  watch_method: string;
  venue_or_service: string;
  format_tags: string;
  mood_tags: string;
  year_best_rank: string;
  created_at: string;
  updated_at: string;
}

/**
 * Sheet 2: `watchlist` (19 columns)
 */
export interface WatchlistItem {
  id: string;
  added_date: string;
  title: string;
  original_title: string;
  tmdb_id: string;
  poster_url: string;
  release_date: string;
  director: string;
  cast: string;
  genres: string;
  runtime_min: string;
  mood_tags: string;
  priority: WatchlistPriority;
  planned_format: string;
  note: string;
  streaming_jp_json: string;
  streaming_checked_at: string;
  created_at: string;
  updated_at: string;
}

/**
 * Sheet 3: `ai_dismissed` (5 columns)
 */
export interface AiDismissedItem {
  id: string;
  tmdb_id: string;
  title: string;
  reason: string;
  dismissed_at: string;
}

/**
 * Sheet 4: `settings_cache` (3 columns)
 */
export interface SettingsCacheItem {
  key: string;
  value_json: string;
  updated_at: string;
}

/**
 * Browser-only connection configuration stored in localStorage.
 */
export interface ConnectionSettings {
  gasUrl: string;
  passcode: string;
  demoMode: boolean;
}

/**
 * GAS Web API action names (Step 0–1).
 */
export type GasAction =
  | 'ping'
  | 'list_all'
  | 'upsert_movie'
  | 'delete_movie'
  | 'upsert_watchlist'
  | 'delete_watchlist'
  | 'move_watchlist_to_movie'
  | 'search_tmdb'
  | 'get_tmdb_detail';

export interface TmdbSearchCandidate {
  tmdb_id: string;
  title: string;
  original_title: string;
  release_date: string;
  poster_url: string;
  overview: string;
}

export interface TmdbMovieDetail {
  tmdb_id: string;
  title: string;
  original_title: string;
  release_date: string;
  poster_url: string;
  director: string;
  cast: string;
  genres: string;
  runtime_min: string;
  overview: string;
}

export interface SheetStatus {
  exists: boolean;
  count: number;
}

export interface PingSheetsStatus {
  movies: SheetStatus;
  watchlist: SheetStatus;
  ai_dismissed: SheetStatus;
  settings_cache: SheetStatus;
}

export interface PingConfigStatus {
  hasTmdbKey: boolean;
  hasGeminiKey: boolean;
  fastModel: string;
  deepModel: string;
  hasSvgFolder: boolean;
}

export interface PingResponse {
  ok: true;
  sheets: PingSheetsStatus;
  config: PingConfigStatus;
  server_time: string;
  isDemoMock?: boolean;
}

export interface ListAllResponse {
  ok: true;
  movies: Movie[];
  watchlist: WatchlistItem[];
  ai_dismissed: AiDismissedItem[];
  settings_cache: SettingsCacheItem[];
  server_time: string;
}

export interface UpsertMovieResponse {
  ok: true;
  movie: Movie;
  server_time: string;
}

export interface UpsertWatchlistResponse {
  ok: true;
  item: WatchlistItem;
  server_time: string;
}

export interface DeleteRecordResponse {
  ok: true;
  id: string;
  deleted: boolean;
  server_time: string;
}

export interface MoveWatchlistToMovieResponse {
  ok: true;
  movie: Movie;
  deleted_watchlist_id: string;
  server_time: string;
}

export interface SearchTmdbResponse {
  ok: true;
  results: TmdbSearchCandidate[];
  server_time: string;
}

export interface GetTmdbDetailResponse {
  ok: true;
  detail: TmdbMovieDetail;
  server_time: string;
}

export interface GasErrorResponse {
  ok: false;
  error: string;
  message: string;
}

export type GasApiResponse<T> = T | GasErrorResponse;

/**
 * UX Guardrail helper: empty or `1900-01-01` represents an unknown watched date
 * and must be excluded from yearly statistics.
 */
export function isUnknownWatchedDate(watchedDate: string): boolean {
  const trimmed = watchedDate.trim();
  return trimmed === '' || trimmed === '1900-01-01';
}

/**
 * UX Guardrail helper: falls back to the first 2 lines of `memo` when `one_liner` is empty.
 */
export function getCardReviewPreview(oneLiner: string, memo: string): string {
  const trimmedOneLiner = oneLiner.trim();
  if (trimmedOneLiner) {
    return trimmedOneLiner;
  }
  const lines = memo
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.slice(0, 2).join('\n');
}
