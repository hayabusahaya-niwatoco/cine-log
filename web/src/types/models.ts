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
 * GAS Web API action names (Step 0–4).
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
  | 'get_tmdb_detail'
  | 'sync_gmail_tickets'
  | 'check_streaming'
  | 'ai_tonight_pick'
  | 'ai_recommend'
  | 'dismiss_recommendation'
  | 'delete_dismissed'
  | 'ai_viewing_profile'
  | 'batch_update_ranks'
  | 'generate_svg_poster'
  | 'get_svg_poster'
  | 'delete_svg_poster';

export interface StreamingSource {
  title: string;
  url: string;
}

export interface StreamingJpInfo {
  checked_at: string;
  flatrate: string[];
  rent: string[];
  buy: string[];
  note: string;
  sources: StreamingSource[];
}

export interface GmailSyncResult {
  ok: true;
  scanned: number;
  added: number;
  skipped: number;
  items: Movie[];
  server_time: string;
}

export interface CheckStreamingParams {
  watchlist_id?: string;
  tmdb_id?: string;
  title?: string;
  original_title?: string;
  release_date?: string;
}

export interface CheckStreamingResult {
  ok: true;
  item: WatchlistItem | null;
  streaming: StreamingJpInfo;
  server_time: string;
}

export interface TonightPickParams {
  watchlist_ids?: string[];
  mood?: string;
  max_runtime_min?: number;
  streaming_only?: boolean;
}

export interface TonightPickRecommendation {
  watchlist_id: string;
  title: string;
  reason: string;
  highlight_tags: string[];
}

export interface TonightPickResult {
  ok: true;
  pick: TonightPickRecommendation;
  server_time: string;
}

export interface AiRecommendationItem {
  title: string;
  original_title: string;
  release_year: string;
  director: string;
  reason: string;
  match_tags: string[];
  similar_to: string;
}

export interface AiRecommendationsCache {
  recommendations: AiRecommendationItem[];
  generated_at: string;
  focus_prompt: string;
}

export interface AiRecommendParams {
  focus_prompt?: string;
}

export interface AiRecommendResponse {
  ok: true;
  recommendations: AiRecommendationItem[];
  generated_at: string;
  focus_prompt: string;
  server_time: string;
}

export interface DismissRecommendationParams {
  tmdb_id?: string;
  title: string;
  reason?: string;
}

export interface DismissRecommendationResponse {
  ok: true;
  item: AiDismissedItem;
  already_dismissed: boolean;
  server_time: string;
}

export interface AiViewingProfile {
  scope_year: string;
  headline: string;
  summary: string;
  favorite_themes: string[];
  style_tendency: string;
  blind_spot_suggestion: string;
  analyzed_at: string;
  movie_count: number;
}

export interface AiViewingProfileParams {
  year?: string;
}

export interface AiViewingProfileResponse {
  ok: true;
  profile: AiViewingProfile;
  server_time: string;
}

export interface BatchRankUpdateItem {
  id: string;
  year_best_rank: string;
}

export interface BatchUpdateRanksResponse {
  ok: true;
  updated_movies: Movie[];
  updated_count: number;
  not_found_ids: string[];
  server_time: string;
}

export interface GenerateSvgPosterParams {
  movie_id: string;
  motif_prompt?: string;
}

export interface SvgPosterResult {
  ok: true;
  movie: Movie;
  file_id: string;
  svg_markup: string;
  server_time: string;
}

export interface GetSvgPosterResponse {
  ok: true;
  file_id: string;
  svg_markup: string;
  server_time: string;
}

export interface DeleteSvgPosterResponse {
  ok: true;
  movie: Movie;
  deleted_file_id: string;
  server_time: string;
}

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
 * UX Guardrail helper: empty or any date with year `<= 1900` (e.g. `1900-01-01`, `1899-12-31`)
 * represents an unknown watched date and must be excluded from yearly archive buckets and statistics.
 */
