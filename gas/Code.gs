/**
 * CINE LOG v2 — Google Apps Script Unified Web API & Legacy Migration
 *
 * Security & Storage Rules:
 * - Zero hardcoded secrets, Spreadsheet IDs, Folder IDs, or URLs.
 * - Secrets live exclusively in Script Properties:
 *   API_PASSCODE, TMDB_API_KEY, GEMINI_API_KEY,
 *   GEMINI_FAST_MODEL (default: 'gemini-4-hydrogen'),
 *   GEMINI_DEEP_MODEL (default: 'gemini-4-hydrogen'),
 *   SVG_FOLDER_ID, LEGACY_SHEET_ID (temporary for migration).
 * - All CRUD mutations use UUID `id` lookup inside LockService.getScriptLock().
 * - All dates/timestamps are persisted and returned strictly as strings.
 */

var DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
var LOCK_TIMEOUT_MS = 15000;
var JST_TIMEZONE = 'Asia/Tokyo';
var TMDB_API_BASE = 'https://api.themoviedb.org/3';
var TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
var TMDB_SEARCH_MAX_RESULTS = 8;

var SHEET_SCHEMAS = {
  movies: [
    'id',
    'status',
    'source',
    'gmail_message_id',
    'title',
    'original_title',
    'tmdb_id',
    'poster_url',
    'svg_poster_file_id',
    'release_date',
    'director',
    'cast',
    'genres',
    'runtime_min',
    'watched_date',
    'rating',
    'one_liner',
    'memo',
    'watch_method',
    'venue_or_service',
    'format_tags',
    'mood_tags',
    'year_best_rank',
    'created_at',
    'updated_at'
  ],
  watchlist: [
    'id',
    'added_date',
    'title',
    'original_title',
    'tmdb_id',
    'poster_url',
    'release_date',
    'director',
    'cast',
    'genres',
    'runtime_min',
    'mood_tags',
    'priority',
    'planned_format',
    'note',
    'streaming_jp_json',
    'streaming_checked_at',
    'created_at',
    'updated_at'
  ],
  ai_dismissed: [
    'id',
    'tmdb_id',
    'title',
    'reason',
    'dismissed_at'
  ],
  settings_cache: [
    'key',
    'value_json',
    'updated_at'
  ]
};

var SHEET_NAMES = ['movies', 'watchlist', 'ai_dismissed', 'settings_cache'];

/**
 * Minimal health endpoint. Never exposes spreadsheet contents or configuration.
 */
function doGet(e) {
  return jsonOutput_({
    ok: true,
    app: 'cine-log',
    message: 'Use POST with passcode'
  });
}

/**
 * Main POST API router.
 * Expects JSON body sent as `text/plain; charset=utf-8` to avoid CORS preflight.
 */
function doPost(e) {
  try {
    var rawBody = e && e.postData && typeof e.postData.contents === 'string'
      ? e.postData.contents
      : '';
    if (!rawBody) {
      return jsonOutput_({
        ok: false,
        error: 'BAD_REQUEST',
        message: 'Request body is required'
      });
    }

    var body;
    try {
      body = JSON.parse(rawBody);
    } catch (parseErr) {
      return jsonOutput_({
        ok: false,
        error: 'INVALID_JSON',
        message: 'Request body must be valid JSON'
      });
    }

    var props = PropertiesService.getScriptProperties();
    var expectedPasscode = trimString_(props.getProperty('API_PASSCODE'));
    var providedPasscode = body && typeof body.passcode === 'string' ? body.passcode : '';

    if (!expectedPasscode || !constantTimeEquals_(providedPasscode, expectedPasscode)) {
      return jsonOutput_({
        ok: false,
        error: 'UNAUTHORIZED',
        message: 'Invalid or unconfigured passcode'
      });
    }

    var action = body && typeof body.action === 'string' ? body.action : '';
    var payload = (body && body.payload && typeof body.payload === 'object') ? body.payload : {};

    switch (action) {
      case 'ping':
        return jsonOutput_(handlePing_(props));
      case 'list_all':
        return jsonOutput_(handleListAll_(payload));
      case 'upsert_movie':
        return jsonOutput_(withScriptLock_(function () {
          return handleUpsertMovie_(payload);
        }));
      case 'delete_movie':
        return jsonOutput_(withScriptLock_(function () {
          return handleDeleteById_('movies', payload);
        }));
      case 'upsert_watchlist':
        return jsonOutput_(withScriptLock_(function () {
          return handleUpsertWatchlist_(payload);
        }));
      case 'delete_watchlist':
        return jsonOutput_(withScriptLock_(function () {
          return handleDeleteById_('watchlist', payload);
        }));
      case 'move_watchlist_to_movie':
        return jsonOutput_(withScriptLock_(function () {
          return handleMoveWatchlistToMovie_(payload);
        }));
      case 'search_tmdb':
        return jsonOutput_(handleSearchTmdb_(props, payload));
      case 'get_tmdb_detail':
        return jsonOutput_(handleGetTmdbDetail_(props, payload));
      default:
        return jsonOutput_({
          ok: false,
          error: 'UNKNOWN_ACTION',
          message: 'Unsupported action: ' + String(action)
        });
    }
  } catch (err) {
    return jsonOutput_({
      ok: false,
      error: err && err.code ? String(err.code) : 'INTERNAL_ERROR',
      message: err && err.message ? String(err.message) : String(err)
    });
  }
}

/**
 * Ensures all 4 target sheets exist with exact header rows and frozen row 1.
 * Safe and idempotent to run multiple times from the GAS editor.
 */
function initSheets() {
  var ss = getDbSpreadsheet_();
  var created = [];
  var verified = [];

  for (var i = 0; i < SHEET_NAMES.length; i++) {
    var sheetName = SHEET_NAMES[i];
    var headers = SHEET_SCHEMAS[sheetName];
    var sheet = ss.getSheetByName(sheetName);

    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      writeHeaderRow_(sheet, headers);
      created.push(sheetName);
    } else if (sheet.getLastRow() === 0) {
      writeHeaderRow_(sheet, headers);
      created.push(sheetName);
    } else {
      sheet.setFrozenRows(1);
      verified.push(sheetName);
    }
  }

  return {
    ok: true,
    created: created,
    verified: verified
  };
}

/**
 * Idempotently migrates legacy `Sheet1` -> `movies` and `Watchlist` -> `watchlist`
 * using `LEGACY_SHEET_ID` from Script Properties.
 */
