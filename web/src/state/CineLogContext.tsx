import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import type { ReactNode } from 'react';
import {
  aiRecommend as callAiRecommend,
  aiTonightPick as callAiTonightPick,
  aiViewingProfile as callAiViewingProfile,
  batchUpdateRanks as callBatchUpdateRanks,
  checkStreaming as callCheckStreaming,
  deleteDismissed as callDeleteDismissed,
  deleteMovie,
  deleteWatchlist,
  dismissRecommendation as callDismissRecommendation,
  GasClientError,
  listAll,
  loadDemoDataset,
  moveWatchlistToMovie,
  resetDemoDataset,
  syncGmailTickets as callSyncGmailTickets,
  upsertMovie,
  upsertWatchlist
} from '../api/gasClient';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import type {
  AiDismissedItem,
  AiRecommendationsCache,
  AiRecommendParams,
  AiRecommendResponse,
  AiViewingProfile,
  AiViewingProfileParams,
  AiViewingProfileResponse,
  BatchRankUpdateItem,
  BatchUpdateRanksResponse,
  CheckStreamingParams,
  CheckStreamingResult,
  ConnectionSettings,
  DismissRecommendationParams,
  DismissRecommendationResponse,
  GmailSyncResult,
  Movie,
  SettingsCacheItem,
  TonightPickParams,
  TonightPickResult,
  WatchlistItem
} from '../types/models';
import {
  parseAiRecommendationsCache,
  parseAiViewingProfile
} from '../types/models';
import { normalizeTitleKey } from '../utils/urlSafety';

const LIVE_CACHE_KEY = 'cine_log_v2_live_cache_v1';

interface LiveCachePayload {
  movies: Movie[];
  watchlist: WatchlistItem[];
  aiDismissed: AiDismissedItem[];
  settingsCache: SettingsCacheItem[];
  lastSyncedAt: string | null;
}

function readLiveCache(): LiveCachePayload {
  const empty: LiveCachePayload = {
    movies: [],
    watchlist: [],
    aiDismissed: [],
    settingsCache: [],
    lastSyncedAt: null
  };
  if (typeof window === 'undefined') {
    return empty;
  }
  try {
    const raw = window.localStorage.getItem(LIVE_CACHE_KEY);
    if (!raw) {
      return empty;
    }
    const parsed = JSON.parse(raw) as Partial<LiveCachePayload>;
    return {
      movies: Array.isArray(parsed.movies) ? parsed.movies : [],
      watchlist: Array.isArray(parsed.watchlist) ? parsed.watchlist : [],
      aiDismissed: Array.isArray(parsed.aiDismissed) ? parsed.aiDismissed : [],
      settingsCache: Array.isArray(parsed.settingsCache) ? parsed.settingsCache : [],
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null
    };
  } catch {
    return empty;
  }
}

function writeLiveCache(payload: LiveCachePayload): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function upsertSettingsCacheArray(
  prev: SettingsCacheItem[],
  key: string,
  valueObj: unknown,
  updatedAt: string
): SettingsCacheItem[] {
  const nextEntry: SettingsCacheItem = {
    key,
    value_json: JSON.stringify(valueObj),
    updated_at: updatedAt
  };
  const exists = prev.some((c) => c.key === key);
  return exists
    ? prev.map((c) => (c.key === key ? nextEntry : c))
    : [...prev, nextEntry];
}

export interface CineLogStoreValue {
  settings: ConnectionSettings;
  isConfigured: boolean;
  isReadyToUse: boolean;
  movies: Movie[];
  watchlist: WatchlistItem[];
  aiDismissed: AiDismissedItem[];
  settingsCache: SettingsCacheItem[];
  lastRecommendations: AiRecommendationsCache | null;
  viewingProfile: AiViewingProfile | null;
  lastSyncedAt: string | null;
  isSyncing: boolean;
  syncElapsedFormatted: string;
  syncError: string | null;
  dismissSyncError: () => void;
  refreshAll: () => Promise<void>;
  saveMovie: (input: Partial<Movie> & { title?: string; id?: string }) => Promise<Movie>;
  removeMovie: (id: string) => Promise<void>;
  saveWatchlistItem: (
    input: Partial<WatchlistItem> & { title?: string; id?: string }
  ) => Promise<WatchlistItem>;
  removeWatchlistItem: (id: string) => Promise<void>;
  promoteWatchlistToMovie: (
    watchlistId: string,
    movieOverrides: Partial<Movie>
  ) => Promise<Movie>;
  syncGmailTickets: () => Promise<GmailSyncResult>;
  checkStreaming: (params: CheckStreamingParams) => Promise<CheckStreamingResult>;
  aiTonightPick: (params?: TonightPickParams) => Promise<TonightPickResult>;
  aiRecommend: (params?: AiRecommendParams) => Promise<AiRecommendResponse>;
  dismissRecommendation: (
    params: DismissRecommendationParams
  ) => Promise<DismissRecommendationResponse>;
  deleteDismissed: (id: string) => Promise<void>;
  aiViewingProfile: (params?: AiViewingProfileParams) => Promise<AiViewingProfileResponse>;
  batchUpdateRanks: (updates: BatchRankUpdateItem[]) => Promise<BatchUpdateRanksResponse>;
  resetDemoData: () => void;
}

