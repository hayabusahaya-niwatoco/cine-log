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
  aiTonightPick as callAiTonightPick,
  checkStreaming as callCheckStreaming,
  deleteMovie,
  deleteWatchlist,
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
  CheckStreamingParams,
  CheckStreamingResult,
  ConnectionSettings,
  GmailSyncResult,
  Movie,
  TonightPickParams,
  TonightPickResult,
  WatchlistItem
} from '../types/models';

const LIVE_CACHE_KEY = 'cine_log_v2_live_cache_v1';

interface LiveCachePayload {
  movies: Movie[];
  watchlist: WatchlistItem[];
  lastSyncedAt: string | null;
}

function readLiveCache(): LiveCachePayload {
  if (typeof window === 'undefined') {
    return { movies: [], watchlist: [], lastSyncedAt: null };
  }
  try {
    const raw = window.localStorage.getItem(LIVE_CACHE_KEY);
    if (!raw) {
      return { movies: [], watchlist: [], lastSyncedAt: null };
    }
    const parsed = JSON.parse(raw) as Partial<LiveCachePayload>;
    return {
      movies: Array.isArray(parsed.movies) ? parsed.movies : [],
      watchlist: Array.isArray(parsed.watchlist) ? parsed.watchlist : [],
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null
    };
  } catch {
    return { movies: [], watchlist: [], lastSyncedAt: null };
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

export interface CineLogStoreValue {
  settings: ConnectionSettings;
  isConfigured: boolean;
  isReadyToUse: boolean;
  movies: Movie[];
  watchlist: WatchlistItem[];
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
        lastSyncedAt: null as string | null
      };
    }
    return readLiveCache();
    // Only run on first mount; mode transitions handled in effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [movies, setMovies] = useState<Movie[]>(initialData.movies);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>(initialData.watchlist);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(initialData.lastSyncedAt);
  const [syncError, setSyncError] = useState<string | null>(null);

  const syncTimer = useElapsedTimer();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const moviesRef = useRef(movies);
  moviesRef.current = movies;
  const watchlistRef = useRef(watchlist);
  watchlistRef.current = watchlist;

  const isConfigured = Boolean(settings.gasUrl && settings.passcode);
  const isReadyToUse = settings.demoMode || isConfigured;

  const persistIfLive = useCallback(
    (nextMovies: Movie[], nextWatchlist: WatchlistItem[], nextSyncedAt: string | null) => {
      if (!settingsRef.current.demoMode) {
        writeLiveCache({
          movies: nextMovies,
          watchlist: nextWatchlist,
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
      setMovies(res.movies);
      setWatchlist(res.watchlist);
      setLastSyncedAt(res.server_time);
      if (!current.demoMode) {
        writeLiveCache({
          movies: res.movies,
          watchlist: res.watchlist,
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
      setMovies(demo.movies);
      setWatchlist(demo.watchlist);
      setLastSyncedAt(new Date().toISOString());
      return;
    }

    const cached = readLiveCache();
    setMovies(cached.movies);
    setWatchlist(cached.watchlist);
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
      persistIfLive(nextMovies, watchlistRef.current, res.server_time);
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
      persistIfLive(nextMovies, watchlistRef.current, res.server_time);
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
      persistIfLive(moviesRef.current, nextWatchlist, res.server_time);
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
      persistIfLive(moviesRef.current, nextWatchlist, res.server_time);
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
      persistIfLive(nextMovies, nextWatchlist, res.server_time);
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
      persistIfLive(nextMovies, watchlistRef.current, res.server_time);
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
        persistIfLive(moviesRef.current, nextWatchlist, res.server_time);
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

  const resetDemoData = useCallback(() => {
    const fresh = resetDemoDataset();
    if (settingsRef.current.demoMode) {
      setMovies(fresh.movies);
      setWatchlist(fresh.watchlist);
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