function migrateFromLegacySheet() {
  var props = PropertiesService.getScriptProperties();
  var legacySheetId = trimString_(props.getProperty('LEGACY_SHEET_ID'));
  if (!legacySheetId) {
    throw createError_('MISSING_LEGACY_SHEET_ID', 'Script Property LEGACY_SHEET_ID is not set');
  }

  return withScriptLock_(function () {
    initSheets();

    var targetSs = getDbSpreadsheet_();
    var legacySs = SpreadsheetApp.openById(legacySheetId);
    if (!legacySs) {
      throw createError_('LEGACY_SHEET_NOT_FOUND', 'Could not open legacy spreadsheet');
    }

    var nowIso = getNowIso_();
    var movieResult = migrateLegacyMovies_(
      legacySs.getSheetByName('Sheet1'),
      targetSs.getSheetByName('movies'),
      nowIso
    );
    var watchlistResult = migrateLegacyWatchlist_(
      legacySs.getSheetByName('Watchlist'),
      targetSs.getSheetByName('watchlist'),
      nowIso
    );

    return {
      ok: true,
      migratedMovies: movieResult.migrated,
      skippedMovies: movieResult.skipped,
      migratedWatchlist: watchlistResult.migrated,
      skippedWatchlist: watchlistResult.skipped
    };
  });
}

// ============================================================================
// Action Handlers
// ============================================================================

function handlePing_(props) {
  var ss = getDbSpreadsheet_();
  var sheetsStatus = {};

  for (var i = 0; i < SHEET_NAMES.length; i++) {
    var name = SHEET_NAMES[i];
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheetsStatus[name] = { exists: false, count: 0 };
    } else {
      var lastRow = sheet.getLastRow();
      sheetsStatus[name] = {
        exists: true,
        count: lastRow > 1 ? lastRow - 1 : 0
      };
    }
  }

  var fastModel = trimString_(props.getProperty('GEMINI_FAST_MODEL')) || DEFAULT_GEMINI_MODEL;
  var deepModel = trimString_(props.getProperty('GEMINI_DEEP_MODEL')) || DEFAULT_GEMINI_MODEL;

  return {
    ok: true,
    sheets: sheetsStatus,
    config: {
      hasTmdbKey: Boolean(trimString_(props.getProperty('TMDB_API_KEY'))),
      hasGeminiKey: Boolean(trimString_(props.getProperty('GEMINI_API_KEY'))),
      fastModel: fastModel,
      deepModel: deepModel,
      hasSvgFolder: Boolean(trimString_(props.getProperty('SVG_FOLDER_ID')))
    },
    server_time: getNowIso_()
  };
}

function handleListAll_(payload) {
  var ss = getDbSpreadsheet_();
  var sinceStr = payload && typeof payload.since === 'string' ? trimString_(payload.since) : '';
  var sinceMs = sinceStr ? Date.parse(sinceStr) : NaN;
  var hasSince = !isNaN(sinceMs);

  var movies = readSheetObjects_(ss.getSheetByName('movies'), SHEET_SCHEMAS.movies);
  var watchlist = readSheetObjects_(ss.getSheetByName('watchlist'), SHEET_SCHEMAS.watchlist);
  var aiDismissed = readSheetObjects_(ss.getSheetByName('ai_dismissed'), SHEET_SCHEMAS.ai_dismissed);
  var settingsCache = readSheetObjects_(ss.getSheetByName('settings_cache'), SHEET_SCHEMAS.settings_cache);

  if (hasSince) {
    movies = filterBySince_(movies, 'updated_at', sinceMs);
    watchlist = filterBySince_(watchlist, 'updated_at', sinceMs);
    aiDismissed = filterBySince_(aiDismissed, 'dismissed_at', sinceMs);
    settingsCache = filterBySince_(settingsCache, 'updated_at', sinceMs);
  }

  return {
    ok: true,
    movies: movies,
    watchlist: watchlist,
    ai_dismissed: aiDismissed,
    settings_cache: settingsCache,
    server_time: getNowIso_()
  };
}

function handleUpsertMovie_(payload) {
  initSheets();
  var ss = getDbSpreadsheet_();
  var sheet = ss.getSheetByName('movies');
  var input = (payload && payload.movie && typeof payload.movie === 'object')
    ? payload.movie
    : payload;

  if (!input || typeof input !== 'object') {
    throw createError_('BAD_REQUEST', 'Movie payload is required');
  }

  var nowIso = getNowIso_();
  var targetId = trimString_(input.id) || Utilities.getUuid();
  var found = findRowById_(sheet, SHEET_SCHEMAS.movies, targetId);
  var existing = found ? found.record : null;

  if (!existing && !trimString_(input.title)) {
    throw createError_('VALIDATION_ERROR', 'title is required when creating a movie');
  }

  var merged = buildMovieRecord_(input, existing, targetId, nowIso);
  writeUpsertRow_(sheet, SHEET_SCHEMAS.movies, found ? found.rowNumber : -1, merged);

  return {
    ok: true,
    movie: merged,
    server_time: nowIso
  };
}

function handleUpsertWatchlist_(payload) {
  initSheets();
  var ss = getDbSpreadsheet_();
  var sheet = ss.getSheetByName('watchlist');
  var input = (payload && payload.item && typeof payload.item === 'object')
    ? payload.item
    : payload;

  if (!input || typeof input !== 'object') {
    throw createError_('BAD_REQUEST', 'Watchlist payload is required');
  }

  var nowIso = getNowIso_();
  var targetId = trimString_(input.id) || Utilities.getUuid();
  var found = findRowById_(sheet, SHEET_SCHEMAS.watchlist, targetId);
  var existing = found ? found.record : null;

  if (!existing && !trimString_(input.title)) {
    throw createError_('VALIDATION_ERROR', 'title is required when creating a watchlist item');
  }

  var merged = buildWatchlistRecord_(input, existing, targetId, nowIso);
  writeUpsertRow_(sheet, SHEET_SCHEMAS.watchlist, found ? found.rowNumber : -1, merged);

  return {
    ok: true,
    item: merged,
    server_time: nowIso
  };
}

function handleDeleteById_(sheetName, payload) {
  initSheets();
  var targetId = trimString_(payload && payload.id);
  if (!targetId) {
    throw createError_('VALIDATION_ERROR', 'id is required for deletion');
  }

  var ss = getDbSpreadsheet_();
  var sheet = ss.getSheetByName(sheetName);
  var found = findRowById_(sheet, SHEET_SCHEMAS[sheetName], targetId);

  if (!found) {
    return {
      ok: true,
      id: targetId,
      deleted: false,
      server_time: getNowIso_()
    };
  }

  sheet.deleteRow(found.rowNumber);
  return {
    ok: true,
    id: targetId,
    deleted: true,
    server_time: getNowIso_()
  };
}