const CineLogContext = createContext<CineLogStoreValue | null>(null);

interface CineLogProviderProps {
  settings: ConnectionSettings;
  children: ReactNode;
}

export function CineLogProvider({ settings, children }: CineLogProviderProps) {
  const initialData = useMemo(() => {
    if (settings.demoMode) {
      const demo = loadDemoDataset();
      return {
        movies: demo.movies,
        watchlist: demo.watchlist,
        aiDismissed: demo.aiDismissed,
        settingsCache: demo.settingsCache,
        lastSyncedAt: null as string | null
      };
    }
    return readLiveCache();
    // Only run on first mount; mode transitions handled in effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [movies, setMovies] = useState<Movie[]>(initialData.movies);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>(initialData.watchlist);
  const [aiDismissed, setAiDismissed] = useState<AiDismissedItem[]>(initialData.aiDismissed);
  const [settingsCache, setSettingsCache] = useState<SettingsCacheItem[]>(
    initialData.settingsCache
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(initialData.lastSyncedAt);
  const [syncError, setSyncError] = useState<string | null>(null);

  const syncTimer = useElapsedTimer();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const moviesRef = useRef(movies);
  moviesRef.current = movies;
  const watchlistRef = useRef(watchlist);
  watchlistRef.current = watchlist;
  const aiDismissedRef = useRef(aiDismissed);
  aiDismissedRef.current = aiDismissed;
  const settingsCacheRef = useRef(settingsCache);
  settingsCacheRef.current = settingsCache;

  const isConfigured = Boolean(settings.gasUrl && settings.passcode);
  const isReadyToUse = settings.demoMode || isConfigured;

  const lastRecommendations = useMemo(
    () => parseAiRecommendationsCache(settingsCache),
    [settingsCache]
  );

  const viewingProfile = useMemo(
    () => parseAiViewingProfile(settingsCache),
    [settingsCache]
  );

  const persistIfLive = useCallback(
    (
      nextMovies: Movie[],
      nextWatchlist: WatchlistItem[],
      nextDismissed: AiDismissedItem[],
      nextCache: SettingsCacheItem[],
      nextSyncedAt: string | null
    ) => {
      if (!settingsRef.current.demoMode) {
        writeLiveCache({
          movies: nextMovies,
          watchlist: nextWatchlist,
          aiDismissed: nextDismissed,
          settingsCache: nextCache,
          lastSyncedAt: nextSyncedAt
        });
      }
    },
    []
  );

  const refreshAll = useCallback(async () => {
    const current = settingsRef.current;
    if (!current.demoMode && (!current.gasUrl || !current.passcode)) {
      return;
    }

    setSyncError(null);
    try {
      const res = await syncTimer.runWithTimer(() => listAll(undefined, current));
      // Guard against mode switch mid-flight
      if (settingsRef.current.demoMode !== current.demoMode) {
        return;
      }
      const nextDismissed = Array.isArray(res.ai_dismissed) ? res.ai_dismissed : [];
      const nextCache = Array.isArray(res.settings_cache) ? res.settings_cache : [];

      moviesRef.current = res.movies;
      watchlistRef.current = res.watchlist;
      aiDismissedRef.current = nextDismissed;
      settingsCacheRef.current = nextCache;

      setMovies(res.movies);
      setWatchlist(res.watchlist);
      setAiDismissed(nextDismissed);
      setSettingsCache(nextCache);
      setLastSyncedAt(res.server_time);
      if (!current.demoMode) {
        writeLiveCache({
          movies: res.movies,
          watchlist: res.watchlist,
          aiDismissed: nextDismissed,
          settingsCache: nextCache,
          lastSyncedAt: res.server_time
        });
      }
    } catch (err) {
      const msg =
        err instanceof GasClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'データの同期中にエラーが発生しました。';
      setSyncError(msg);
    }
  }, [syncTimer]);

  // Swap datasets immediately when Demo Mode toggles, and trigger live sync when configured
  useEffect(() => {
    setSyncError(null);
    if (settings.demoMode) {
      const demo = loadDemoDataset();
      moviesRef.current = demo.movies;
      watchlistRef.current = demo.watchlist;
      aiDismissedRef.current = demo.aiDismissed;
      settingsCacheRef.current = demo.settingsCache;
      setMovies(demo.movies);
      setWatchlist(demo.watchlist);
      setAiDismissed(demo.aiDismissed);
      setSettingsCache(demo.settingsCache);
      setLastSyncedAt(new Date().toISOString());
      return;
    }

    const cached = readLiveCache();
    moviesRef.current = cached.movies;
    watchlistRef.current = cached.watchlist;
    aiDismissedRef.current = cached.aiDismissed;
    settingsCacheRef.current = cached.settingsCache;
    setMovies(cached.movies);
    setWatchlist(cached.watchlist);
    setAiDismissed(cached.aiDismissed);
    setSettingsCache(cached.settingsCache);
    setLastSyncedAt(cached.lastSyncedAt);

    if (settings.gasUrl && settings.passcode) {
      void refreshAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.demoMode, settings.gasUrl, settings.passcode]);

  const saveMovie = useCallback(
    async (input: Partial<Movie> & { title?: string; id?: string }): Promise<Movie> => {
      const res = await upsertMovie(input, settingsRef.current);
      const prev = moviesRef.current;
      const idx = prev.findIndex((m) => m.id === res.movie.id);
      const nextMovies =
        idx >= 0
          ? prev.map((m) => (m.id === res.movie.id ? res.movie : m))
          : [res.movie, ...prev];
      moviesRef.current = nextMovies;
      setMovies(nextMovies);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        nextMovies,
        watchlistRef.current,
        aiDismissedRef.current,
        settingsCacheRef.current,
        res.server_time
      );
      return res.movie;
    },
    [persistIfLive]
  );

  const removeMovie = useCallback(
    async (id: string): Promise<void> => {
      const res = await deleteMovie(id, settingsRef.current);
      const nextMovies = moviesRef.current.filter((m) => m.id !== id);
      moviesRef.current = nextMovies;
      setMovies(nextMovies);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        nextMovies,
        watchlistRef.current,
        aiDismissedRef.current,
        settingsCacheRef.current,
        res.server_time
      );
    },
    [persistIfLive]
  );

  const saveWatchlistItem = useCallback(
    async (
      input: Partial<WatchlistItem> & { title?: string; id?: string }
    ): Promise<WatchlistItem> => {
      const res = await upsertWatchlist(input, settingsRef.current);
      const prev = watchlistRef.current;
      const idx = prev.findIndex((w) => w.id === res.item.id);
      const nextWatchlist =
        idx >= 0
          ? prev.map((w) => (w.id === res.item.id ? res.item : w))
          : [res.item, ...prev];
      watchlistRef.current = nextWatchlist;
      setWatchlist(nextWatchlist);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        moviesRef.current,
        nextWatchlist,
        aiDismissedRef.current,
        settingsCacheRef.current,
        res.server_time
      );
      return res.item;
    },
    [persistIfLive]
  );

  const removeWatchlistItem = useCallback(
    async (id: string): Promise<void> => {
      const res = await deleteWatchlist(id, settingsRef.current);
      const nextWatchlist = watchlistRef.current.filter((w) => w.id !== id);
      watchlistRef.current = nextWatchlist;
      setWatchlist(nextWatchlist);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        moviesRef.current,
        nextWatchlist,
        aiDismissedRef.current,
        settingsCacheRef.current,
        res.server_time
      );
    },
    [persistIfLive]
  );

  const promoteWatchlistToMovie = useCallback(
    async (watchlistId: string, movieOverrides: Partial<Movie>): Promise<Movie> => {
      const res = await moveWatchlistToMovie(
        watchlistId,
        movieOverrides,
        settingsRef.current
      );
      const nextMovies = [
        res.movie,
        ...moviesRef.current.filter((m) => m.id !== res.movie.id)
      ];
      const nextWatchlist = watchlistRef.current.filter((w) => w.id !== watchlistId);
      moviesRef.current = nextMovies;
      watchlistRef.current = nextWatchlist;
      setMovies(nextMovies);
      setWatchlist(nextWatchlist);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        nextMovies,
        nextWatchlist,
        aiDismissedRef.current,
        settingsCacheRef.current,
        res.server_time
      );
      return res.movie;
    },
    [persistIfLive]
  );

  const syncGmailTickets = useCallback(async (): Promise<GmailSyncResult> => {
    const res = await callSyncGmailTickets(settingsRef.current);
    if (res.items.length > 0) {
      const addedIds = new Set(res.items.map((item) => item.id));
      const nextMovies = [
        ...res.items,
        ...moviesRef.current.filter((m) => !addedIds.has(m.id))
      ];
      moviesRef.current = nextMovies;
      setMovies(nextMovies);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        nextMovies,
        watchlistRef.current,
        aiDismissedRef.current,
        settingsCacheRef.current,
        res.server_time
      );
    }
    return res;
  }, [persistIfLive]);

  const checkStreaming = useCallback(
    async (params: CheckStreamingParams): Promise<CheckStreamingResult> => {
      const res = await callCheckStreaming(params, settingsRef.current);
      if (res.item) {
        const updatedItem = res.item;
        const prev = watchlistRef.current;
        const exists = prev.some((w) => w.id === updatedItem.id);
        const nextWatchlist = exists
          ? prev.map((w) => (w.id === updatedItem.id ? updatedItem : w))
          : [updatedItem, ...prev];
        watchlistRef.current = nextWatchlist;
        setWatchlist(nextWatchlist);
        setLastSyncedAt(res.server_time);
        persistIfLive(
          moviesRef.current,
          nextWatchlist,
          aiDismissedRef.current,
          settingsCacheRef.current,
          res.server_time
        );
      }
      return res;
    },
    [persistIfLive]
  );

  const aiTonightPick = useCallback(
    async (params: TonightPickParams = {}): Promise<TonightPickResult> => {
      return callAiTonightPick(params, settingsRef.current);
    },
    []
  );

  const aiRecommend = useCallback(
    async (params: AiRecommendParams = {}): Promise<AiRecommendResponse> => {
      const res = await callAiRecommend(params, settingsRef.current);
      const nextCache = upsertSettingsCacheArray(
        settingsCacheRef.current,
        'ai_last_recommendations',
        {
          recommendations: res.recommendations,
          generated_at: res.generated_at,
          focus_prompt: res.focus_prompt
        } satisfies AiRecommendationsCache,
        res.server_time
      );
      settingsCacheRef.current = nextCache;
      setSettingsCache(nextCache);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        moviesRef.current,
        watchlistRef.current,
        aiDismissedRef.current,
        nextCache,
        res.server_time
      );
      return res;
    },
    [persistIfLive]
  );

  const dismissRecommendation = useCallback(
    async (
      params: DismissRecommendationParams
    ): Promise<DismissRecommendationResponse> => {
      const res = await callDismissRecommendation(params, settingsRef.current);
      const prevDismissed = aiDismissedRef.current;
      const alreadyInList = prevDismissed.some((d) => d.id === res.item.id);
      const nextDismissed = alreadyInList
        ? prevDismissed
        : [res.item, ...prevDismissed];

      // Also reflect server-side pruning of settings_cache.ai_last_recommendations
      let nextCache = settingsCacheRef.current;
      const currentRecCache = parseAiRecommendationsCache(nextCache);
      if (currentRecCache) {
        const targetKey = normalizeTitleKey(res.item.title);
        const filteredRecs = currentRecCache.recommendations.filter((rec) => {
          const tk = normalizeTitleKey(rec.title);
          const ok = normalizeTitleKey(rec.original_title);
          return tk !== targetKey && ok !== targetKey;
        });
        if (filteredRecs.length !== currentRecCache.recommendations.length) {
          nextCache = upsertSettingsCacheArray(
            nextCache,
            'ai_last_recommendations',
            {
              recommendations: filteredRecs,
              generated_at: currentRecCache.generated_at,
              focus_prompt: currentRecCache.focus_prompt
            } satisfies AiRecommendationsCache,
            res.server_time
          );
        }
      }

      aiDismissedRef.current = nextDismissed;
      settingsCacheRef.current = nextCache;
      setAiDismissed(nextDismissed);
      setSettingsCache(nextCache);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        moviesRef.current,
        watchlistRef.current,
        nextDismissed,
        nextCache,
        res.server_time
      );
      return res;
    },
    [persistIfLive]
  );

  const deleteDismissed = useCallback(
    async (id: string): Promise<void> => {
      const res = await callDeleteDismissed(id, settingsRef.current);
      const nextDismissed = aiDismissedRef.current.filter((d) => d.id !== id);
      aiDismissedRef.current = nextDismissed;
      setAiDismissed(nextDismissed);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        moviesRef.current,
        watchlistRef.current,
        nextDismissed,
        settingsCacheRef.current,
        res.server_time
      );
    },
    [persistIfLive]
  );

  const aiViewingProfile = useCallback(
    async (params: AiViewingProfileParams = {}): Promise<AiViewingProfileResponse> => {
      const res = await callAiViewingProfile(params, settingsRef.current);
      const nextCache = upsertSettingsCacheArray(
        settingsCacheRef.current,
        'ai_viewing_profile',
        res.profile,
        res.server_time
      );
      settingsCacheRef.current = nextCache;
      setSettingsCache(nextCache);
      setLastSyncedAt(res.server_time);
      persistIfLive(
        moviesRef.current,
        watchlistRef.current,
        aiDismissedRef.current,
        nextCache,
        res.server_time
      );
      return res;
    },
    [persistIfLive]
  );

  const batchUpdateRanks = useCallback(
    async (updates: BatchRankUpdateItem[]): Promise<BatchUpdateRanksResponse> => {
      const res = await callBatchUpdateRanks(updates, settingsRef.current);
      if (res.updated_movies.length > 0) {
        const updatedMap = new Map(res.updated_movies.map((m) => [m.id, m]));
        const nextMovies = moviesRef.current.map((m) => updatedMap.get(m.id) ?? m);
        moviesRef.current = nextMovies;
        setMovies(nextMovies);
        setLastSyncedAt(res.server_time);
        persistIfLive(
          nextMovies,
          watchlistRef.current,
          aiDismissedRef.current,
          settingsCacheRef.current,
          res.server_time
        );
      }
      return res;
    },
    [persistIfLive]
  );

  const resetDemoData = useCallback(() => {
    const fresh = resetDemoDataset();
    if (settingsRef.current.demoMode) {
      moviesRef.current = fresh.movies;
      watchlistRef.current = fresh.watchlist;
      aiDismissedRef.current = fresh.aiDismissed;
      settingsCacheRef.current = fresh.settingsCache;
      setMovies(fresh.movies);
      setWatchlist(fresh.watchlist);
      setAiDismissed(fresh.aiDismissed);
      setSettingsCache(fresh.settingsCache);
      setLastSyncedAt(new Date().toISOString());
    }
  }, []);

  const dismissSyncError = useCallback(() => {
    setSyncError(null);
  }, []);

  const value: CineLogStoreValue = {
    settings,
    isConfigured,
    isReadyToUse,
    movies,
    watchlist,
    aiDismissed,
    settingsCache,
    lastRecommendations,
    viewingProfile,
    lastSyncedAt,
    isSyncing: syncTimer.isRunning,
    syncElapsedFormatted: syncTimer.formattedElapsed,
    syncError,
    dismissSyncError,
    refreshAll,
    saveMovie,
    removeMovie,
    saveWatchlistItem,
    removeWatchlistItem,
    promoteWatchlistToMovie,
    syncGmailTickets,
    checkStreaming,
    aiTonightPick,
    aiRecommend,
    dismissRecommendation,
    deleteDismissed,
    aiViewingProfile,
    batchUpdateRanks,
    resetDemoData
  };

  return <CineLogContext.Provider value={value}>{children}</CineLogContext.Provider>;
}

export function useCineLogStore(): CineLogStoreValue {
  const ctx = useContext(CineLogContext);
  if (!ctx) {
    throw new Error('useCineLogStore must be used within CineLogProvider');
  }
  return ctx;
}