export function isUnknownWatchedDate(watchedDate: string): boolean {
  const trimmed = watchedDate.trim();
  if (!trimmed) {
    return true;
  }
  const match = trimmed.match(/^(\d{4})/);
  if (match) {
    const year = Number.parseInt(match[1], 10);
    if (!Number.isNaN(year) && year <= 1900) {
      return true;
    }
  }
  return false;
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

/**
 * Safely parses `watchlist.streaming_jp_json` into a normalized `StreamingJpInfo`.
 * Returns `null` when empty or malformed.
 */
export function parseStreamingJpJson(rawJson: string | undefined | null): StreamingJpInfo | null {
  if (!rawJson) {
    return null;
  }
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const cleanStringList = (val: unknown): string[] =>
      Array.isArray(val)
        ? val
            .filter((v): v is string => typeof v === 'string')
            .map((v) => v.trim())
            .filter(Boolean)
        : [];
    const cleanSources: StreamingSource[] = Array.isArray(parsed.sources)
      ? parsed.sources
          .filter(
            (s: unknown): s is Partial<StreamingSource> =>
              Boolean(s) &&
              typeof s === 'object' &&
              typeof (s as Record<string, unknown>).url === 'string'
          )
          .map((s) => ({
            title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : '配信情報',
            url: (s.url ?? '').trim()
          }))
          .filter((s) => Boolean(s.url))
      : [];

    return {
      checked_at: typeof parsed.checked_at === 'string' ? parsed.checked_at : '',
      flatrate: cleanStringList(parsed.flatrate),
      rent: cleanStringList(parsed.rent),
      buy: cleanStringList(parsed.buy),
      note: typeof parsed.note === 'string' ? parsed.note.trim() : '',
      sources: cleanSources
    };
  } catch {
    return null;
  }
}

/**
 * Safely parses `settings_cache.ai_last_recommendations` into `AiRecommendationsCache`.
 */
export function parseAiRecommendationsCache(
  settingsCache: SettingsCacheItem[]
): AiRecommendationsCache | null {
  const entry = settingsCache.find((c) => c.key === 'ai_last_recommendations');
  if (!entry || !entry.value_json.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(entry.value_json) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.recommendations)) {
      return null;
    }
    const recommendations: AiRecommendationItem[] = parsed.recommendations
      .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object')
      .map((r) => ({
        title: typeof r.title === 'string' ? r.title.trim() : '',
        original_title: typeof r.original_title === 'string' ? r.original_title.trim() : '',
        release_year:
          typeof r.release_year === 'string' || typeof r.release_year === 'number'
            ? String(r.release_year).trim()
            : '',
        director: typeof r.director === 'string' ? r.director.trim() : '',
        reason: typeof r.reason === 'string' ? r.reason.trim() : '',
        match_tags: Array.isArray(r.match_tags)
          ? r.match_tags
              .filter((t): t is string => typeof t === 'string')
              .map((t) => t.trim())
              .filter(Boolean)
          : [],
        similar_to: typeof r.similar_to === 'string' ? r.similar_to.trim() : ''
      }))
      .filter((r) => Boolean(r.title));

    return {
      recommendations,
      generated_at:
        typeof parsed.generated_at === 'string' ? parsed.generated_at : entry.updated_at,
      focus_prompt: typeof parsed.focus_prompt === 'string' ? parsed.focus_prompt.trim() : ''
    };
  } catch {
    return null;
  }
}

/**
 * Safely parses `settings_cache.ai_viewing_profile` into `AiViewingProfile`.
 */
export function parseAiViewingProfile(
  settingsCache: SettingsCacheItem[]
): AiViewingProfile | null {
  const entry = settingsCache.find((c) => c.key === 'ai_viewing_profile');
  if (!entry || !entry.value_json.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(entry.value_json) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const headline = typeof parsed.headline === 'string' ? parsed.headline.trim() : '';
    const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
    if (!headline && !summary) {
      return null;
    }
    const movieCountNum =
      typeof parsed.movie_count === 'number'
        ? parsed.movie_count
        : Number.parseInt(String(parsed.movie_count ?? '0'), 10);

    return {
      scope_year:
        typeof parsed.scope_year === 'string' && parsed.scope_year.trim()
          ? parsed.scope_year.trim()
          : 'all',
      headline,
      summary,
      favorite_themes: Array.isArray(parsed.favorite_themes)
        ? parsed.favorite_themes
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim())
            .filter(Boolean)
        : [],
      style_tendency:
        typeof parsed.style_tendency === 'string' ? parsed.style_tendency.trim() : '',
      blind_spot_suggestion:
        typeof parsed.blind_spot_suggestion === 'string'
          ? parsed.blind_spot_suggestion.trim()
          : '',
      analyzed_at:
        typeof parsed.analyzed_at === 'string' ? parsed.analyzed_at : entry.updated_at,
      movie_count: Number.isNaN(movieCountNum) ? 0 : movieCountNum
    };
  } catch {
    return null;
  }
}