function handleMoveWatchlistToMovie_(payload) {
  initSheets();
  var watchlistId = trimString_(
    (payload && payload.watchlist_id) || (payload && payload.id)
  );
  if (!watchlistId) {
    throw createError_('VALIDATION_ERROR', 'watchlist_id is required');
  }

  var ss = getDbSpreadsheet_();
  var watchlistSheet = ss.getSheetByName('watchlist');
  var moviesSheet = ss.getSheetByName('movies');

  var foundWatch = findRowById_(watchlistSheet, SHEET_SCHEMAS.watchlist, watchlistId);
  if (!foundWatch) {
    throw createError_('NOT_FOUND', 'Watchlist item not found: ' + watchlistId);
  }

  var watchItem = foundWatch.record;
  var overrides = (payload && payload.movie && typeof payload.movie === 'object')
    ? payload.movie
    : payload;
  var nowIso = getNowIso_();

  var movieId = trimString_(
    (payload && payload.movie_id) ||
    (payload && payload.movie && payload.movie.id)
  ) || Utilities.getUuid();

  var existingMovie = findRowById_(moviesSheet, SHEET_SCHEMAS.movies, movieId);

  var seedFromWatchlist = {
    id: movieId,
    status: pickField_(overrides, 'status', 'logged'),
    source: pickField_(overrides, 'source', 'manual'),
    gmail_message_id: pickField_(overrides, 'gmail_message_id', ''),
    title: pickField_(overrides, 'title', watchItem.title),
    original_title: pickField_(overrides, 'original_title', watchItem.original_title),
    tmdb_id: pickField_(overrides, 'tmdb_id', watchItem.tmdb_id),
    poster_url: pickField_(overrides, 'poster_url', watchItem.poster_url),
    svg_poster_file_id: pickField_(overrides, 'svg_poster_file_id', ''),
    release_date: pickField_(overrides, 'release_date', watchItem.release_date),
    director: pickField_(overrides, 'director', watchItem.director),
    cast: pickField_(overrides, 'cast', watchItem.cast),
    genres: pickField_(overrides, 'genres', watchItem.genres),
    runtime_min: pickField_(overrides, 'runtime_min', watchItem.runtime_min),
    watched_date: pickField_(overrides, 'watched_date', formatDateAsiaTokyo_(new Date())),
    rating: pickField_(overrides, 'rating', ''),
    one_liner: pickField_(overrides, 'one_liner', ''),
    memo: pickField_(overrides, 'memo', ''),
    watch_method: pickField_(overrides, 'watch_method', watchItem.planned_format || ''),
    venue_or_service: pickField_(overrides, 'venue_or_service', ''),
    format_tags: pickField_(overrides, 'format_tags', ''),
    mood_tags: pickField_(overrides, 'mood_tags', watchItem.mood_tags),
    year_best_rank: pickField_(overrides, 'year_best_rank', '')
  };

  var movieRecord = buildMovieRecord_(
    seedFromWatchlist,
    existingMovie ? existingMovie.record : null,
    movieId,
    nowIso
  );

  writeUpsertRow_(
    moviesSheet,
    SHEET_SCHEMAS.movies,
    existingMovie ? existingMovie.rowNumber : -1,
    movieRecord
  );
  watchlistSheet.deleteRow(foundWatch.rowNumber);

  return {
    ok: true,
    movie: movieRecord,
    deleted_watchlist_id: watchlistId,
    server_time: nowIso
  };
}

function handleSearchTmdb_(props, payload) {
  var credential = getTmdbCredential_(props);
  var query = trimString_(payload && payload.query);
  if (!query) {
    throw createError_('VALIDATION_ERROR', 'query is required');
  }

  var year = trimString_(payload && payload.year);
  var params = [
    ['query', query],
    ['language', 'ja-JP'],
    ['include_adult', 'false']
  ];
  if (year) {
    params.push(['year', year]);
  }

  var data = fetchTmdbJson_(credential, '/search/movie', params);
  var rawResults = data && Array.isArray(data.results) ? data.results : [];
  var limit = Math.min(rawResults.length, TMDB_SEARCH_MAX_RESULTS);
  var candidates = [];

  for (var i = 0; i < limit; i++) {
    var item = rawResults[i] || {};
    var title = trimString_(item.title) || trimString_(item.original_title);
    candidates.push({
      tmdb_id: item.id !== undefined && item.id !== null ? String(item.id) : '',
      title: title,
      original_title: trimString_(item.original_title),
      release_date: trimString_(item.release_date),
      poster_url: buildTmdbPosterUrl_(item.poster_path),
      overview: trimString_(item.overview)
    });
  }

  return {
    ok: true,
    results: candidates,
    server_time: getNowIso_()
  };
}

function handleGetTmdbDetail_(props, payload) {
  var credential = getTmdbCredential_(props);
  var tmdbId = trimString_(payload && payload.tmdb_id);
  if (!tmdbId || !/^\d+$/.test(tmdbId)) {
    throw createError_('VALIDATION_ERROR', 'Valid numeric tmdb_id is required');
  }

  var data = fetchTmdbJson_(credential, '/movie/' + tmdbId, [
    ['language', 'ja-JP'],
    ['append_to_response', 'credits']
  ]);

  var directors = [];
  var seenDirectors = {};
  var crewList = data && data.credits && Array.isArray(data.credits.crew)
    ? data.credits.crew
    : [];
  for (var c = 0; c < crewList.length; c++) {
    var crewMember = crewList[c];
    if (crewMember && crewMember.job === 'Director') {
      var dirName = trimString_(crewMember.name);
      if (dirName && !seenDirectors[dirName]) {
        seenDirectors[dirName] = true;
        directors.push(dirName);
      }
    }
  }

  var topCast = [];
  var castList = data && data.credits && Array.isArray(data.credits.cast)
    ? data.credits.cast.slice().sort(function (a, b) {
        var oa = a && typeof a.order === 'number' ? a.order : 999999;
        var ob = b && typeof b.order === 'number' ? b.order : 999999;
        return oa - ob;
      })
    : [];
  for (var k = 0; k < castList.length && topCast.length < 3; k++) {
    var castMember = castList[k];
    var actorName = trimString_(castMember && castMember.name);
    if (actorName) {
      topCast.push(actorName);
    }
  }

  var genreNames = [];
  var genresList = data && Array.isArray(data.genres) ? data.genres : [];
  for (var g = 0; g < genresList.length; g++) {
    var gName = trimString_(genresList[g] && genresList[g].name);
    if (gName) {
      genreNames.push(gName);
    }
  }

  var runtimeNum = data && typeof data.runtime === 'number'
    ? data.runtime
    : parseInt(trimString_(data && data.runtime), 10);
  var runtimeMin = !isNaN(runtimeNum) && runtimeNum > 0 ? String(runtimeNum) : '';

  var resolvedTitle = trimString_(data && data.title) || trimString_(data && data.original_title);

  return {
    ok: true,
    detail: {
      tmdb_id: data && data.id !== undefined && data.id !== null ? String(data.id) : tmdbId,
      title: resolvedTitle,
      original_title: trimString_(data && data.original_title),
      release_date: trimString_(data && data.release_date),
      poster_url: buildTmdbPosterUrl_(data && data.poster_path),
      director: directors.join('、'),
      cast: topCast.join('、'),
      genres: genreNames.join(','),
      runtime_min: runtimeMin,
      overview: trimString_(data && data.overview)
    },
    server_time: getNowIso_()
  };
}

