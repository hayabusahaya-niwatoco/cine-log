import type {
  ConnectionSettings,
  DeleteRecordResponse,
  GasAction,
  GasApiResponse,
  ListAllResponse,
  MoveWatchlistToMovieResponse,
  Movie,
  PingResponse,
  UpsertMovieResponse,
  UpsertWatchlistResponse,
  WatchlistItem
} from '../types/models';

const STORAGE_KEY = 'cine_log_v2_connection_v1';

const DEFAULT_SETTINGS: ConnectionSettings = {
  gasUrl: '',
  passcode: '',
  demoMode: false
};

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
    const message =
      parsed.error === 'UNAUTHORIZED'
        ? 'パスコードが一致しないか、GAS 側の API_PASSCODE が未設定です。'
        : parsed.message || 'GAS API エラーが発生しました。';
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
    await new Promise((resolve) => window.setTimeout(resolve, 380));
    return {
      ok: true,
      isDemoMock: true,
      sheets: {
        movies: { exists: true, count: 24 },
        watchlist: { exists: true, count: 9 },
        ai_dismissed: { exists: true, count: 3 },
        settings_cache: { exists: true, count: 1 }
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

export async function fetchAllRecords(
  since?: string,
  overrideSettings?: ConnectionSettings
): Promise<ListAllResponse> {
  return callGasApi<ListAllResponse>(
    'list_all',
    since ? { since } : {},
    overrideSettings
  );
}

export async function upsertMovie(
  movie: Partial<Movie> & { title?: string; id?: string },
  overrideSettings?: ConnectionSettings
): Promise<UpsertMovieResponse> {
  return callGasApi<UpsertMovieResponse>('upsert_movie', { movie }, overrideSettings);
}

export async function deleteMovie(
  id: string,
  overrideSettings?: ConnectionSettings
): Promise<DeleteRecordResponse> {
  return callGasApi<DeleteRecordResponse>('delete_movie', { id }, overrideSettings);
}

export async function upsertWatchlistItem(
  item: Partial<WatchlistItem> & { title?: string; id?: string },
  overrideSettings?: ConnectionSettings
): Promise<UpsertWatchlistResponse> {
  return callGasApi<UpsertWatchlistResponse>('upsert_watchlist', { item }, overrideSettings);
}

export async function deleteWatchlistItem(
  id: string,
  overrideSettings?: ConnectionSettings
): Promise<DeleteRecordResponse> {
  return callGasApi<DeleteRecordResponse>('delete_watchlist', { id }, overrideSettings);
}

export async function moveWatchlistToMovie(
  watchlistId: string,
  movieOverrides: Partial<Movie> = {},
  overrideSettings?: ConnectionSettings
): Promise<MoveWatchlistToMovieResponse> {
  return callGasApi<MoveWatchlistToMovieResponse>(
    'move_watchlist_to_movie',
    {
      watchlist_id: watchlistId,
      movie: movieOverrides
    },
    overrideSettings
  );
}