function getTmdbCredential_(props) {
  var raw = trimString_(props && props.getProperty('TMDB_API_KEY'));
  if (!raw) {
    throw createError_(
      'MISSING_TMDB_API_KEY',
      'Script Property TMDB_API_KEY is not configured in GAS'
    );
  }
  if (/^Bearer\s+eyJ/i.test(raw)) {
    return trimString_(raw.replace(/^Bearer\s+/i, ''));
  }
  return raw;
}

function isTmdbBearerToken_(credential) {
  return typeof credential === 'string' && credential.indexOf('eyJ') === 0;
}

function buildTmdbPosterUrl_(posterPath) {
  var cleaned = trimString_(posterPath);
  if (!cleaned) {
    return '';
  }
  var normalizedPath = cleaned.charAt(0) === '/' ? cleaned : '/' + cleaned;
  return TMDB_POSTER_BASE + normalizedPath;
}

function fetchTmdbJson_(credential, endpointPath, queryPairs) {
  var useBearer = isTmdbBearerToken_(credential);
  var allPairs = [];

  if (!useBearer) {
    allPairs.push(['api_key', credential]);
  }
  for (var i = 0; i < queryPairs.length; i++) {
    allPairs.push(queryPairs[i]);
  }

  var queryParts = [];
  for (var q = 0; q < allPairs.length; q++) {
    queryParts.push(
      encodeURIComponent(allPairs[q][0]) + '=' + encodeURIComponent(allPairs[q][1])
    );
  }

  var url = TMDB_API_BASE + endpointPath + (queryParts.length > 0 ? '?' + queryParts.join('&') : '');
  var headers = {
    Accept: 'application/json'
  };
  if (useBearer) {
    headers.Authorization = 'Bearer ' + credential;
  }

  var response;
  try {
    response = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true
    });
  } catch (netErr) {
    var netMsg = redactSecret_(
      netErr && netErr.message ? String(netErr.message) : String(netErr),
      credential
    );
    throw createError_('TMDB_NETWORK_ERROR', 'Failed to connect to TMDb API: ' + netMsg);
  }

  var statusCode = response.getResponseCode();
  var bodyText = response.getContentText();

  if (statusCode < 200 || statusCode >= 300) {
    var apiDetail = '';
    try {
      var errObj = JSON.parse(bodyText);
      if (errObj && errObj.status_message) {
        apiDetail = ': ' + redactSecret_(String(errObj.status_message), credential);
      }
    } catch (ignoreErr) {
      // Non-JSON upstream error body
    }
    throw createError_(
      'TMDB_API_ERROR',
      'TMDb API error (HTTP ' + String(statusCode) + ')' + apiDetail
    );
  }

  try {
    return JSON.parse(bodyText);
  } catch (parseErr) {
    throw createError_('TMDB_INVALID_JSON', 'Invalid JSON returned from TMDb API');
  }
}

function redactSecret_(text, secret) {
  if (!text || !secret) {
    return text || '';
  }
  var encoded = encodeURIComponent(secret);
  return String(text).split(secret).join('[REDACTED]').split(encoded).join('[REDACTED]');
}

// ============================================================================
// Legacy Migration Helpers
// ============================================================================

function migrateLegacyMovies_(legacySheet, targetSheet, nowIso) {
  if (!legacySheet) {
    return { migrated: 0, skipped: 0 };
  }

  var grid = readSheetGridWithDisplay_(legacySheet);
  if (grid.values.length === 0) {
    return { migrated: 0, skipped: 0 };
  }

  var headerRowIdx = detectLegacyHeaderRow_(grid.values, grid.displayValues);
  if (headerRowIdx === -1) {
    throw createError_(
      'LEGACY_HEADER_NOT_FOUND',
      'Could not find header row containing both タイトル and id in Sheet1'
    );
  }

  var colMap = buildHeaderMap_(grid.values[headerRowIdx], grid.displayValues[headerRowIdx]);
  var existingRecords = readSheetObjects_(targetSheet, SHEET_SCHEMAS.movies);
  var existingIds = {};
  for (var e = 0; e < existingRecords.length; e++) {
    if (existingRecords[e].id) {
      existingIds[existingRecords[e].id] = true;
    }
  }

  var rowsToAppend = [];
  var skipped = 0;

  for (var r = headerRowIdx + 1; r < grid.values.length; r++) {
    var rowVals = grid.values[r];
    var rowDisp = grid.displayValues[r] || [];

    var rawId = getLegacyTextCell_(rowVals, rowDisp, colMap, ['id']);
    var title = getLegacyTextCell_(rowVals, rowDisp, colMap, ['タイトル', 'title']);

    if (!rawId && !title) {
      continue;
    }

    var recordId = rawId || Utilities.getUuid();
    if (existingIds[recordId]) {
      skipped++;
      continue;
    }

    var rawFormat = getLegacyTextCell_(rowVals, rowDisp, colMap, [
      '鑑賞形式',
      '視聴形式',
      '鑑賞方法',
      '視聴方法',
      'watch_method'
    ]);
    var normalizedFormat = normalizeLegacyWatchFormat_(rawFormat);

    var watchedDate = getLegacyNormalizedDateCell_(rowVals, rowDisp, colMap, [
      '視聴日付',
      '鑑賞日',
      '視聴日',
      '鑑賞日付',
      'watched_date'
    ]);
    var releaseDate = getLegacyReleaseDateCell_(rowVals, rowDisp, colMap, [
      '公開日',
      'release_date'
    ]);

    var preservedUpdatedAt = getLegacyTimestampCell_(rowVals, rowDisp, colMap, [
      'updated_at',
      '更新日時',
      '更新日'
    ]) || nowIso;
    var preservedCreatedAt = getLegacyTimestampCell_(rowVals, rowDisp, colMap, [
      'created_at',
      '作成日時',
      '登録日'
    ]) || preservedUpdatedAt;

    var existingFormatTags = getLegacyTextCell_(rowVals, rowDisp, colMap, ['format_tags']);
    var formatTags = normalizedFormat.format_tags || existingFormatTags;

    var movieObj = {
      id: recordId,
      status: 'logged',
      source: 'migrated',
      gmail_message_id: '',
      title: title,
      original_title: getLegacyTextCell_(rowVals, rowDisp, colMap, ['原題', 'original_title']),
      tmdb_id: getLegacyTextCell_(rowVals, rowDisp, colMap, ['tmdb_id', 'TMDb ID', 'TMDB_ID']),
      poster_url: getLegacyTextCell_(rowVals, rowDisp, colMap, ['poster_url', 'ポスターURL', 'ポスター']),
      svg_poster_file_id: '',
      release_date: releaseDate,
      director: getLegacyTextCell_(rowVals, rowDisp, colMap, ['監督', 'director']),
      cast: getLegacyTextCell_(rowVals, rowDisp, colMap, ['主演', 'キャスト', 'cast']),
      genres: getLegacyTextCell_(rowVals, rowDisp, colMap, ['ジャンル', 'genres']),
      runtime_min: getLegacyTextCell_(rowVals, rowDisp, colMap, ['上映時間', '上映時間(分)', '上映時間（分）', 'runtime_min']),
      watched_date: watchedDate,
      rating: getLegacyTextCell_(rowVals, rowDisp, colMap, ['評価', 'スコア', '星', 'rating']),
      one_liner: '',
      memo: getLegacyTextCell_(rowVals, rowDisp, colMap, ['所感', '感想', 'メモ', 'memo']),
      watch_method: normalizedFormat.watch_method,
      venue_or_service: getLegacyTextCell_(rowVals, rowDisp, colMap, ['映画館・サービス', '劇場・サービス', '鑑賞場所', 'venue_or_service']),
      format_tags: formatTags,
      mood_tags: getLegacyTextCell_(rowVals, rowDisp, colMap, ['mood_tags', 'ムード']),
      year_best_rank: getLegacyTextCell_(rowVals, rowDisp, colMap, ['year_best_rank', '年間ベスト']),
      created_at: preservedCreatedAt,
      updated_at: preservedUpdatedAt
    };

    rowsToAppend.push(objectToRowArray_(SHEET_SCHEMAS.movies, movieObj));
    existingIds[recordId] = true;
  }

  appendRowsPlainText_(targetSheet, SHEET_SCHEMAS.movies, rowsToAppend);

  return {
    migrated: rowsToAppend.length,
    skipped: skipped
  };
}

function migrateLegacyWatchlist_(legacySheet, targetSheet, nowIso) {
  if (!legacySheet) {
    return { migrated: 0, skipped: 0 };
  }

  var grid = readSheetGridWithDisplay_(legacySheet);
  if (grid.values.length === 0) {
    return { migrated: 0, skipped: 0 };
  }

  var headerRowIdx = detectLegacyHeaderRow_(grid.values, grid.displayValues);
  if (headerRowIdx === -1) {
    throw createError_(
      'LEGACY_HEADER_NOT_FOUND',
      'Could not find header row containing both タイトル and id in Watchlist'
    );
  }

  var colMap = buildHeaderMap_(grid.values[headerRowIdx], grid.displayValues[headerRowIdx]);
  var existingRecords = readSheetObjects_(targetSheet, SHEET_SCHEMAS.watchlist);
  var existingIds = {};
  for (var e = 0; e < existingRecords.length; e++) {
    if (existingRecords[e].id) {
      existingIds[existingRecords[e].id] = true;
    }
  }

  var rowsToAppend = [];
  var skipped = 0;

  for (var r = headerRowIdx + 1; r < grid.values.length; r++) {
    var rowVals = grid.values[r];
    var rowDisp = grid.displayValues[r] || [];

    var rawId = getLegacyTextCell_(rowVals, rowDisp, colMap, ['id']);
    var title = getLegacyTextCell_(rowVals, rowDisp, colMap, ['タイトル', 'title']);

    if (!rawId && !title) {
      continue;
    }

    var recordId = rawId || Utilities.getUuid();
    if (existingIds[recordId]) {
      skipped++;
      continue;
    }

    var addedDate = getLegacyNormalizedDateCell_(rowVals, rowDisp, colMap, [
      '追加日',
      '追加日付',
      '登録日',
      'added_date'
    ]);
    var releaseDate = getLegacyReleaseDateCell_(rowVals, rowDisp, colMap, [
      '公開日',
      'release_date'
    ]);
    var rawPriority = getLegacyTextCell_(rowVals, rowDisp, colMap, ['優先度', 'priority']);

    var preservedUpdatedAt = getLegacyTimestampCell_(rowVals, rowDisp, colMap, [
      'updated_at',
      '更新日時',
      '更新日'
    ]) || nowIso;
    var preservedCreatedAt = getLegacyTimestampCell_(rowVals, rowDisp, colMap, [
      'created_at',
      '作成日時'
    ]) || preservedUpdatedAt;

    var watchObj = {
      id: recordId,
      added_date: addedDate,
      title: title,
      original_title: getLegacyTextCell_(rowVals, rowDisp, colMap, ['原題', 'original_title']),
      tmdb_id: getLegacyTextCell_(rowVals, rowDisp, colMap, ['tmdb_id', 'TMDb ID', 'TMDB_ID']),
      poster_url: getLegacyTextCell_(rowVals, rowDisp, colMap, ['poster_url', 'ポスターURL', 'ポスター']),
      release_date: releaseDate,
      director: getLegacyTextCell_(rowVals, rowDisp, colMap, ['監督', 'director']),
      cast: getLegacyTextCell_(rowVals, rowDisp, colMap, ['主演', 'キャスト', 'cast']),
      genres: getLegacyTextCell_(rowVals, rowDisp, colMap, ['ジャンル', 'genres']),
      runtime_min: getLegacyTextCell_(rowVals, rowDisp, colMap, ['上映時間', '上映時間(分)', '上映時間（分）', 'runtime_min']),
      mood_tags: getLegacyTextCell_(rowVals, rowDisp, colMap, ['mood_tags', 'ムード']),
      priority: normalizePriority_(rawPriority),
      planned_format: getLegacyTextCell_(rowVals, rowDisp, colMap, ['鑑賞予定形式', '視聴予定形式', '予定形式', 'planned_format']),
      note: getLegacyTextCell_(rowVals, rowDisp, colMap, ['メモ', '備考', '所感', 'note']),
      streaming_jp_json: '',
      streaming_checked_at: '',
      created_at: preservedCreatedAt,
      updated_at: preservedUpdatedAt
    };

    rowsToAppend.push(objectToRowArray_(SHEET_SCHEMAS.watchlist, watchObj));
    existingIds[recordId] = true;
  }

  appendRowsPlainText_(targetSheet, SHEET_SCHEMAS.watchlist, rowsToAppend);

  return {
    migrated: rowsToAppend.length,
    skipped: skipped
  };
}

/**
 * Finds the first row index (0-based) containing both `タイトル` and `id`.
 */
function detectLegacyHeaderRow_(values, displayValues) {
  for (var r = 0; r < values.length; r++) {
    var row = values[r] || [];
    var dispRow = (displayValues && displayValues[r]) ? displayValues[r] : [];
    var hasTitle = false;
    var hasId = false;

    for (var c = 0; c < row.length; c++) {
      var label = trimString_(dispRow[c] !== undefined && dispRow[c] !== '' ? dispRow[c] : row[c]);
      if (label === 'タイトル') {
        hasTitle = true;
      } else if (label === 'id') {
        hasId = true;
      }
    }

    if (hasTitle && hasId) {
      return r;
    }
  }
  return -1;
}

function buildHeaderMap_(headerVals, headerDisp) {
  var map = {};
  for (var c = 0; c < headerVals.length; c++) {
    var rawLabel = headerDisp && headerDisp[c] !== undefined && headerDisp[c] !== ''
      ? headerDisp[c]
      : headerVals[c];
    var label = trimString_(rawLabel);
    if (label && map[label] === undefined) {
      map[label] = c;
    }
  }
  return map;
}

function findLegacyColIndex_(colMap, candidates) {
  for (var i = 0; i < candidates.length; i++) {
    var key = candidates[i];
    if (colMap[key] !== undefined) {
      return colMap[key];
    }
  }
  return -1;
}

function getLegacyTextCell_(rowVals, rowDisp, colMap, candidates) {
  var idx = findLegacyColIndex_(colMap, candidates);
  if (idx === -1) {
    return '';
  }
  var raw = rowVals[idx];
  var disp = rowDisp ? rowDisp[idx] : undefined;
  return safeCellToString_(raw, disp);
}

function getLegacyNormalizedDateCell_(rowVals, rowDisp, colMap, candidates) {
  var idx = findLegacyColIndex_(colMap, candidates);
  if (idx === -1) {
    return '';
  }
  return normalizeYmdDate_(rowVals[idx], rowDisp ? rowDisp[idx] : undefined);
}

function getLegacyReleaseDateCell_(rowVals, rowDisp, colMap, candidates) {
  var idx = findLegacyColIndex_(colMap, candidates);
  if (idx === -1) {
    return '';
  }
  var raw = rowVals[idx];
  var disp = rowDisp ? rowDisp[idx] : undefined;

  if (raw === null || raw === undefined || raw === '') {
    return disp ? cleanNonGmtDisplay_(disp) : '';
  }

  if (isDateObject_(raw)) {
    var cleanDisp = cleanNonGmtDisplay_(disp);
    if (cleanDisp) {
      return cleanDisp;
    }
    return formatDateAsiaTokyo_(raw);
  }

  return trimString_(raw);
}

function getLegacyTimestampCell_(rowVals, rowDisp, colMap, candidates) {
  var idx = findLegacyColIndex_(colMap, candidates);
  if (idx === -1) {
    return '';
  }
  var raw = rowVals[idx];
  var disp = rowDisp ? rowDisp[idx] : undefined;

  if (raw === null || raw === undefined || raw === '') {
    return cleanNonGmtDisplay_(disp);
  }

  if (isDateObject_(raw)) {
    return raw.toISOString();
  }

  return trimString_(raw);
}

function normalizeLegacyWatchFormat_(rawFormat) {
  var trimmed = trimString_(rawFormat);
  if (!trimmed) {
    return { watch_method: '', format_tags: '' };
  }
  if (trimmed.toUpperCase() === 'IMAX') {
    return { watch_method: '映画館', format_tags: 'IMAX' };
  }
  return { watch_method: trimmed, format_tags: '' };
}

function normalizePriority_(rawPriority) {
  var trimmed = trimString_(rawPriority);
  if (!trimmed) {
    return '';
  }
  var lower = trimmed.toLowerCase();
  if (trimmed === '高' || lower === 'high') {
    return 'high';
  }
  if (trimmed === '中' || lower === 'medium') {
    return 'medium';
  }
  if (trimmed === '低' || lower === 'low') {
    return 'low';
  }
  return '';
}

// ============================================================================
// Record Builders & Sheet I/O Helpers
// ============================================================================

function buildMovieRecord_(input, existing, id, nowIso) {
  var base = existing || {};
  var statusVal = pickField_(input, 'status', base.status || 'logged');
  if (statusVal !== 'logged' && statusVal !== 'inbox') {
    statusVal = 'logged';
  }

  var sourceVal = pickField_(input, 'source', base.source || 'manual');
  if (sourceVal !== 'manual' && sourceVal !== 'gmail' && sourceVal !== 'migrated') {
    sourceVal = 'manual';
  }

  var rawWatched = hasOwnField_(input, 'watched_date') ? input.watched_date : (base.watched_date || '');
  var rawRelease = hasOwnField_(input, 'release_date') ? input.release_date : (base.release_date || '');

  return {
    id: id,
    status: statusVal,
    source: sourceVal,
    gmail_message_id: pickStringField_(input, base, 'gmail_message_id'),
    title: pickStringField_(input, base, 'title'),
    original_title: pickStringField_(input, base, 'original_title'),
    tmdb_id: pickStringField_(input, base, 'tmdb_id'),
    poster_url: pickStringField_(input, base, 'poster_url'),
    svg_poster_file_id: pickStringField_(input, base, 'svg_poster_file_id'),
    release_date: isDateObject_(rawRelease) ? formatDateAsiaTokyo_(rawRelease) : trimString_(rawRelease),
    director: pickStringField_(input, base, 'director'),
    cast: pickStringField_(input, base, 'cast'),
    genres: pickStringField_(input, base, 'genres'),
    runtime_min: pickStringField_(input, base, 'runtime_min'),
    watched_date: normalizeYmdDate_(rawWatched),
    rating: pickStringField_(input, base, 'rating'),
    one_liner: pickStringField_(input, base, 'one_liner'),
    memo: pickStringField_(input, base, 'memo'),
    watch_method: pickStringField_(input, base, 'watch_method'),
    venue_or_service: pickStringField_(input, base, 'venue_or_service'),
    format_tags: pickStringField_(input, base, 'format_tags'),
    mood_tags: pickStringField_(input, base, 'mood_tags'),
    year_best_rank: pickStringField_(input, base, 'year_best_rank'),
    created_at: base.created_at || trimString_(input.created_at) || nowIso,
    updated_at: nowIso
  };
}

function buildWatchlistRecord_(input, existing, id, nowIso) {
  var base = existing || {};
  var rawAdded = hasOwnField_(input, 'added_date')
    ? input.added_date
    : (base.added_date || formatDateAsiaTokyo_(new Date()));
  var rawRelease = hasOwnField_(input, 'release_date')
    ? input.release_date
    : (base.release_date || '');
  var rawPriority = hasOwnField_(input, 'priority')
    ? input.priority
    : (base.priority || '');

  return {
    id: id,
    added_date: normalizeYmdDate_(rawAdded),
    title: pickStringField_(input, base, 'title'),
    original_title: pickStringField_(input, base, 'original_title'),
    tmdb_id: pickStringField_(input, base, 'tmdb_id'),
    poster_url: pickStringField_(input, base, 'poster_url'),
    release_date: isDateObject_(rawRelease) ? formatDateAsiaTokyo_(rawRelease) : trimString_(rawRelease),
    director: pickStringField_(input, base, 'director'),
    cast: pickStringField_(input, base, 'cast'),
    genres: pickStringField_(input, base, 'genres'),
    runtime_min: pickStringField_(input, base, 'runtime_min'),
    mood_tags: pickStringField_(input, base, 'mood_tags'),
    priority: normalizePriority_(rawPriority),
    planned_format: pickStringField_(input, base, 'planned_format'),
    note: pickStringField_(input, base, 'note'),
    streaming_jp_json: pickStringField_(input, base, 'streaming_jp_json'),
    streaming_checked_at: pickStringField_(input, base, 'streaming_checked_at'),
    created_at: base.created_at || trimString_(input.created_at) || nowIso,
    updated_at: nowIso
  };
}

function getDbSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) {
    return ss;
  }
  var props = PropertiesService.getScriptProperties();
  var sheetId = trimString_(props.getProperty('DB_SHEET_ID'));
  if (sheetId) {
    return SpreadsheetApp.openById(sheetId);
  }
  throw createError_(
    'NO_ACTIVE_SPREADSHEET',
    'Container-bound spreadsheet not found. Bind this script to cine-log-db or set DB_SHEET_ID.'
  );
}

function writeHeaderRow_(sheet, headers) {
  var range = sheet.getRange(1, 1, 1, headers.length);
  if (typeof range.setNumberFormat === 'function') {
    range.setNumberFormat('@');
  }
  range.setValues([headers]);
  sheet.setFrozenRows(1);
}

function readSheetGridWithDisplay_(sheet) {
  if (!sheet || sheet.getLastRow() === 0 || sheet.getLastColumn() === 0) {
    return { values: [], displayValues: [] };
  }
  var range = sheet.getDataRange();
  var values = range.getValues();
  var displayValues = typeof range.getDisplayValues === 'function'
    ? range.getDisplayValues()
    : [];
  return { values: values, displayValues: displayValues };
}

function readSheetObjects_(sheet, schemaHeaders) {
  if (!sheet || sheet.getLastRow() <= 1) {
    return [];
  }
  var grid = readSheetGridWithDisplay_(sheet);
  if (grid.values.length <= 1) {
    return [];
  }

  var headerRow = grid.values[0];
  var headerDisp = grid.displayValues[0] || [];
  var colIndexByHeader = buildHeaderMap_(headerRow, headerDisp);
  var results = [];

  for (var r = 1; r < grid.values.length; r++) {
    var row = grid.values[r];
    var dispRow = grid.displayValues[r] || [];
    var obj = {};
    var hasAnyValue = false;

    for (var c = 0; c < schemaHeaders.length; c++) {
      var colName = schemaHeaders[c];
      var idx = colIndexByHeader[colName];
      var strVal = '';
      if (idx !== undefined) {
        strVal = serializeColumnValue_(colName, row[idx], dispRow[idx]);
      }
      if (strVal !== '') {
        hasAnyValue = true;
      }
      obj[colName] = strVal;
    }

    if (hasAnyValue) {
      results.push(obj);
    }
  }

  return results;
}

function findRowById_(sheet, schemaHeaders, targetId) {
  if (!sheet || sheet.getLastRow() <= 1 || !targetId) {
    return null;
  }
  var grid = readSheetGridWithDisplay_(sheet);
  if (grid.values.length <= 1) {
    return null;
  }

  var colIndexByHeader = buildHeaderMap_(grid.values[0], grid.displayValues[0] || []);
  var idCol = colIndexByHeader.id !== undefined ? colIndexByHeader.id : 0;

  for (var r = 1; r < grid.values.length; r++) {
    var row = grid.values[r];
    var dispRow = grid.displayValues[r] || [];
    var rowId = serializeColumnValue_('id', row[idCol], dispRow[idCol]);
    if (rowId === targetId) {
      var record = {};
      for (var c = 0; c < schemaHeaders.length; c++) {
        var colName = schemaHeaders[c];
        var idx = colIndexByHeader[colName];
        record[colName] = idx !== undefined
          ? serializeColumnValue_(colName, row[idx], dispRow[idx])
          : '';
      }
      return {
        rowNumber: r + 1,
        record: record
      };
    }
  }

  return null;
}

function writeUpsertRow_(sheet, schemaHeaders, rowNumber, recordObj) {
  var rowValues = objectToRowArray_(schemaHeaders, recordObj);
  var targetRow = rowNumber > 1 ? rowNumber : sheet.getLastRow() + 1;
  var range = sheet.getRange(targetRow, 1, 1, schemaHeaders.length);
  if (typeof range.setNumberFormat === 'function') {
    range.setNumberFormat('@');
  }
  range.setValues([rowValues]);
}

function appendRowsPlainText_(sheet, schemaHeaders, rows) {
  if (!rows || rows.length === 0) {
    return;
  }
  var startRow = sheet.getLastRow() + 1;
  var range = sheet.getRange(startRow, 1, rows.length, schemaHeaders.length);
  if (typeof range.setNumberFormat === 'function') {
    range.setNumberFormat('@');
  }
  range.setValues(rows);
}

function objectToRowArray_(schemaHeaders, obj) {
  var arr = [];
  for (var i = 0; i < schemaHeaders.length; i++) {
    var key = schemaHeaders[i];
    var val = obj[key];
    arr.push(val === null || val === undefined ? '' : String(val));
  }
  return arr;
}

function serializeColumnValue_(colName, rawVal, dispVal) {
  if (rawVal === null || rawVal === undefined || rawVal === '') {
    return '';
  }
  if (isDateObject_(rawVal)) {
    if (
      colName === 'created_at' ||
      colName === 'updated_at' ||
      colName === 'dismissed_at' ||
      colName === 'streaming_checked_at'
    ) {
      return rawVal.toISOString();
    }
    if (colName === 'watched_date' || colName === 'added_date') {
      return normalizeYmdDate_(rawVal, dispVal);
    }
    var cleanDisp = cleanNonGmtDisplay_(dispVal);
    return cleanDisp || formatDateAsiaTokyo_(rawVal);
  }
  return String(rawVal);
}

// ============================================================================
// Date, String, Lock & Response Utilities
// ============================================================================

function normalizeYmdDate_(rawVal, dispVal) {
  if (rawVal === null || rawVal === undefined || rawVal === '') {
    var fallbackDisp = cleanNonGmtDisplay_(dispVal);
    if (!fallbackDisp) {
      return '';
    }
    return parseDateStringToYmd_(fallbackDisp);
  }

  if (isDateObject_(rawVal)) {
    var cleanDisp = cleanNonGmtDisplay_(dispVal);
    if (cleanDisp) {
      var parsedFromDisp = parseDateStringToYmd_(cleanDisp);
      if (parsedFromDisp) {
        return parsedFromDisp;
      }
    }
    return formatDateAsiaTokyo_(rawVal);
  }

  return parseDateStringToYmd_(trimString_(rawVal));
}

function parseDateStringToYmd_(str) {
  if (!str) {
    return '';
  }
  var match = str.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?:[T\s].*)?$/);
  if (match) {
    var year = match[1];
    var month = pad2_(parseInt(match[2], 10));
    var day = pad2_(parseInt(match[3], 10));
    return year + '-' + month + '-' + day;
  }
  return str;
}

function formatDateAsiaTokyo_(dateObj) {
  if (
    typeof Utilities !== 'undefined' &&
    Utilities &&
    typeof Utilities.formatDate === 'function'
  ) {
    return Utilities.formatDate(dateObj, JST_TIMEZONE, 'yyyy-MM-dd');
  }
  // Fallback: JST is UTC+09:00
  var jstMs = dateObj.getTime() + 9 * 60 * 60 * 1000;
  var jstDate = new Date(jstMs);
  return (
    String(jstDate.getUTCFullYear()) +
    '-' +
    pad2_(jstDate.getUTCMonth() + 1) +
    '-' +
    pad2_(jstDate.getUTCDate())
  );
}

function safeCellToString_(rawVal, dispVal) {
  if (rawVal === null || rawVal === undefined || rawVal === '') {
    return cleanNonGmtDisplay_(dispVal);
  }
  if (isDateObject_(rawVal)) {
    var cleanDisp = cleanNonGmtDisplay_(dispVal);
    return cleanDisp || formatDateAsiaTokyo_(rawVal);
  }
  return trimString_(rawVal);
}

function cleanNonGmtDisplay_(dispVal) {
  if (dispVal === null || dispVal === undefined) {
    return '';
  }
  var trimmed = trimString_(dispVal);
  if (!trimmed) {
    return '';
  }
  if (/\b(?:GMT|UTC)(?:[+\-]\d{2}:?\d{2})?\b/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function isDateObject_(val) {
  return Boolean(val) &&
    Object.prototype.toString.call(val) === '[object Date]' &&
    !isNaN(val.getTime());
}

function filterBySince_(records, tsField, sinceMs) {
  var filtered = [];
  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    var ts = rec && rec[tsField] ? Date.parse(rec[tsField]) : NaN;
    if (!isNaN(ts) && ts > sinceMs) {
      filtered.push(rec);
    }
  }
  return filtered;
}

function withScriptLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(LOCK_TIMEOUT_MS);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function hasOwnField_(obj, key) {
  return Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;
}

function pickField_(obj, key, fallback) {
  if (hasOwnField_(obj, key)) {
    return obj[key];
  }
  return fallback;
}

function pickStringField_(input, base, key) {
  if (hasOwnField_(input, key)) {
    return safeCellToString_(input[key]);
  }
  if (base && base[key] !== undefined && base[key] !== null) {
    return String(base[key]);
  }
  return '';
}

function trimString_(val) {
  if (val === null || val === undefined) {
    return '';
  }
  return String(val).replace(/^\s+|\s+$/g, '');
}

function pad2_(num) {
  return num < 10 ? '0' + String(num) : String(num);
}

function getNowIso_() {
  return new Date().toISOString();
}

function constantTimeEquals_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  var diff = a.length ^ b.length;
  var maxLen = Math.max(a.length, b.length);
  for (var i = 0; i < maxLen; i++) {
    var charA = i < a.length ? a.charCodeAt(i) : 0;
    var charB = i < b.length ? b.charCodeAt(i) : 0;
    diff |= charA ^ charB;
  }
  return diff === 0;
}

function createError_(code, message) {
  var err = new Error(message);
  err.code = code;
  return err;
}

function jsonOutput_(payloadObj) {
  return ContentService
    .createTextOutput(JSON.stringify(payloadObj))
    .setMimeType(ContentService.MimeType.JSON);
}
