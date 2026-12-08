import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CODE_GS_PATH = path.resolve(__dirname, '../Code.gs');
const CODE_GS_SOURCE = fs.readFileSync(CODE_GS_PATH, 'utf8');

/**
 * In-memory mock of a Google Sheet Range.
 */
class MockRange {
  constructor(sheet, startRow, startCol, numRows, numCols) {
    this.sheet = sheet;
    this.startRow = startRow; // 1-based
    this.startCol = startCol; // 1-based
    this.numRows = numRows;
    this.numCols = numCols;
    this.numberFormat = null;
  }

  setNumberFormat(fmt) {
    this.numberFormat = fmt;
    return this;
  }

  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const rowIdx = this.startRow - 1 + r;
      const srcRow = this.sheet.rows[rowIdx] || [];
      const row = [];
      for (let c = 0; c < this.numCols; c++) {
        const colIdx = this.startCol - 1 + c;
        row.push(srcRow[colIdx] !== undefined ? srcRow[colIdx] : '');
      }
      out.push(row);
    }
    return out;
  }

  getDisplayValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const rowIdx = this.startRow - 1 + r;
      const srcRow = this.sheet.rows[rowIdx] || [];
      const dispOverrideRow = this.sheet.displayOverrides[rowIdx] || [];
      const row = [];
      for (let c = 0; c < this.numCols; c++) {
        const colIdx = this.startCol - 1 + c;
        if (dispOverrideRow[colIdx] !== undefined) {
          row.push(dispOverrideRow[colIdx]);
        } else {
          const val = srcRow[colIdx];
          // Simulate raw String(val) when no custom display format is set
          row.push(val === undefined || val === null ? '' : String(val));
        }
      }
      out.push(row);
    }
    return out;
  }

  setValues(values) {
    for (let r = 0; r < values.length; r++) {
      const rowIdx = this.startRow - 1 + r;
      while (this.sheet.rows.length <= rowIdx) {
        this.sheet.rows.push([]);
      }
      for (let c = 0; c < values[r].length; c++) {
        const colIdx = this.startCol - 1 + c;
        while (this.sheet.rows[rowIdx].length <= colIdx) {
          this.sheet.rows[rowIdx].push('');
        }
        this.sheet.rows[rowIdx][colIdx] = values[r][c];
      }
    }
    return this;
  }
}

/**
 * In-memory mock of a Google Sheet.
 */
class MockSheet {
  constructor(name, initialRows = [], displayOverrides = []) {
    this.name = name;
    this.rows = initialRows.map((row) => [...row]);
    this.displayOverrides = displayOverrides.map((row) => (row ? [...row] : []));
    this.frozenRows = 0;
  }

  getName() {
    return this.name;
  }

  setFrozenRows(n) {
    this.frozenRows = n;
  }

  getFrozenRows() {
    return this.frozenRows;
  }

  getLastRow() {
    return this.rows.length;
  }

  getLastColumn() {
    let max = 0;
    for (const row of this.rows) {
      if (row.length > max) {
        max = row.length;
      }
    }
    return max;
  }

  getRange(row, col, numRows = 1, numCols = 1) {
    return new MockRange(this, row, col, numRows, numCols);
  }

  getDataRange() {
    const rows = Math.max(this.getLastRow(), 1);
    const cols = Math.max(this.getLastColumn(), 1);
    return new MockRange(this, 1, 1, rows, cols);
  }

  deleteRow(rowNumber) {
    if (rowNumber >= 1 && rowNumber <= this.rows.length) {
      this.rows.splice(rowNumber - 1, 1);
      if (this.displayOverrides.length >= rowNumber) {
        this.displayOverrides.splice(rowNumber - 1, 1);
      }
    }
  }
}

/**
 * In-memory mock of a Google Spreadsheet.
 */
class MockSpreadsheet {
  constructor(id = 'active-db') {
    this.id = id;
    this.sheets = new Map();
  }

  getSheetByName(name) {
    return this.sheets.get(name) || null;
  }

  insertSheet(name) {
    const sheet = new MockSheet(name);
    this.sheets.set(name, sheet);
    return sheet;
  }

  addMockSheet(sheet) {
    this.sheets.set(sheet.getName(), sheet);
    return sheet;
  }
}

/**
 * Creates a sandboxed GAS VM environment with controllable mocks.
 */
function createGasHarness(initialProps = {}) {
  const activeSs = new MockSpreadsheet('cine-log-db-mock');
  const externalSpreadsheets = new Map();
  const scriptProps = new Map(Object.entries(initialProps));
  let uuidCounter = 0;
  let lockAcquireCount = 0;
  let lockReleaseCount = 0;
  let lockHeld = false;

  const lockMock = {
    waitLock() {
      assert.equal(lockHeld, false, 'Lock should not already be held');
      lockHeld = true;
      lockAcquireCount += 1;
    },
    releaseLock() {
      assert.equal(lockHeld, true, 'Lock should be held when releasing');
      lockHeld = false;
      lockReleaseCount += 1;
    }
  };

  const sandbox = {
    SpreadsheetApp: {
      getActiveSpreadsheet() {
        return activeSs;
      },
      openById(id) {
        return externalSpreadsheets.get(id) || null;
      }
    },
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(key) {
            return scriptProps.has(key) ? scriptProps.get(key) : null;
          },
          setProperty(key, val) {
            scriptProps.set(key, String(val));
          }
        };
      }
    },
    LockService: {
      getScriptLock() {
        return lockMock;
      }
    },
    ContentService: {
      MimeType: {
        JSON: 'application/json'
      },
      createTextOutput(text) {
        return {
          _text: text,
          _mimeType: 'text/plain',
          setMimeType(mime) {
            this._mimeType = mime;
            return this;
          },
          getContent() {
            return this._text;
          },
          getMimeType() {
            return this._mimeType;
          }
        };
      }
    },
    Utilities: {
      getUuid() {
        uuidCounter += 1;
        return `00000000-0000-4000-8000-${String(uuidCounter).padStart(12, '0')}`;
      },
      formatDate(date, timeZone, format) {
        if (format === 'yyyy-MM-dd') {
          const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
          }).formatToParts(date);
          const year = parts.find((p) => p.type === 'year').value;
          const month = parts.find((p) => p.type === 'month').value;
          const day = parts.find((p) => p.type === 'day').value;
          return `${year}-${month}-${day}`;
        }
        throw new Error(`Unsupported format in mock: ${format}`);
      }
    },
    UrlFetchApp: {
      fetch(url, params = {}) {
        fetchCalls.push({ url, params });
        if (!urlFetchHandler) {
          throw new Error('Unexpected UrlFetchApp.fetch call without mock handler');
        }
        const mockRes = urlFetchHandler(url, params);
        const status = mockRes.status ?? 200;
        const bodyText =
          typeof mockRes.body === 'string'
            ? mockRes.body
            : JSON.stringify(mockRes.body ?? {});
        return {
          getResponseCode() {
            return status;
          },
          getContentText() {
            return bodyText;
          }
        };
      }
    },
    GmailApp: {
      search(query, start = 0, max = 20) {
        gmailSearchCalls.push({ query, start, max });
        return gmailThreads.slice(start, start + max);
      }
    },
    DriveApp: {
      getFolderById(folderId) {
        driveCalls.getFolderById.push(folderId);
        const folder = driveFolders.get(folderId);
        if (!folder) {
          throw new Error(`Mock Drive folder not found: ${folderId}`);
        }
        return folder;
      },
      getFileById(fileId) {
        driveCalls.getFileById.push(fileId);
        const file = driveFiles.get(fileId);
        if (!file) {
          throw new Error(`Mock Drive file not found: ${fileId}`);
        }
        return file;
      }
    },
    Logger: {
      log(msg) {
        loggerMessages.push(String(msg));
      }
    }
  };

  let urlFetchHandler = null;
  const fetchCalls = [];
  const loggerMessages = [];
  let gmailThreads = [];
  const gmailSearchCalls = [];
  let driveFileCounter = 0;
  const driveFolders = new Map();
  const driveFiles = new Map();
  const driveCalls = {
    getFolderById: [],
    getFileById: []
  };

  function createMockDriveFile({ id, name, content, mimeType = 'image/svg+xml', folderId = '' }) {
    const fileId = id || `mock-drive-file-${++driveFileCounter}`;
    const record = {
      id: fileId,
      name,
      content: String(content),
      mimeType,
      folderId,
      trashed: false,
      getId() {
        return this.id;
      },
      getName() {
        return this.name;
      },
      getMimeType() {
        return this.mimeType;
      },
      getBlob() {
        const self = this;
        return {
          getDataAsString() {
            return self.content;
          }
        };
      },
      setTrashed(flag) {
        this.trashed = Boolean(flag);
        return this;
      },
      isTrashed() {
        return this.trashed;
      }
    };
    driveFiles.set(fileId, record);
    return record;
  }

  function registerMockDriveFolder(folderId, folderName = 'svg-posters') {
    const folder = {
      id: folderId,
      name: folderName,
      getId() {
        return this.id;
      },
      getName() {
        return this.name;
      },
      createFile(name, content, mimeType) {
        return createMockDriveFile({ name, content, mimeType, folderId });
      }
    };
    driveFolders.set(folderId, folder);
    return folder;
  }

  vm.createContext(sandbox);
  vm.runInContext(CODE_GS_SOURCE, sandbox, { filename: 'Code.gs' });

  function postJson(bodyObj) {
    const res = sandbox.doPost({
      postData: {
        contents: JSON.stringify(bodyObj),
        type: 'text/plain'
      }
    });
    assert.equal(res.getMimeType(), 'application/json');
    return JSON.parse(res.getContent());
  }

  return {
    sandbox,
    activeSs,
    externalSpreadsheets,
    scriptProps,
    postJson,
    fetchCalls,
    loggerMessages,
    gmailSearchCalls,
    driveFolders,
    driveFiles,
    driveCalls,
    registerMockDriveFolder,
    createMockDriveFile,
    setUrlFetchHandler(fn) {
      urlFetchHandler = fn;
    },
    setGmailThreads(threadSpecs) {
      gmailThreads = threadSpecs.map((messages) => ({
        getMessages() {
          return messages.map((m) => ({
            getId() {
              return m.id;
            },
            getSubject() {
              return m.subject || '';
            },
            getFrom() {
              return m.from || '';
            },
            getDate() {
              return m.date instanceof Date ? m.date : new Date(m.date || '2026-12-01T10:00:00.000Z');
            },
            getPlainBody() {
              return m.body || '';
            }
          }));
        }
      }));
    },
    getLockStats() {
      return { lockAcquireCount, lockReleaseCount, lockHeld };
    }
  };
}

test('doGet returns minimal health response without leaking data', () => {
  const { sandbox } = createGasHarness({ API_PASSCODE: 'test-pass' });
  const res = sandbox.doGet({});
  assert.equal(res.getMimeType(), 'application/json');
  const data = JSON.parse(res.getContent());
  assert.deepEqual(data, {
    ok: true,
    app: 'cine-log',
    message: 'Use POST with passcode'
  });
});

test('doPost rejects missing, invalid, or unconfigured passcodes', () => {
  const unconfigured = createGasHarness({});
  const resNoProp = unconfigured.postJson({ passcode: 'any', action: 'ping' });
  assert.equal(resNoProp.ok, false);
  assert.equal(resNoProp.error, 'UNAUTHORIZED');

  const harness = createGasHarness({ API_PASSCODE: 'correct-horse-battery' });

  const resWrong = harness.postJson({ passcode: 'wrong', action: 'ping' });
  assert.equal(resWrong.ok, false);
  assert.equal(resWrong.error, 'UNAUTHORIZED');

  const resEmpty = harness.postJson({ action: 'ping' });
  assert.equal(resEmpty.ok, false);
  assert.equal(resEmpty.error, 'UNAUTHORIZED');

  const rawBadJson = harness.sandbox.doPost({
    postData: { contents: '{not-json' }
  });
  assert.equal(JSON.parse(rawBadJson.getContent()).error, 'INVALID_JSON');
});

test('initSheets creates all 4 sheets with exact headers, frozen row 1, and idempotency', () => {
  const { sandbox, activeSs } = createGasHarness({ API_PASSCODE: 'secret-pass' });

  const firstRun = JSON.parse(JSON.stringify(sandbox.initSheets()));
  assert.equal(firstRun.ok, true);
  assert.deepEqual(firstRun.created, [
    'movies',
    'watchlist',
    'ai_dismissed',
    'settings_cache'
  ]);

  const moviesSheet = activeSs.getSheetByName('movies');
  const watchlistSheet = activeSs.getSheetByName('watchlist');
  const dismissedSheet = activeSs.getSheetByName('ai_dismissed');
  const cacheSheet = activeSs.getSheetByName('settings_cache');

  assert.equal(moviesSheet.getFrozenRows(), 1);
  assert.equal(moviesSheet.rows[0].length, 25);
  assert.equal(moviesSheet.rows[0][0], 'id');
  assert.equal(moviesSheet.rows[0][24], 'updated_at');

  assert.equal(watchlistSheet.rows[0].length, 19);
  assert.equal(dismissedSheet.rows[0].length, 5);
  assert.equal(cacheSheet.rows[0].length, 3);

  const secondRun = JSON.parse(JSON.stringify(sandbox.initSheets()));
  assert.deepEqual(secondRun.created, []);
  assert.deepEqual(secondRun.verified, [
    'movies',
    'watchlist',
    'ai_dismissed',
    'settings_cache'
  ]);
});

test('ping reports sheet status and Script Properties config defaults', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    TMDB_API_KEY: 'dummy-tmdb-flag-check'
  });

  const beforeInit = harness.postJson({ passcode: 'secret-pass', action: 'ping' });
  assert.equal(beforeInit.ok, true);
  assert.deepEqual(beforeInit.sheets.movies, { exists: false, count: 0 });
  assert.deepEqual(beforeInit.config, {
    hasTmdbKey: true,
    hasGeminiKey: false,
    fastModel: 'gemini-4-hydrogen',
    deepModel: 'gemini-4-hydrogen',
    hasSvgFolder: false
  });

  harness.sandbox.initSheets();
  const afterInit = harness.postJson({ passcode: 'secret-pass', action: 'ping' });
  assert.deepEqual(afterInit.sheets.movies, { exists: true, count: 0 });
  assert.deepEqual(afterInit.sheets.watchlist, { exists: true, count: 0 });
});

test('CRUD operations use UUID lookup with LockService, string dates, and incremental since sync', async () => {
  const harness = createGasHarness({ API_PASSCODE: 'secret-pass' });

  // Create movie 1
  const c1 = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: 'PERFECT DAYS',
      director: 'ヴィム・ヴェンダース',
      watched_date: '2024/1/8',
      release_date: '2023-12-22',
      rating: '5',
      one_liner: '木漏れ日の反復と静かな肯定。',
      watch_method: '映画館'
    }
  });
  assert.equal(c1.ok, true);
  assert.equal(c1.movie.id, '00000000-0000-4000-8000-000000000001');
  assert.equal(c1.movie.watched_date, '2024-01-08');
  assert.equal(c1.movie.status, 'logged');
  assert.equal(c1.movie.source, 'manual');

  const checkpointIso = new Date(Date.parse(c1.movie.updated_at) + 10).toISOString();
  await new Promise((r) => setTimeout(r, 20));

  // Create movie 2 after checkpoint
  const c2 = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: '落下の解剖学',
      watched_date: '2024-02-25',
      rating: '4.5'
    }
  });
  assert.equal(c2.ok, true);
  assert.equal(c2.movie.id, '00000000-0000-4000-8000-000000000002');

  // Incremental list_all with since
  const incremental = harness.postJson({
    passcode: 'secret-pass',
    action: 'list_all',
    payload: { since: checkpointIso }
  });
  assert.equal(incremental.ok, true);
  assert.equal(incremental.movies.length, 1);
  assert.equal(incremental.movies[0].title, '落下の解剖学');

  // Delete movie 1 (shifts movie 2's row number!) then update movie 2 by UUID
  const delRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'delete_movie',
    payload: { id: c1.movie.id }
  });
  assert.equal(delRes.deleted, true);

  const updRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      id: c2.movie.id,
      memo: '法廷劇の緊張感が持続する。'
    }
  });
  assert.equal(updRes.ok, true);
  assert.equal(updRes.movie.title, '落下の解剖学');
  assert.equal(updRes.movie.memo, '法廷劇の緊張感が持続する。');
  assert.equal(updRes.movie.created_at, c2.movie.created_at);

  const all = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(all.movies.length, 1);
  assert.equal(all.movies[0].id, c2.movie.id);

  const lockStats = harness.getLockStats();
  assert.equal(lockStats.lockHeld, false);
  assert.equal(lockStats.lockAcquireCount, 4);
  assert.equal(lockStats.lockReleaseCount, 4);
});

test('move_watchlist_to_movie atomically creates movie and deletes watchlist entry', () => {
  const harness = createGasHarness({ API_PASSCODE: 'secret-pass' });

  const added = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_watchlist',
    payload: {
      title: 'デューン 砂の惑星 PART2',
      original_title: 'Dune: Part Two',
      director: 'ドゥニ・ヴィルヌーヴ',
      cast: 'ティモシー・シャラメ',
      release_date: '2024/03/15',
      priority: '高',
      planned_format: '映画館',
      mood_tags: '圧倒的没入'
    }
  });
  assert.equal(added.ok, true);
  assert.equal(added.item.priority, 'high');

  const beforeLocks = harness.getLockStats().lockAcquireCount;
  const moved = harness.postJson({
    passcode: 'secret-pass',
    action: 'move_watchlist_to_movie',
    payload: {
      watchlist_id: added.item.id,
      watched_date: '2024-03-16',
      rating: '5',
      one_liner: '砂虫ライドの音響体験だけで劇場に行く価値がある。',
      venue_or_service: 'グランドシネマサンシャイン池袋',
      format_tags: 'IMAX'
    }
  });

  assert.equal(moved.ok, true);
  assert.equal(moved.deleted_watchlist_id, added.item.id);
  assert.equal(moved.movie.title, 'デューン 砂の惑星 PART2');
  assert.equal(moved.movie.original_title, 'Dune: Part Two');
  assert.equal(moved.movie.watch_method, '映画館');
  assert.equal(moved.movie.format_tags, 'IMAX');
  assert.equal(moved.movie.mood_tags, '圧倒的没入');
  // Single atomic lock acquisition for move_watchlist_to_movie
  assert.equal(harness.getLockStats().lockAcquireCount, beforeLocks + 1);

  const listAfter = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(listAfter.watchlist.length, 0);
  assert.equal(listAfter.movies.length, 1);
});

test('migrateFromLegacySheet handles row-3 headers, IMAX, unknown dates, Date objects (Asia/Tokyo & DisplayValues), priorities, and idempotency', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    LEGACY_SHEET_ID: 'legacy-sheet-mock-id'
  });

  const legacySs = new MockSpreadsheet('legacy-sheet-mock-id');

  // Sheet1: Row 1 title/notes, Row 2 blank, Row 3 headers!
  // Includes both string dates AND actual Date objects (crossing UTC/JST midnight boundary).
  const jstWatchedDateObj = new Date('2024-03-04T15:00:00.000Z'); // 2024-03-05 00:00:00 JST
  const jstReleaseDateWithDisplay = new Date('1998-11-13T15:00:00.000Z'); // 1998/11/14 in DisplayValues
  const jstReleaseDateRawOnly = new Date('2001-07-19T15:00:00.000Z'); // 2001-07-20 00:00:00 JST (no custom display override)
  const jstUnknown1900DateObj = new Date('1899-12-31T15:00:00.000Z'); // 1900-01-01 00:00:00 JST
  const updatedDateObj = new Date('2025-05-10T12:30:00.000Z');

  const sheet1Rows = [
    ['映画鑑賞ログ（旧シート）', '※1行目はメモ欄'],
    [],
    ['視聴日付', 'タイトル', '公開日', '監督', '主演', 'ジャンル', '上映時間', '鑑賞形式', '評価', '所感', 'id', 'updated_at'],
    // Row 4: String date + IMAX + slash release_date
    ['2024/2/3', 'オッペンハイマー', '2024/03/29', 'クリストファー・ノーラン', 'キリアン・マーフィー', 'ドラマ, 歴史', 180, 'IMAX', 5, '70mm IMAX の圧倒的密度。\n音の遅れが恐怖を刻む。', 'leg-mov-1', '2024-04-01T10:00:00.000Z'],
    // Row 5: 1900/1/1 string unknown date + 配信 + year-only release_date
    ['1900/1/1', 'アフターサン', '2023', 'シャーロット・ウェルズ', 'ポール・メスカル', 'ドラマ', 101, '配信', 4.5, 'ビデオカメラの記憶。', 'leg-mov-2', '2024-05-01T09:00:00.000Z'],
    // Row 6: Blank watched_date + 公開未定
    ['', '名もなき試写作品', '公開未定', '山田太郎', '佐藤花子', 'ミステリー', '', '映画館', 4, '試写にて鑑賞。', 'leg-mov-3', '2024-06-01T09:00:00.000Z'],
    // Row 7: Date objects in 視聴日付, 公開日 (with DisplayValues '1998/11/14'), and updated_at
    [jstWatchedDateObj, 'スモーク', jstReleaseDateWithDisplay, 'ウェイン・ワン', 'ハーヴェイ・カイテル', 'ドラマ', 112, '映画館', 5, '毎日同じ角で写真を撮る物語。', 'leg-mov-4', updatedDateObj],
    // Row 8: Date objects WITHOUT custom display override (must use Asia/Tokyo, never GMT+...) + 1900-01-01 Date object
    [jstUnknown1900DateObj, '千と千尋の神隠し', jstReleaseDateRawOnly, '宮崎駿', '柊瑠美', 'アニメ', 125, '配信', 5, '子供の頃に観た記憶。', 'leg-mov-5', '2024-07-01T00:00:00.000Z'],
    // Row 9: Completely empty trailing row (should be ignored)
    ['', '', '', '', '', '', '', '', '', '', '', '']
  ];

  const sheet1DisplayOverrides = [];
  // Provide formatted cell display value '1998/11/14' on Row 7 (index 6), col 2 (`公開日`)
  sheet1DisplayOverrides[6] = [undefined, undefined, '1998/11/14'];

  legacySs.addMockSheet(new MockSheet('Sheet1', sheet1Rows, sheet1DisplayOverrides));

  // Watchlist: Row 1 headers directly! Includes Date objects on 追加日 & 公開日 + Japanese priorities.
  const jstAddedDateObj = new Date('2025-01-14T15:00:00.000Z'); // 2025-01-15 00:00:00 JST
  const jstWatchReleaseDateObj = new Date('2025-06-05T15:00:00.000Z'); // 2025-06-06 00:00:00 JST

  const watchlistRows = [
    ['追加日', 'タイトル', '公開日', '監督', '主演', 'ジャンル', '上映時間', '鑑賞予定形式', '優先度', 'メモ', 'id', 'updated_at'],
    ['2025/1/5', 'ブルータリスト', '2025/02/21', 'ブラディ・コーベット', 'エイドリアン・ブロディ', 'ドラマ', 215, '映画館', '高', 'インターミッションあり大作', 'leg-wl-1', '2025-01-05T12:00:00.000Z'],
    [jstAddedDateObj, 'サブスタンス', jstWatchReleaseDateObj, 'コラリー・ファルジャ', 'デミ・ムーア', 'ホラー', 141, '配信', '中', 'カンヌ脚本賞', 'leg-wl-2', '2025-01-15T12:00:00.000Z'],
    ['', '旧作レトロスペクティブ', '公開未定', '小津安二郎', '原節子', 'ドラマ', 136, '', '低', '', 'leg-wl-3', '2025-01-20T12:00:00.000Z']
  ];

  legacySs.addMockSheet(new MockSheet('Watchlist', watchlistRows));
  harness.externalSpreadsheets.set('legacy-sheet-mock-id', legacySs);

  // 1st migration run
  const res1 = JSON.parse(JSON.stringify(harness.sandbox.migrateFromLegacySheet()));
  assert.deepEqual(res1, {
    ok: true,
    migratedMovies: 5,
    skippedMovies: 0,
    migratedWatchlist: 3,
    skippedWatchlist: 0
  });

  const all = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(all.movies.length, 5);
  assert.equal(all.watchlist.length, 3);

  // Check Row 4 (IMAX + string date normalization + memo vs one_liner)
  const m1 = all.movies.find((m) => m.id === 'leg-mov-1');
  assert.equal(m1.status, 'logged');
  assert.equal(m1.source, 'migrated');
  assert.equal(m1.watched_date, '2024-02-03');
  assert.equal(m1.release_date, '2024/03/29');
  assert.equal(m1.watch_method, '映画館');
  assert.equal(m1.format_tags, 'IMAX');
  assert.equal(m1.cast, 'キリアン・マーフィー');
  assert.equal(m1.one_liner, '');
  assert.match(m1.memo, /70mm IMAX/);
  assert.equal(m1.updated_at, '2024-04-01T10:00:00.000Z');

  // Check Row 5 (1900/1/1 -> 1900-01-01 + year-only release_date)
  const m2 = all.movies.find((m) => m.id === 'leg-mov-2');
  assert.equal(m2.watched_date, '1900-01-01');
  assert.equal(m2.release_date, '2023');
  assert.equal(m2.watch_method, '配信');
  assert.equal(m2.format_tags, '');

  // Check Row 6 (empty watched_date + 公開未定)
  const m3 = all.movies.find((m) => m.id === 'leg-mov-3');
  assert.equal(m3.watched_date, '');
  assert.equal(m3.release_date, '公開未定');

  // Check Row 7 (Date objects with DisplayValues override on 公開日 & JST watched_date)
  const m4 = all.movies.find((m) => m.id === 'leg-mov-4');
  assert.equal(m4.watched_date, '2024-03-05');
  assert.equal(m4.release_date, '1998/11/14');
  assert.equal(m4.updated_at, '2025-05-10T12:30:00.000Z');
  assert.ok(!m4.watched_date.includes('GMT'));
  assert.ok(!m4.release_date.includes('GMT'));

  // Check Row 8 (Date objects WITHOUT DisplayValues override -> Asia/Tokyo YYYY-MM-DD, never GMT)
  const m5 = all.movies.find((m) => m.id === 'leg-mov-5');
  assert.equal(m5.watched_date, '1900-01-01');
  assert.equal(m5.release_date, '2001-07-20');
  assert.ok(!m5.release_date.includes('GMT'));

  // Check Watchlist items (priorities & Date objects)
  const w1 = all.watchlist.find((w) => w.id === 'leg-wl-1');
  assert.equal(w1.added_date, '2025-01-05');
  assert.equal(w1.priority, 'high');
  assert.equal(w1.planned_format, '映画館');

  const w2 = all.watchlist.find((w) => w.id === 'leg-wl-2');
  assert.equal(w2.added_date, '2025-01-15');
  assert.equal(w2.release_date, '2025-06-06');
  assert.equal(w2.priority, 'medium');
  assert.ok(!w2.added_date.includes('GMT'));
  assert.ok(!w2.release_date.includes('GMT'));

  const w3 = all.watchlist.find((w) => w.id === 'leg-wl-3');
  assert.equal(w3.added_date, '');
  assert.equal(w3.priority, 'low');

  // 2nd migration run: idempotent (all existing UUIDs skipped)
  const res2 = JSON.parse(JSON.stringify(harness.sandbox.migrateFromLegacySheet()));
  assert.deepEqual(res2, {
    ok: true,
    migratedMovies: 0,
    skippedMovies: 5,
    migratedWatchlist: 0,
    skippedWatchlist: 3
  });

  const allAfterReRun = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(allAfterReRun.movies.length, 5);
  assert.equal(allAfterReRun.watchlist.length, 3);
});

test('search_tmdb uses v3 api_key query param, supports optional year, and caps results at top 8', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    TMDB_API_KEY: 'mock-v3-api-key-123'
  });

  harness.setUrlFetchHandler(() => ({
    status: 200,
    body: {
      results: Array.from({ length: 10 }, (_, idx) => ({
        id: 9000 + idx,
        title: idx === 0 ? 'PERFECT DAYS' : `候補作品 ${idx + 1}`,
        original_title: idx === 0 ? 'Perfect Days' : `Candidate ${idx + 1}`,
        release_date: idx === 0 ? '2023-12-22' : '2024-01-01',
        poster_path: idx === 1 ? null : `/poster_${idx + 1}.jpg`,
        overview: `あらすじ ${idx + 1}`
      }))
    }
  }));

  const res = harness.postJson({
    passcode: 'secret-pass',
    action: 'search_tmdb',
    payload: {
      query: 'PERFECT DAYS',
      year: '2023'
    }
  });

  assert.equal(res.ok, true);
  assert.equal(res.results.length, 8);
  assert.deepEqual(res.results[0], {
    tmdb_id: '9000',
    title: 'PERFECT DAYS',
    original_title: 'Perfect Days',
    release_date: '2023-12-22',
    poster_url: 'https://image.tmdb.org/t/p/w500/poster_1.jpg',
    overview: 'あらすじ 1'
  });
  // Null poster_path maps to empty string
  assert.equal(res.results[1].poster_url, '');

  assert.equal(harness.fetchCalls.length, 1);
  const calledUrl = new URL(harness.fetchCalls[0].url);
  assert.equal(calledUrl.origin + calledUrl.pathname, 'https://api.themoviedb.org/3/search/movie');
  assert.equal(calledUrl.searchParams.get('api_key'), 'mock-v3-api-key-123');
  assert.equal(calledUrl.searchParams.get('query'), 'PERFECT DAYS');
  assert.equal(calledUrl.searchParams.get('language'), 'ja-JP');
  assert.equal(calledUrl.searchParams.get('include_adult'), 'false');
  assert.equal(calledUrl.searchParams.get('year'), '2023');
  assert.equal(harness.fetchCalls[0].params.headers.Authorization, undefined);
});

test('get_tmdb_detail auto-detects v4 eyJ Bearer token and formats director, top-3 cast, genres, and runtime', () => {
  const jwtToken = 'eyJhbGciOiJIUzI1NiJ9.mockpayload.mocksig';
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    TMDB_API_KEY: jwtToken
  });

  harness.setUrlFetchHandler(() => ({
    status: 200,
    body: {
      id: 545611,
      title: 'エブリシング・エブリウェア・オール・アット・ワンス',
      original_title: 'Everything Everywhere All at Once',
      release_date: '2023-03-03',
      poster_path: '/eeaaO.jpg',
      runtime: 139,
      overview: 'マルチバースを駆け巡るアクションドラマ。',
      genres: [
        { id: 28, name: 'アクション' },
        { id: 12, name: 'アドベンチャー' },
        { id: 878, name: 'SF' }
      ],
      credits: {
        crew: [
          { job: 'Producer', name: 'アンソニー・ルッソ' },
          { job: 'Director', name: 'ダニエル・クワン' },
          { job: 'Director', name: 'ダニエル・シャイナート' },
          { job: 'Director', name: 'ダニエル・クワン' } // duplicate should be deduplicated
        ],
        cast: [
          { name: 'ステファニー・スー', order: 2 },
          { name: 'ミシェル・ヨー', order: 0 },
          { name: 'ジェイミー・リー・カーティス', order: 3 },
          { name: 'キー・ホイ・クァン', order: 1 }
        ]
      }
    }
  }));

  const res = harness.postJson({
    passcode: 'secret-pass',
    action: 'get_tmdb_detail',
    payload: { tmdb_id: '545611' }
  });

  assert.equal(res.ok, true);
  assert.deepEqual(res.detail, {
    tmdb_id: '545611',
    title: 'エブリシング・エブリウェア・オール・アット・ワンス',
    original_title: 'Everything Everywhere All at Once',
    release_date: '2023-03-03',
    poster_url: 'https://image.tmdb.org/t/p/w500/eeaaO.jpg',
    director: 'ダニエル・クワン、ダニエル・シャイナート',
    cast: 'ミシェル・ヨー、キー・ホイ・クァン、ステファニー・スー',
    genres: 'アクション,アドベンチャー,SF',
    runtime_min: '139',
    overview: 'マルチバースを駆け巡るアクションドラマ。'
  });

  assert.equal(harness.fetchCalls.length, 1);
  const calledUrl = new URL(harness.fetchCalls[0].url);
  assert.equal(calledUrl.origin + calledUrl.pathname, 'https://api.themoviedb.org/3/movie/545611');
  assert.equal(calledUrl.searchParams.get('api_key'), null);
  assert.equal(calledUrl.searchParams.get('language'), 'ja-JP');
  assert.equal(calledUrl.searchParams.get('append_to_response'), 'credits');
  assert.equal(harness.fetchCalls[0].params.headers.Authorization, `Bearer ${jwtToken}`);
});

test('TMDb endpoints handle missing TMDB_API_KEY, invalid inputs, and upstream HTTP errors safely without leaking secrets', () => {
  const noKeyHarness = createGasHarness({
    API_PASSCODE: 'secret-pass'
  });

  const missingSearch = noKeyHarness.postJson({
    passcode: 'secret-pass',
    action: 'search_tmdb',
    payload: { query: '怪物' }
  });
  assert.equal(missingSearch.ok, false);
  assert.equal(missingSearch.error, 'MISSING_TMDB_API_KEY');

  const missingDetail = noKeyHarness.postJson({
    passcode: 'secret-pass',
    action: 'get_tmdb_detail',
    payload: { tmdb_id: '12345' }
  });
  assert.equal(missingDetail.ok, false);
  assert.equal(missingDetail.error, 'MISSING_TMDB_API_KEY');

  const secretKey = 'super-secret-tmdb-key-xyz';
  const errHarness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    TMDB_API_KEY: secretKey
  });

  // Validation checks
  const emptyQuery = errHarness.postJson({
    passcode: 'secret-pass',
    action: 'search_tmdb',
    payload: { query: '   ' }
  });
  assert.equal(emptyQuery.ok, false);
  assert.equal(emptyQuery.error, 'VALIDATION_ERROR');

  const badId = errHarness.postJson({
    passcode: 'secret-pass',
    action: 'get_tmdb_detail',
    payload: { tmdb_id: '../etc/passwd' }
  });
  assert.equal(badId.ok, false);
  assert.equal(badId.error, 'VALIDATION_ERROR');

  // HTTP 401 error from TMDb
  errHarness.setUrlFetchHandler(() => ({
    status: 401,
    body: {
      status_code: 7,
      status_message: `Invalid API key: ${secretKey}`
    }
  }));

  const http401 = errHarness.postJson({
    passcode: 'secret-pass',
    action: 'search_tmdb',
    payload: { query: '怪物' }
  });
  assert.equal(http401.ok, false);
  assert.equal(http401.error, 'TMDB_API_ERROR');
  assert.match(http401.message, /HTTP 401/);
  assert.ok(!http401.message.includes(secretKey), 'Error message must never leak TMDB_API_KEY');

  // Network exception from UrlFetchApp
  errHarness.setUrlFetchHandler((url) => {
    throw new Error(`DNS lookup failed for ${url}`);
  });
  const netFailure = errHarness.postJson({
    passcode: 'secret-pass',
    action: 'get_tmdb_detail',
    payload: { tmdb_id: '550' }
  });
  assert.equal(netFailure.ok, false);
  assert.equal(netFailure.error, 'TMDB_NETWORK_ERROR');
  assert.ok(!netFailure.message.includes(secretKey), 'Network error must never leak TMDB_API_KEY');
});

function assertGemini4HydrogenRequestRules(
  fetchCall,
  expectedApiKey,
  expectedModel = 'gemini-4-hydrogen',
  expectedThinkingLevel = 'LOW',
  expectedMaxOutputTokens = 2048
) {
  const parsedUrl = new URL(fetchCall.url);
  assert.equal(
    parsedUrl.origin + parsedUrl.pathname,
    `https://generativelanguage.googleapis.com/v1beta/models/${expectedModel}:generateContent`
  );
  // API key MUST NEVER appear in URL query string
  assert.equal(parsedUrl.searchParams.get('key'), null);
  assert.ok(!fetchCall.url.includes(expectedApiKey), 'GEMINI_API_KEY must never appear in URL');
  assert.equal(fetchCall.params.headers['x-goog-api-key'], expectedApiKey);

  const payload = JSON.parse(fetchCall.params.payload);
  assert.deepEqual(payload.generationConfig, {
    thinkingConfig: { thinkingLevel: expectedThinkingLevel },
    maxOutputTokens: expectedMaxOutputTokens
  });
  assert.notEqual(payload.generationConfig.thinkingConfig.thinkingLevel, 'MINIMAL');
  assert.equal(payload.generationConfig.temperature, undefined);
  assert.equal(payload.generationConfig.topP, undefined);
  assert.equal(payload.generationConfig.topK, undefined);
  assert.equal(payload.generationConfig.thinkingConfig.thinkingBudget, undefined);
  return payload;
}

test('sync_gmail_tickets creates inbox movies, skips non-tickets, deduplicates strictly before Gemini, and works via trigger', () => {
  const geminiKey = 'mock-gemini-key-secret-42';
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GEMINI_API_KEY: geminiKey
  });

  harness.setGmailThreads([
    [
      {
        id: 'gmail-msg-001',
        subject: '【TOHOシネマズ】チケット購入完了のお知らせ',
        from: 'ticket@tohotheater.example',
        date: new Date('2026-12-03T12:00:00.000Z'),
        body: '作品名：教皇選挙（字幕）\n劇場：TOHOシネマズ日比谷\n上映日時：2026年12月5日 19:00\nスクリーン1 IMAX'
      }
    ],
    [
      {
        id: 'gmail-msg-002',
        subject: '【TOHOシネマズ】今月のおすすめ映画メルマガ',
        from: 'news@tohotheater.example',
        date: new Date('2026-12-04T09:00:00.000Z'),
        body: '今月の注目新作ラインナップをお届けします。ポイントキャンペーン実施中！'
      }
    ]
  ]);

  harness.setUrlFetchHandler((url, params) => {
    const req = JSON.parse(params.payload);
    const promptText = req.contents[0].parts[0].text;
    if (promptText.includes('教皇選挙')) {
      return {
        status: 200,
        body: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '```json\n{"is_movie_ticket": true, "title": "教皇選挙", "watched_date": "2026-12-05", "venue_or_service": "TOHOシネマズ日比谷", "format_tags": "IMAX,字幕"}\n```'
                  }
                ]
              }
            }
          ]
        }
      };
    }
    return {
      status: 200,
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: '{"is_movie_ticket": false, "title": "", "watched_date": "", "venue_or_service": "", "format_tags": ""}'
                }
              ]
            }
          }
        ]
      }
    };
  });

  // 1st run via doPost
  const run1 = harness.postJson({
    passcode: 'secret-pass',
    action: 'sync_gmail_tickets',
    payload: {}
  });

  assert.equal(run1.ok, true);
  assert.equal(run1.scanned, 2);
  assert.equal(run1.added, 1);
  assert.equal(run1.skipped, 0);
  assert.equal(run1.items.length, 1);
  assert.equal(run1.items[0].status, 'inbox');
  assert.equal(run1.items[0].source, 'gmail');
  assert.equal(run1.items[0].watch_method, '映画館');
  assert.equal(run1.items[0].gmail_message_id, 'gmail-msg-001');
  assert.equal(run1.items[0].title, '教皇選挙');
  assert.equal(run1.items[0].watched_date, '2026-12-05');
  assert.equal(run1.items[0].venue_or_service, 'TOHOシネマズ日比谷');
  assert.equal(run1.items[0].format_tags, 'IMAX,字幕');
  assert.equal(run1.items[0].rating, '');
  assert.equal(run1.items[0].one_liner, '');
  assert.equal(run1.items[0].memo, '');

  // Verify Gemini 4 Hydrogen API rules on both calls
  assert.equal(harness.fetchCalls.length, 2);
  for (const call of harness.fetchCalls) {
    assertGemini4HydrogenRequestRules(call, geminiKey);
  }
  assert.equal(harness.gmailSearchCalls.length, 1);
  assert.equal(harness.gmailSearchCalls[0].max, 20);

  // Verify settings_cache recorded processed IDs and last sync
  const allAfter1 = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(allAfter1.movies.length, 1);
  const processedEntry = allAfter1.settings_cache.find((c) => c.key === 'gmail_processed_ids');
  assert.ok(processedEntry);
  assert.deepEqual(JSON.parse(processedEntry.value_json), ['gmail-msg-001', 'gmail-msg-002']);
  const lastSyncEntry = allAfter1.settings_cache.find((c) => c.key === 'gmail_last_sync');
  assert.ok(lastSyncEntry);
  assert.equal(JSON.parse(lastSyncEntry.value_json).added, 1);

  // 2nd run via syncGmailTicketsTrigger(): strict dedup -> ZERO additional Gemini calls & ZERO duplicate rows
  const run2 = JSON.parse(JSON.stringify(harness.sandbox.syncGmailTicketsTrigger()));
  assert.equal(run2.ok, true);
  assert.equal(run2.scanned, 0);
  assert.equal(run2.added, 0);
  assert.equal(run2.skipped, 2);
  assert.equal(harness.fetchCalls.length, 2, 'Already-processed Gmail messages must never invoke Gemini again');

  const allAfter2 = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(allAfter2.movies.length, 1);
});

test('sync_gmail_tickets uses safe regex fallback when GEMINI_API_KEY is unset and respects custom GMAIL_TICKET_QUERY', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GMAIL_TICKET_QUERY: 'from:custom-cinema.example newer_than:7d'
  });

  harness.setGmailThreads([
    [
      {
        id: 'regex-msg-1',
        subject: 'チケット予約完了のお知らせ',
        from: 'ticket@custom-cinema.example',
        date: new Date('2026-12-02T05:00:00.000Z'),
        body: '作品名：名もなき者/A COMPLETE UNKNOWN（字幕版）\n劇場名：109シネマズプレミアム新宿\n上映日：2026年12月6日\nフォーマット：Dolby Atmos'
      },
      {
        id: 'regex-msg-2',
        subject: 'チケットキャンセル完了',
        from: 'ticket@custom-cinema.example',
        date: new Date('2026-12-02T06:00:00.000Z'),
        body: '作品名：キャンセル対象作品\nキャンセル完了いたしました。'
      }
    ]
  ]);

  const res = harness.postJson({
    passcode: 'secret-pass',
    action: 'sync_gmail_tickets'
  });

  assert.equal(res.ok, true);
  assert.equal(res.scanned, 2);
  assert.equal(res.added, 1);
  assert.equal(res.items[0].title, '名もなき者/A COMPLETE UNKNOWN');
  assert.equal(res.items[0].watched_date, '2026-12-06');
  assert.equal(res.items[0].venue_or_service, '109シネマズプレミアム新宿');
  assert.match(res.items[0].format_tags, /Dolby Atmos/);
  assert.match(res.items[0].format_tags, /字幕/);
  assert.equal(harness.gmailSearchCalls[0].query, 'from:custom-cinema.example newer_than:7d');
  assert.equal(harness.fetchCalls.length, 0);
});

test('check_streaming combines TMDb Watch Providers (JP) and Gemini 4 Hydrogen Search Grounding, sanitizes URLs, and persists to watchlist', () => {
  const geminiKey = 'mock-gemini-stream-key';
  const tmdbKey = 'mock-tmdb-v3-key';
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    TMDB_API_KEY: tmdbKey,
    GEMINI_API_KEY: geminiKey
  });

  const created = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_watchlist',
    payload: {
      title: 'パスト ライブス／再会',
      original_title: 'Past Lives',
      tmdb_id: '666277',
      release_date: '2024-04-05',
      runtime_min: '106'
    }
  });

  harness.setUrlFetchHandler((url) => {
    if (url.includes('api.themoviedb.org/3/movie/666277/watch/providers')) {
      return {
        status: 200,
        body: {
          id: 666277,
          results: {
            JP: {
              link: 'https://www.themoviedb.org/movie/666277/watch?locale=JP',
              flatrate: [
                { provider_name: 'Amazon Prime Video' },
                { provider_name: 'U-NEXT' }
              ],
              rent: [
                { provider_name: 'Apple TV' }
              ],
              buy: [
                { provider_name: 'Amazon Video' }
              ]
            }
          }
        }
      };
    }

    if (url.includes('generativelanguage.googleapis.com')) {
      return {
        status: 200,
        body: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '```json\n{"flatrate": ["Prime Video", "Netflix"], "rent": ["Apple TV", "Prime Video"], "buy": ["Apple TV"], "note": "Prime Video・U-NEXT・Netflixで見放題配信中。"}\n```'
                  }
                ]
              },
              groundingMetadata: {
                groundingChunks: [
                  {
                    web: {
                      title: 'Filmarks 配信情報',
                      uri: 'https://filmarks.com/movies/109000'
                    }
                  },
                  {
                    web: {
                      title: 'Unsafe Script Link',
                      uri: 'javascript:alert(1)'
                    }
                  },
                  {
                    web: {
                      title: 'JustWatch JP',
                      uri: 'https://www.justwatch.com/jp/movie/past-lives'
                    }
                  }
                ]
              }
            }
          ]
        }
      };
    }

    throw new Error(`Unexpected URL: ${url}`);
  });

  const res = harness.postJson({
    passcode: 'secret-pass',
    action: 'check_streaming',
    payload: { watchlist_id: created.item.id }
  });

  assert.equal(res.ok, true);
  assert.deepEqual(res.streaming.flatrate, ['Prime Video', 'U-NEXT', 'Netflix']);
  assert.deepEqual(res.streaming.rent, ['Apple TV', 'Prime Video']);
  assert.deepEqual(res.streaming.buy, ['Prime Video', 'Apple TV']);
  assert.equal(res.streaming.note, 'Prime Video・U-NEXT・Netflixで見放題配信中。');
  assert.equal(res.streaming.sources.length, 3);
  assert.ok(res.streaming.sources.every((s) => /^https?:\/\//.test(s.url)));
  assert.ok(!res.streaming.sources.some((s) => s.url.startsWith('javascript:')));

  // Verify Gemini request rules + google_search tool
  assert.equal(harness.fetchCalls.length, 2);
  const geminiCall = harness.fetchCalls[1];
  const geminiReq = assertGemini4HydrogenRequestRules(geminiCall, geminiKey);
  assert.deepEqual(geminiReq.tools, [{ google_search: {} }]);

  // Verify persistence in watchlist sheet
  assert.equal(res.item.id, created.item.id);
  assert.ok(res.item.streaming_checked_at);
  const storedJson = JSON.parse(res.item.streaming_jp_json);
  assert.deepEqual(storedJson.flatrate, ['Prime Video', 'U-NEXT', 'Netflix']);

  const listed = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(listed.watchlist.length, 1);
  assert.equal(listed.watchlist[0].streaming_checked_at, res.streaming.checked_at);
  assert.equal(listed.watchlist[0].streaming_jp_json, res.item.streaming_jp_json);
});

test('ai_tonight_pick filters candidates, calls Gemini 4 Hydrogen, validates empty candidates, and redacts API key errors', () => {
  const geminiKey = 'mock-gemini-tonight-secret-999';
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GEMINI_API_KEY: geminiKey
  });

  const w1 = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_watchlist',
    payload: {
      title: '枯れ葉',
      runtime_min: '81',
      mood_tags: 'オフビート,北欧',
      priority: 'medium',
      streaming_jp_json: JSON.stringify({
        checked_at: '2026-12-01T00:00:00.000Z',
        flatrate: ['U-NEXT'],
        rent: [],
        buy: [],
        note: 'U-NEXTで見放題',
        sources: []
      })
    }
  });
  harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_watchlist',
    payload: {
      title: 'ブルータリスト',
      runtime_min: '215',
      mood_tags: '建築,重厚',
      priority: 'high'
    }
  });

  // Empty match returns VALIDATION_ERROR without calling Gemini
  const emptyRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_tonight_pick',
    payload: { max_runtime_min: 60 }
  });
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.error, 'VALIDATION_ERROR');
  assert.equal(harness.fetchCalls.length, 0);

  harness.setUrlFetchHandler(() => ({
    status: 200,
    body: {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  watchlist_id: w1.item.id,
                  title: '枯れ葉',
                  reason: '81分とコンパクトで、U-NEXTで今すぐ再生できるため平日の夜に最適です。',
                  highlight_tags: ['81分', 'U-NEXT見放題', 'オフビート']
                })
              }
            ]
          }
        }
      ]
    }
  }));

  const pickRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_tonight_pick',
    payload: {
      streaming_only: true,
      max_runtime_min: 90,
      mood: '静かに軽めの1本'
    }
  });

  assert.equal(pickRes.ok, true);
  assert.deepEqual(pickRes.pick, {
    watchlist_id: w1.item.id,
    title: '枯れ葉',
    reason: '81分とコンパクトで、U-NEXTで今すぐ再生できるため平日の夜に最適です。',
    highlight_tags: ['81分', 'U-NEXT見放題', 'オフビート']
  });

  assert.equal(harness.fetchCalls.length, 1);
  const reqBody = assertGemini4HydrogenRequestRules(harness.fetchCalls[0], geminiKey);
  assert.equal(reqBody.tools, undefined);
  // Filtered out ブルータリスト (215 min / not streaming)
  assert.ok(reqBody.contents[0].parts[0].text.includes('枯れ葉'));
  assert.ok(!reqBody.contents[0].parts[0].text.includes('ブルータリスト'));

  // Upstream HTTP 403 must never leak GEMINI_API_KEY
  harness.setUrlFetchHandler(() => ({
    status: 403,
    body: {
      error: {
        message: `API key rejected: ${geminiKey}`
      }
    }
  }));
  const errRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_tonight_pick',
    payload: { watchlist_ids: [w1.item.id] }
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.error, 'GEMINI_API_ERROR');
  assert.ok(!errRes.message.includes(geminiKey), 'Error message must never leak GEMINI_API_KEY');
});

test('ai_recommend uses GEMINI_DEEP_MODEL + MEDIUM thinking, deduplicates against movies/watchlist/ai_dismissed, caps focus_prompt, and caches in settings_cache', () => {
  const geminiKey = 'mock-gemini-deep-secret-step3';
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GEMINI_API_KEY: geminiKey,
    GEMINI_DEEP_MODEL: 'gemini-4-neon'
  });

  // Seed watched movies, watchlist, and dismissed titles
  harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: 'デューン 砂の惑星 PART2',
      original_title: 'Dune: Part Two',
      director: 'ドゥニ・ヴィルヌーヴ',
      genres: 'SF,アドベンチャー',
      watched_date: '2026-11-16',
      rating: '5',
      one_liner: '圧倒的音響体験'
    }
  });
  harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_watchlist',
    payload: {
      title: 'ブルータリスト',
      original_title: 'The Brutalist',
      director: 'ブラディ・コーベット',
      priority: 'high'
    }
  });
  harness.postJson({
    passcode: 'secret-pass',
    action: 'dismiss_recommendation',
    payload: {
      title: 'テネット',
      reason: 'already_watched'
    }
  });

  harness.setUrlFetchHandler(() => ({
    status: 200,
    body: {
      candidates: [
        {
          content: {
            parts: [
              {
                text: '```json\n' + JSON.stringify({
                  recommendations: [
                    // Duplicate of watched movie by original_title (case/punctuation variant)
                    {
                      title: 'デューン PART2',
                      original_title: 'dune part two',
                      release_year: '2024',
                      director: 'ドゥニ・ヴィルヌーヴ',
                      reason: '重複テスト1',
                      match_tags: ['SF'],
                      similar_to: 'デューン 砂の惑星 PART2'
                    },
                    // Duplicate of watchlist
                    {
                      title: 'ブルータリスト',
                      original_title: 'The Brutalist',
                      release_year: '2025',
                      director: 'ブラディ・コーベット',
                      reason: '重複テスト2',
                      match_tags: ['建築'],
                      similar_to: ''
                    },
                    // Duplicate of ai_dismissed
                    {
                      title: 'テネット',
                      original_title: 'Tenet',
                      release_year: '2020',
                      director: 'クリストファー・ノーラン',
                      reason: '重複テスト3',
                      match_tags: ['SF'],
                      similar_to: ''
                    },
                    // Valid unique recommendations
                    {
                      title: 'メッセージ',
                      original_title: 'Arrival',
                      release_year: 2016,
                      director: 'ドゥニ・ヴィルヌーヴ',
                      reason: '言語と時間の構造を通じて喪失を描く静謐なSFの傑作です。',
                      match_tags: ['静かなSF', '音響設計', '余韻'],
                      similar_to: 'デューン 砂の惑星 PART2'
                    },
                    // Duplicate inside same batch should be skipped
                    {
                      title: 'メッセージ',
                      original_title: 'Arrival',
                      release_year: '2016',
                      director: 'ドゥニ・ヴィルヌーヴ',
                      reason: 'バッチ内重複',
                      match_tags: ['SF'],
                      similar_to: ''
                    },
                    {
                      title: 'アフター・ヤン',
                      original_title: 'After Yang',
                      release_year: '2022',
                      director: 'コゴナダ',
                      reason: '記憶と家族の輪郭をミニマルな建築美で紡ぐ静かな近未来ドラマ。',
                      match_tags: ['静かなSF', 'ミニマル', '96分'],
                      similar_to: 'デューン 砂の惑星 PART2'
                    }
                  ]
                }) + '\n```'
              }
            ]
          }
        }
      ]
    }
  }));

  const longPrompt = '静かなSFで余韻が残る作品。'.repeat(25); // > 200 chars
  const res = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_recommend',
    payload: { focus_prompt: longPrompt }
  });

  assert.equal(res.ok, true);
  assert.equal(res.focus_prompt.length, 200);
  assert.ok(res.generated_at);
  assert.equal(res.recommendations.length, 2);
  assert.equal(res.recommendations[0].title, 'メッセージ');
  assert.equal(res.recommendations[0].release_year, '2016');
  assert.equal(res.recommendations[1].title, 'アフター・ヤン');

  assert.equal(harness.fetchCalls.length, 1);
  assertGemini4HydrogenRequestRules(
    harness.fetchCalls[0],
    geminiKey,
    'gemini-4-neon',
    'MEDIUM',
    4096
  );

  // Verify settings_cache persistence (`ai_last_recommendations`)
  const all = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  const cacheEntry = all.settings_cache.find((c) => c.key === 'ai_last_recommendations');
  assert.ok(cacheEntry);
  const parsedCache = JSON.parse(cacheEntry.value_json);
  assert.equal(parsedCache.recommendations.length, 2);
  assert.equal(parsedCache.recommendations[0].title, 'メッセージ');
  assert.equal(parsedCache.focus_prompt.length, 200);
});

test('dismiss_recommendation deduplicates normalized titles, prunes cached recommendations, and delete_dismissed restores them', () => {
  const geminiKey = 'mock-gemini-default-model-key';
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GEMINI_API_KEY: geminiKey
  });

  // Seed cached recommendations via ai_recommend (uses default gemini-4-hydrogen when GEMINI_DEEP_MODEL unset)
  harness.setUrlFetchHandler(() => ({
    status: 200,
    body: {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  recommendations: [
                    {
                      title: 'ファースト・マン',
                      original_title: 'First Man',
                      release_year: '2018',
                      director: 'デイミアン・チャゼル',
                      reason: '静かな緊迫感と音響のリアリズム。',
                      match_tags: ['宇宙', '音響'],
                      similar_to: ''
                    },
                    {
                      title: 'コロンバス',
                      original_title: 'Columbus',
                      release_year: '2017',
                      director: 'コゴナダ',
                      reason: 'モダニズム建築と静かな対話。',
                      match_tags: ['建築', '静謐'],
                      similar_to: ''
                    }
                  ]
                })
              }
            ]
          }
        }
      ]
    }
  }));

  const recRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_recommend',
    payload: {}
  });
  assert.equal(recRes.ok, true);
  assert.equal(recRes.recommendations.length, 2);
  assertGemini4HydrogenRequestRules(
    harness.fetchCalls[0],
    geminiKey,
    'gemini-4-hydrogen',
    'MEDIUM',
    4096
  );

  // Dismiss ファースト・マン
  const d1 = harness.postJson({
    passcode: 'secret-pass',
    action: 'dismiss_recommendation',
    payload: { title: 'ファースト・マン', reason: 'not_interested' }
  });
  assert.equal(d1.ok, true);
  assert.equal(d1.already_dismissed, false);
  assert.ok(d1.item.id);
  assert.ok(d1.item.dismissed_at);

  // Duplicate dismiss with whitespace/punctuation variant is skipped
  const d2 = harness.postJson({
    passcode: 'secret-pass',
    action: 'dismiss_recommendation',
    payload: { title: ' ファーストマン ', reason: 'not_interested' }
  });
  assert.equal(d2.ok, true);
  assert.equal(d2.already_dismissed, true);
  assert.equal(d2.item.id, d1.item.id);

  const afterDismiss = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(afterDismiss.ai_dismissed.length, 1);
  const recCache = afterDismiss.settings_cache.find((c) => c.key === 'ai_last_recommendations');
  const parsedRecs = JSON.parse(recCache.value_json).recommendations;
  assert.equal(parsedRecs.length, 1);
  assert.equal(parsedRecs[0].title, 'コロンバス');

  // Restore via delete_dismissed
  const delRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'delete_dismissed',
    payload: { id: d1.item.id }
  });
  assert.equal(delRes.ok, true);
  assert.equal(delRes.deleted, true);

  const afterRestore = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(afterRestore.ai_dismissed.length, 0);
});

test('ai_viewing_profile excludes unknown dates for yearly scope, uses GEMINI_DEEP_MODEL + MEDIUM, caches in settings_cache, and redacts errors', () => {
  const geminiKey = 'mock-gemini-profile-secret-777';
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GEMINI_API_KEY: geminiKey,
    GEMINI_DEEP_MODEL: 'gemini-4-neon'
  });

  // 2026 logged movie
  harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: 'デューン 砂の惑星 PART2',
      director: 'ドゥニ・ヴィルヌーヴ',
      genres: 'SF,アドベンチャー',
      watched_date: '2026-11-16',
      rating: '5',
      watch_method: '映画館',
      format_tags: 'IMAX'
    }
  });
  // Inbox movie in 2026 (must be excluded)
  harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      status: 'inbox',
      title: '未確定チケット',
      watched_date: '2026-12-01'
    }
  });
  // Unknown date 1900-01-01 (must be excluded when year='2026', included when year='all')
  harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: '東京物語',
      director: '小津安二郎',
      genres: 'ドラマ',
      watched_date: '1900-01-01',
      rating: '4'
    }
  });
  // Blank watched_date (excluded when year='2026')
  harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: '記憶の一本',
      watched_date: '',
      rating: '4'
    }
  });

  // Year with 0 qualifying movies returns VALIDATION_ERROR without calling Gemini
  const emptyYear = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_viewing_profile',
    payload: { year: '2022' }
  });
  assert.equal(emptyYear.ok, false);
  assert.equal(emptyYear.error, 'VALIDATION_ERROR');
  assert.equal(harness.fetchCalls.length, 0);

  harness.setUrlFetchHandler(() => ({
    status: 200,
    body: {
      candidates: [
        {
          content: {
            parts: [
              {
                text: '```json\n' + JSON.stringify({
                  headline: '劇場空間の音響と静謐な余韻を味わう鑑賞眼',
                  summary: '2026年は IMAX をはじめ劇場体験の強度を重視した鑑賞が際立っています。',
                  favorite_themes: ['圧倒的音響体験', 'SF叙事詩', '人間ドラマ'],
                  style_tendency: '映画館の大画面・特別フォーマットを軸に集中して作品と向き合うスタイル。',
                  blind_spot_suggestion: '東欧や南米のミニマルな現代ドラマに触れると新たな発見がありそうです。'
                }) + '\n```'
              }
            ]
          }
        }
      ]
    }
  }));

  const profileRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_viewing_profile',
    payload: { year: '2026' }
  });

  assert.equal(profileRes.ok, true);
  assert.equal(profileRes.profile.scope_year, '2026');
  assert.equal(profileRes.profile.movie_count, 1);
  assert.equal(profileRes.profile.headline, '劇場空間の音響と静謐な余韻を味わう鑑賞眼');
  assert.deepEqual(profileRes.profile.favorite_themes, ['圧倒的音響体験', 'SF叙事詩', '人間ドラマ']);
  assert.ok(profileRes.profile.analyzed_at);

  assert.equal(harness.fetchCalls.length, 1);
  const reqBody = assertGemini4HydrogenRequestRules(
    harness.fetchCalls[0],
    geminiKey,
    'gemini-4-neon',
    'MEDIUM',
    4096
  );
  const promptText = reqBody.contents[0].parts[0].text;
  assert.ok(promptText.includes('デューン 砂の惑星 PART2'));
  assert.ok(!promptText.includes('東京物語'), '1900-01-01 must be excluded from 2026 profile');
  assert.ok(!promptText.includes('記憶の一本'), 'Empty watched_date must be excluded from 2026 profile');
  assert.ok(!promptText.includes('未確定チケット'), 'Inbox movie must be excluded from profile');

  // Verify settings_cache persistence
  const all = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  const cacheEntry = all.settings_cache.find((c) => c.key === 'ai_viewing_profile');
  assert.ok(cacheEntry);
  assert.equal(JSON.parse(cacheEntry.value_json).scope_year, '2026');

  // Upstream error redacts GEMINI_API_KEY
  harness.setUrlFetchHandler(() => ({
    status: 500,
    body: { error: { message: `Upstream error for key ${geminiKey}` } }
  }));
  const errRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_viewing_profile',
    payload: { year: 'all' }
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.error, 'GEMINI_API_ERROR');
  assert.ok(!errRes.message.includes(geminiKey));
});

test('batch_update_ranks atomically updates multiple movies under a single LockService lock and validates rank bounds', () => {
  const harness = createGasHarness({ API_PASSCODE: 'secret-pass' });

  const m1 = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: { title: '作品A', watched_date: '2026-03-01', rating: '5', year_best_rank: '1' }
  }).movie;
  const m2 = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: { title: '作品B', watched_date: '2026-05-01', rating: '5', year_best_rank: '2' }
  }).movie;
  const m3 = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: { title: '作品C', watched_date: '2026-08-01', rating: '4', year_best_rank: '' }
  }).movie;

  // Reject invalid rank > 10
  const invalidRank = harness.postJson({
    passcode: 'secret-pass',
    action: 'batch_update_ranks',
    payload: { updates: [{ id: m1.id, year_best_rank: '11' }] }
  });
  assert.equal(invalidRank.ok, false);
  assert.equal(invalidRank.error, 'VALIDATION_ERROR');

  // Reject empty updates
  const emptyUpdates = harness.postJson({
    passcode: 'secret-pass',
    action: 'batch_update_ranks',
    payload: { updates: [] }
  });
  assert.equal(emptyUpdates.ok, false);
  assert.equal(emptyUpdates.error, 'VALIDATION_ERROR');

  const beforeLocks = harness.getLockStats().lockAcquireCount;
  const batchRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'batch_update_ranks',
    payload: {
      updates: [
        { id: m1.id, year_best_rank: '' },
        { id: m2.id, year_best_rank: '1' },
        { id: m3.id, year_best_rank: '2' }
      ]
    }
  });

  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.updated_count, 3);
  assert.deepEqual(batchRes.not_found_ids, []);
  // Single atomic lock acquisition for all 3 updates
  assert.equal(harness.getLockStats().lockAcquireCount, beforeLocks + 1);
  assert.equal(harness.getLockStats().lockHeld, false);

  const listed = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  const byId = new Map(listed.movies.map((m) => [m.id, m]));
  assert.equal(byId.get(m1.id).year_best_rank, '');
  assert.equal(byId.get(m1.id).title, '作品A');
  assert.equal(byId.get(m2.id).year_best_rank, '1');
  assert.equal(byId.get(m3.id).year_best_rank, '2');
  assert.equal(byId.get(m3.id).updated_at, batchRes.server_time);
});

// ============================================================================
// Step 4 Tests: Strict SVG Sanitizer, ★4+ Guard, Generate / Get / Delete SVG Poster
// ============================================================================

test('sanitizeSvgMarkup_ rejects unsafe constructs, external URLs, and oversized payloads while accepting clean geometric SVG', () => {
  const { sandbox } = createGasHarness({ API_PASSCODE: 'secret-pass' });

  const cleanSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1200">',
    '  <rect width="400" height="600" fill="#F8F9FA" />',
    '  <circle cx="200" cy="240" r="96" fill="#111827" />',
    '  <line x1="60" y1="420" x2="340" y2="420" stroke="#B45309" stroke-width="4" />',
    '</svg>'
  ].join('\n');

  const sanitized = sandbox.sanitizeSvgMarkup_(cleanSvg);
  assert.ok(sanitized.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">'));
  assert.ok(sanitized.endsWith('</svg>'));
  assert.ok(sanitized.includes('<circle cx="200" cy="240" r="96" fill="#111827" />'));

  // Accepts markdown-fenced SVG without explicit xmlns/viewBox and enforces both
  const fencedClean = '```svg\n<svg><rect width="400" height="600" fill="#111827"/></svg>\n```';
  const normalizedFenced = sandbox.sanitizeSvgMarkup_(fencedClean);
  assert.equal(
    normalizedFenced,
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><rect width="400" height="600" fill="#111827"/></svg>'
  );

  const unsafeCases = [
    ['script tag', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><script>alert(1)</script><rect width="400" height="600"/></svg>'],
    ['inline onclick', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><rect width="400" height="600" onclick="alert(1)"/></svg>'],
    ['slash onload', '<svg/onload="alert(1)" xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'],
    ['foreignObject', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><foreignObject width="100" height="100"><div>hi</div></foreignObject></svg>'],
    ['iframe', '<svg xmlns="http://www.w3.org/2000/svg"><iframe src="https://evil.example"></iframe></svg>'],
    ['object', '<svg xmlns="http://www.w3.org/2000/svg"><object data="x"></object></svg>'],
    ['embed', '<svg xmlns="http://www.w3.org/2000/svg"><embed src="x"/></svg>'],
    ['image with external https', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><image href="https://evil.example/a.png" width="400" height="600"/></svg>'],
    ['use tag', '<svg xmlns="http://www.w3.org/2000/svg"><use href="#x"/></svg>'],
    ['javascript URI', '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="javascript:alert(1)" width="10" height="10"/></svg>'],
    ['data URI', '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(data:image/svg+xml;base64,abc)" width="10" height="10"/></svg>'],
    ['external https in attribute', '<svg xmlns="http://www.w3.org/2000/svg"><rect style="background:url(https://evil.example/track.png)" width="10" height="10"/></svg>'],
    ['empty svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">   </svg>'],
    ['non-svg text', 'hello world'],
    ['oversized > 25000 bytes', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><path d="${'M0 0 '.repeat(6000)}"/></svg>`]
  ];

  for (const [label, badSvg] of unsafeCases) {
    assert.throws(
      () => sandbox.sanitizeSvgMarkup_(badSvg),
      (err) => err && err.code === 'VALIDATION_ERROR',
      `Expected VALIDATION_ERROR for case: ${label}`
    );
  }
});

test('generate_svg_poster enforces ★4+ rating guard and logged status without calling Gemini', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GEMINI_API_KEY: 'mock-gemini-key',
    SVG_FOLDER_ID: 'svg-folder-001'
  });
  harness.registerMockDriveFolder('svg-folder-001', 'svg-posters');

  const rated3 = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: { title: '星3作品', rating: '3', status: 'logged' }
  }).movie;

  const unrated = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: { title: '未評価作品', rating: '', status: 'logged' }
  }).movie;

  const inboxHigh = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: { title: '未確定チケット', rating: '5', status: 'inbox' }
  }).movie;

  for (const target of [rated3, unrated, inboxHigh]) {
    const res = harness.postJson({
      passcode: 'secret-pass',
      action: 'generate_svg_poster',
      payload: { movie_id: target.id }
    });
    assert.equal(res.ok, false);
    assert.equal(res.error, 'RATING_GUARD');
    assert.equal(res.message, 'SVGポスター生成は★4以上の作品のみ利用できます。');
  }

  assert.equal(harness.fetchCalls.length, 0, 'Gemini API must never be called when rating guard blocks');
  assert.equal(harness.driveFiles.size, 0, 'No Drive files should be created when rating guard blocks');
});

test('generate_svg_poster creates Drive SVG file, updates movies.svg_poster_file_id, and safely trashes old file on regeneration', () => {
  const geminiKey = 'mock-gemini-svg-secret-key';
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GEMINI_API_KEY: geminiKey,
    GEMINI_DEEP_MODEL: 'gemini-4-neon',
    SVG_FOLDER_ID: 'svg-folder-main'
  });
  harness.registerMockDriveFolder('svg-folder-main', 'svg-posters');

  const movie = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: 'デューン 砂の惑星 PART2',
      original_title: 'Dune: Part Two',
      director: 'ドゥニ・ヴィルヌーヴ',
      rating: '5',
      one_liner: '砂虫ライドの低音と砂塵。'
    }
  }).movie;

  let callCount = 0;
  harness.setUrlFetchHandler(() => {
    callCount += 1;
    const circleR = callCount === 1 ? 88 : 112;
    return {
      status: 200,
      body: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><rect width="400" height="600" fill="#F4EFE6"/><circle cx="200" cy="230" r="${circleR}" fill="#B45309"/><path d="M0 440 Q200 370 400 440 L400 600 L0 600 Z" fill="#1F2937"/></svg>`,
                    concept: '砂丘と太陽の幾何学構成'
                  })
                }
              ]
            }
          }
        ]
      }
    };
  });

  // 1st generation
  const gen1 = harness.postJson({
    passcode: 'secret-pass',
    action: 'generate_svg_poster',
    payload: {
      movie_id: movie.id,
      motif_prompt: '砂漠の地平線と赤い太陽'
    }
  });

  assert.equal(gen1.ok, true);
  assert.ok(gen1.file_id);
  assert.equal(gen1.movie.svg_poster_file_id, gen1.file_id);
  assert.ok(gen1.svg_markup.includes('r="88"'));
  assert.equal(harness.fetchCalls.length, 1);
  assertGemini4HydrogenRequestRules(
    harness.fetchCalls[0],
    geminiKey,
    'gemini-4-neon',
    'MEDIUM',
    4096
  );

  const file1 = harness.driveFiles.get(gen1.file_id);
  assert.ok(file1);
  assert.equal(file1.getMimeType(), 'image/svg+xml');
  assert.equal(file1.isTrashed(), false);
  assert.match(file1.getName(), /^poster_.*\.svg$/);

  // 2nd generation (regeneration) must trash file1 and link file2
  const gen2 = harness.postJson({
    passcode: 'secret-pass',
    action: 'generate_svg_poster',
    payload: { movie_id: movie.id }
  });

  assert.equal(gen2.ok, true);
  assert.notEqual(gen2.file_id, gen1.file_id);
  assert.equal(gen2.movie.svg_poster_file_id, gen2.file_id);
  assert.ok(gen2.svg_markup.includes('r="112"'));
  assert.equal(file1.isTrashed(), true, 'Previous Drive SVG file should be trashed on regeneration');
  assert.equal(harness.driveFiles.get(gen2.file_id).isTrashed(), false);

  // Verify sheet persistence
  const all = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  const savedMovie = all.movies.find((m) => m.id === movie.id);
  assert.equal(savedMovie.svg_poster_file_id, gen2.file_id);

  // Regeneration still succeeds even if old Drive file is already missing
  harness.driveFiles.delete(gen2.file_id);
  const gen3 = harness.postJson({
    passcode: 'secret-pass',
    action: 'generate_svg_poster',
    payload: { movie_id: movie.id }
  });
  assert.equal(gen3.ok, true);
  assert.notEqual(gen3.file_id, gen2.file_id);
});

test('generate_svg_poster returns MISSING_SVG_FOLDER_ID when SVG_FOLDER_ID is unset', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GEMINI_API_KEY: 'mock-key'
  });

  const movie = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: { title: '高評価作品', rating: '4.5' }
  }).movie;

  const res = harness.postJson({
    passcode: 'secret-pass',
    action: 'generate_svg_poster',
    payload: { movie_id: movie.id }
  });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'MISSING_SVG_FOLDER_ID');
  assert.equal(harness.fetchCalls.length, 0);
});

test('get_svg_poster enforces movies ownership check before calling DriveApp and returns sanitized SVG', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    SVG_FOLDER_ID: 'svg-folder-main'
  });
  harness.registerMockDriveFolder('svg-folder-main', 'svg-posters');

  // Unreferenced private Drive file must NEVER be read
  harness.createMockDriveFile({
    id: 'private-drive-secret-file',
    name: 'secret.svg',
    content: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><rect width="400" height="600" fill="#111827"/></svg>'
  });

  const denied = harness.postJson({
    passcode: 'secret-pass',
    action: 'get_svg_poster',
    payload: { file_id: 'private-drive-secret-file' }
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'FORBIDDEN');
  assert.equal(
    harness.driveCalls.getFileById.length,
    0,
    'DriveApp.getFileById must not be called for unreferenced file_id'
  );

  // Linked file succeeds and returns sanitized SVG
  const linkedFile = harness.createMockDriveFile({
    id: 'linked-svg-file-001',
    name: 'poster_linked.svg',
    content: '<svg viewBox="0 0 100 100"><rect width="400" height="600" fill="#FFFFFF"/><circle cx="200" cy="300" r="80" fill="#111827"/></svg>'
  });

  harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: 'PERFECT DAYS',
      rating: '5',
      svg_poster_file_id: linkedFile.getId()
    }
  });

  const okRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'get_svg_poster',
    payload: { file_id: linkedFile.getId() }
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.file_id, linkedFile.getId());
  assert.ok(okRes.svg_markup.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">'));
  assert.equal(harness.driveCalls.getFileById.length, 1);

  // Tampered Drive file with <script> is defensively rejected on read
  linkedFile.content = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><script>alert(1)</script><rect width="400" height="600"/></svg>';
  const tamperedRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'get_svg_poster',
    payload: { file_id: linkedFile.getId() }
  });
  assert.equal(tamperedRes.ok, false);
  assert.equal(tamperedRes.error, 'VALIDATION_ERROR');
});

test('delete_svg_poster clears movies.svg_poster_file_id under LockService and safely trashes Drive file', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    SVG_FOLDER_ID: 'svg-folder-main'
  });
  harness.registerMockDriveFolder('svg-folder-main', 'svg-posters');

  const file = harness.createMockDriveFile({
    id: 'svg-to-delete-001',
    name: 'poster_delete.svg',
    content: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><rect width="400" height="600" fill="#111827"/></svg>'
  });

  const movie = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: 'オッペンハイマー',
      rating: '5',
      svg_poster_file_id: file.getId()
    }
  }).movie;

  const beforeLocks = harness.getLockStats().lockAcquireCount;
  const delRes = harness.postJson({
    passcode: 'secret-pass',
    action: 'delete_svg_poster',
    payload: { movie_id: movie.id }
  });

  assert.equal(delRes.ok, true);
  assert.equal(delRes.movie.svg_poster_file_id, '');
  assert.equal(delRes.deleted_file_id, 'svg-to-delete-001');
  assert.equal(file.isTrashed(), true);
  assert.equal(harness.getLockStats().lockAcquireCount, beforeLocks + 1);
  assert.equal(harness.getLockStats().lockHeld, false);

  const listed = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  const updated = listed.movies.find((m) => m.id === movie.id);
  assert.equal(updated.svg_poster_file_id, '');
});

test('backfillTmdbMetadata prefers original_title + year, falls back to title, and preserves existing user fields', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    TMDB_API_KEY: 'mock-backfill-v3-key'
  });

  // Movie 1: has original_title + valid year, existing Japanese title/director/cast/memo/rating/watched_date -> should hit on attempt 1 (original_title + year)
  const m1 = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: 'オッペンハイマー（ユーザー邦題）',
      original_title: 'Oppenheimer',
      release_date: '2023/07/21',
      director: 'クリストファー・ノーラン（手入力）',
      cast: 'キリアン・マーフィー',
      watched_date: '2024-03-30',
      rating: '5',
      one_liner: '圧倒的な音響体験。',
      memo: '絶対に上書きされたくない所感メモ。'
    }
  }).movie;

  // Movie 2: original_title fails with & without year, title + year fails, falls back to title without year;
  // has placeholder release_date '公開未定' and empty director/cast -> should fill placeholders and empty metadata
  const m2 = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: '秘密の短編映画',
      original_title: 'Nonexistent Alias',
      release_date: '公開未定',
      director: '未定',
      cast: '',
      watched_date: '2024-05-01',
      rating: '4',
      memo: '手書きメモ保持確認'
    }
  }).movie;

  // Movie 3: already has both tmdb_id and poster_url -> must be skipped completely
  harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: 'すでに補完済みの作品',
      tmdb_id: '77777',
      poster_url: 'https://image.tmdb.org/t/p/w500/already.jpg',
      watched_date: '2024-06-01'
    }
  });

  const searchQueries = [];
  harness.setUrlFetchHandler((url) => {
    const parsed = new URL(url);
    if (parsed.pathname === '/3/search/movie') {
      const q = parsed.searchParams.get('query') || '';
      const y = parsed.searchParams.get('year') || '';
      searchQueries.push({ query: q, year: y });

      if (q === 'Oppenheimer' && y === '2023') {
        return {
          status: 200,
          body: { results: [{ id: 872585, title: 'オッペンハイマー' }] }
        };
      }
      if (q === '秘密の短編映画' && y === '') {
        return {
          status: 200,
          body: { results: [{ id: 990011, title: '秘密の短編映画' }] }
        };
      }
      return { status: 200, body: { results: [] } };
    }

    if (parsed.pathname === '/3/movie/872585') {
      return {
        status: 200,
        body: {
          id: 872585,
          title: 'TMDb邦題',
          original_title: 'Oppenheimer',
          release_date: '2023-07-19',
          poster_path: '/oppenheimer.jpg',
          genres: [{ id: 18, name: 'ドラマ' }, { id: 36, name: '歴史' }],
          runtime: 181,
          credits: {
            crew: [{ job: 'Director', name: 'Christopher Nolan' }],
            cast: [{ order: 0, name: 'Cillian Murphy' }]
          }
        }
      };
    }

    if (parsed.pathname === '/3/movie/990011') {
      return {
        status: 200,
        body: {
          id: 990011,
          title: 'TMDb秘密の短編',
          original_title: 'Secret Short',
          release_date: '2024-01-12',
          poster_path: '/secret-short.jpg',
          genres: [{ id: 9648, name: 'ミステリー' }],
          runtime: 42,
          credits: {
            crew: [{ job: 'Director', name: '山田花子' }],
            cast: [
              { order: 1, name: '俳優B' },
              { order: 0, name: '俳優A' }
            ]
          }
        }
      };
    }

    throw new Error(`Unexpected TMDb URL: ${url}`);
  });

  const beforeLocks = harness.getLockStats().lockAcquireCount;
  const summary = JSON.parse(JSON.stringify(harness.sandbox.backfillTmdbMetadata(10)));

  assert.deepEqual(summary, {
    ok: true,
    processed: 2,
    updated: 2,
    missed: 0,
    remaining: 0,
    missed_titles: []
  });
  assert.equal(harness.getLockStats().lockAcquireCount, beforeLocks + 1);
  assert.equal(harness.getLockStats().lockHeld, false);
  assert.ok(harness.loggerMessages.some((msg) => msg.includes('backfillTmdbMetadata summary')));

  // Verify exact search fallback order:
  // m1 matched immediately on original_title + year
  // m2 had '公開未定' (no valid year), so tried original_title (no year) -> title (no year)
  assert.deepEqual(searchQueries, [
    { query: 'Oppenheimer', year: '2023' },
    { query: 'Nonexistent Alias', year: '' },
    { query: '秘密の短編映画', year: '' }
  ]);

  const all = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  const updatedM1 = all.movies.find((m) => m.id === m1.id);
  assert.equal(updatedM1.tmdb_id, '872585');
  assert.equal(updatedM1.poster_url, 'https://image.tmdb.org/t/p/w500/oppenheimer.jpg');
  assert.equal(updatedM1.genres, 'ドラマ,歴史');
  assert.equal(updatedM1.runtime_min, '181');
  // Existing user fields must NOT be overwritten
  assert.equal(updatedM1.title, 'オッペンハイマー（ユーザー邦題）');
  assert.equal(updatedM1.director, 'クリストファー・ノーラン（手入力）');
  assert.equal(updatedM1.cast, 'キリアン・マーフィー');
  assert.equal(updatedM1.release_date, '2023/07/21');
  assert.equal(updatedM1.memo, '絶対に上書きされたくない所感メモ。');
  assert.equal(updatedM1.one_liner, '圧倒的な音響体験。');
  assert.equal(updatedM1.rating, '5');
  assert.equal(updatedM1.watched_date, '2024-03-30');

  const updatedM2 = all.movies.find((m) => m.id === m2.id);
  assert.equal(updatedM2.tmdb_id, '990011');
  assert.equal(updatedM2.poster_url, 'https://image.tmdb.org/t/p/w500/secret-short.jpg');
  assert.equal(updatedM2.genres, 'ミステリー');
  assert.equal(updatedM2.runtime_min, '42');
  // Placeholder/empty fields were filled while existing title & original_title & memo stayed intact
  assert.equal(updatedM2.title, '秘密の短編映画');
  assert.equal(updatedM2.original_title, 'Nonexistent Alias');
  assert.equal(updatedM2.director, '山田花子');
  assert.equal(updatedM2.cast, '俳優A、俳優B');
  assert.equal(updatedM2.release_date, '2024-01-12');
  assert.equal(updatedM2.memo, '手書きメモ保持確認');
});

test('backfillTmdbMetadata respects maxItems batching, tracks missed IDs in settings_cache, advances to watchlist, and supports resetTmdbBackfillMissed', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    TMDB_API_KEY: 'eyJhbGciOiJIUzI1NiJ9.mock-v4-bearer-token'
  });

  // 2 movies (1 missed, 1 matched on fallback 3: title + year) + 1 watchlist item
  const missMovie = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: '架空の未登録映画',
      original_title: 'Unmatched Ghost Film',
      release_date: '2021/05/01'
    }
  }).movie;

  const hitMovie = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_movie',
    payload: {
      title: '君たちはどう生きるか',
      original_title: 'Wrong English Alias',
      release_date: '2023/07/14'
    }
  }).movie;

  const wlItem = harness.postJson({
    passcode: 'secret-pass',
    action: 'upsert_watchlist',
    payload: {
      title: 'ブルータリスト',
      original_title: 'The Brutalist',
      release_date: '2024',
      priority: 'high',
      note: '劇場で観たい'
    }
  }).item;

  const searchLog = [];
  harness.setUrlFetchHandler((url, params) => {
    // Verify Bearer v4 auth header is reused via fetchTmdbJson_
    assert.equal(params.headers.Authorization, 'Bearer eyJhbGciOiJIUzI1NiJ9.mock-v4-bearer-token');
    const parsed = new URL(url);

    if (parsed.pathname === '/3/search/movie') {
      const q = parsed.searchParams.get('query') || '';
      const y = parsed.searchParams.get('year') || '';
      searchLog.push({ query: q, year: y });

      if (q === '君たちはどう生きるか' && y === '2023') {
        return { status: 200, body: { results: [{ id: 508883 }] } };
      }
      if (q === 'The Brutalist' && y === '2024') {
        return { status: 200, body: { results: [{ id: 549509 }] } };
      }
      return { status: 200, body: { results: [] } };
    }

    if (parsed.pathname === '/3/movie/508883') {
      return {
        status: 200,
        body: {
          id: 508883,
          title: '君たちはどう生きるか',
          original_title: '君たちはどう生きるか',
          release_date: '2023-07-14',
          poster_path: '/boy-heron.jpg',
          genres: [{ id: 16, name: 'アニメーション' }],
          runtime: 124,
          credits: { crew: [{ job: 'Director', name: '宮崎駿' }], cast: [] }
        }
      };
    }

    if (parsed.pathname === '/3/movie/549509') {
      return {
        status: 200,
        body: {
          id: 549509,
          title: 'ブルータリスト',
          original_title: 'The Brutalist',
          release_date: '2024-12-20',
          poster_path: '/brutalist.jpg',
          genres: [{ id: 18, name: 'ドラマ' }],
          runtime: 215,
          credits: {
            crew: [{ job: 'Director', name: 'ブラディ・コーベット' }],
            cast: [{ order: 0, name: 'エイドリアン・ブロディ' }]
          }
        }
      };
    }

    throw new Error(`Unexpected TMDb URL: ${url}`);
  });

  // Batch 1 (maxItems = 2): processes missMovie (missed) and hitMovie (updated); watchlist remains (remaining = 1)
  const run1 = JSON.parse(JSON.stringify(harness.sandbox.backfillTmdbMetadata(2)));
  assert.deepEqual(run1, {
    ok: true,
    processed: 2,
    updated: 1,
    missed: 1,
    remaining: 1,
    missed_titles: ['架空の未登録映画']
  });

  // Verify 4-step fallback order was executed for missMovie, and 3-step fallback for hitMovie
  assert.deepEqual(searchLog, [
    { query: 'Unmatched Ghost Film', year: '2021' },
    { query: 'Unmatched Ghost Film', year: '' },
    { query: '架空の未登録映画', year: '2021' },
    { query: '架空の未登録映画', year: '' },
    { query: 'Wrong English Alias', year: '2023' },
    { query: 'Wrong English Alias', year: '' },
    { query: '君たちはどう生きるか', year: '2023' }
  ]);

  // Verify missed ID persisted in settings_cache
  const afterRun1 = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  const missedEntry = afterRun1.settings_cache.find((c) => c.key === 'tmdb_backfill_missed_ids');
  assert.ok(missedEntry);
  assert.deepEqual(JSON.parse(missedEntry.value_json), [missMovie.id]);
  assert.equal(afterRun1.movies.find((m) => m.id === hitMovie.id).tmdb_id, '508883');

  // Batch 2 (maxItems = 2): skips missMovie automatically and processes remaining watchlist item -> remaining: 0
  searchLog.length = 0;
  const run2 = JSON.parse(JSON.stringify(harness.sandbox.backfillTmdbMetadata(2)));
  assert.deepEqual(run2, {
    ok: true,
    processed: 1,
    updated: 1,
    missed: 0,
    remaining: 0,
    missed_titles: []
  });
  assert.deepEqual(searchLog, [{ query: 'The Brutalist', year: '2024' }]);

  const afterRun2 = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  const updatedWl = afterRun2.watchlist.find((w) => w.id === wlItem.id);
  assert.equal(updatedWl.tmdb_id, '549509');
  assert.equal(updatedWl.poster_url, 'https://image.tmdb.org/t/p/w500/brutalist.jpg');
  assert.equal(updatedWl.genres, 'ドラマ');
  assert.equal(updatedWl.runtime_min, '215');
  assert.equal(updatedWl.director, 'ブラディ・コーベット');
  assert.equal(updatedWl.cast, 'エイドリアン・ブロディ');
  assert.equal(updatedWl.note, '劇場で観たい');

  // Batch 3: idempotent no-op when everything is either updated or missed
  searchLog.length = 0;
  const run3 = JSON.parse(JSON.stringify(harness.sandbox.backfillTmdbMetadata(2)));
  assert.deepEqual(run3, {
    ok: true,
    processed: 0,
    updated: 0,
    missed: 0,
    remaining: 0,
    missed_titles: []
  });
  assert.equal(searchLog.length, 0);

  // resetTmdbBackfillMissed clears missed list so missMovie becomes eligible again
  const resetRes = JSON.parse(JSON.stringify(harness.sandbox.resetTmdbBackfillMissed()));
  assert.deepEqual(resetRes, { ok: true, cleared: 1 });

  const afterReset = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  const clearedEntry = afterReset.settings_cache.find((c) => c.key === 'tmdb_backfill_missed_ids');
  assert.deepEqual(JSON.parse(clearedEntry.value_json), []);
});

test('1899-12-31 and year <= 1900 dates are normalized to 1900-01-01 on migration and excluded from yearly ai_viewing_profile', () => {
  const harness = createGasHarness({
    API_PASSCODE: 'secret-pass',
    GEMINI_API_KEY: 'mock-gemini-key-1899',
    LEGACY_SHEET_ID: 'legacy-1899-sheet'
  });

  // 1) Verify migrateFromLegacySheet normalizes 1899-12-31 & 1899/12/30 to 1900-01-01
  const legacySs = new MockSpreadsheet('legacy-1899-sheet');
  const shiftedDateObj = new Date('1899-12-30T15:00:00.000Z'); // 1899-12-31 JST
  legacySs.addMockSheet(
    new MockSheet('Sheet1', [
      ['視聴日付', 'タイトル', '評価', 'id'],
      ['1899-12-31', '時差ずれ作品A', 4, 'leg-1899-a'],
      [shiftedDateObj, '時差ずれ作品B', 5, 'leg-1899-b'],
      ['2026-04-10', '通常鑑賞作品C', 5, 'leg-2026-c']
    ])
  );
  harness.externalSpreadsheets.set('legacy-1899-sheet', legacySs);

  const migRes = JSON.parse(JSON.stringify(harness.sandbox.migrateFromLegacySheet()));
  assert.equal(migRes.migratedMovies, 3);

  const afterMig = harness.postJson({ passcode: 'secret-pass', action: 'list_all' });
  assert.equal(afterMig.movies.find((m) => m.id === 'leg-1899-a').watched_date, '1900-01-01');
  assert.equal(afterMig.movies.find((m) => m.id === 'leg-1899-b').watched_date, '1900-01-01');
  assert.equal(afterMig.movies.find((m) => m.id === 'leg-2026-c').watched_date, '2026-04-10');

  // 2) Inject a raw pre-existing '1899-12-31' row directly into the movies sheet
  //    (simulating already-migrated rows in cine-log-db before this fix)
  const moviesSheet = harness.activeSs.getSheetByName('movies');
  const headers = moviesSheet.rows[0];
  const raw1899Row = headers.map((col) => {
    if (col === 'id') return 'existing-1899-row';
    if (col === 'status') return 'logged';
    if (col === 'source') return 'migrated';
    if (col === 'title') return '既存シートの1899作品';
    if (col === 'watched_date') return '1899-12-31';
    if (col === 'rating') return '4';
    return '';
  });
  moviesSheet.rows.push(raw1899Row);

  // Requesting year: '1899' must reject with VALIDATION_ERROR (treated as unknown, 0 qualifying rows)
  const res1899 = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_viewing_profile',
    payload: { year: '1899' }
  });
  assert.equal(res1899.ok, false);
  assert.equal(res1899.error, 'VALIDATION_ERROR');
  assert.equal(harness.fetchCalls.length, 0);

  // Requesting year: '2026' must include only 2026 movie and exclude 1899-12-31 & 1900-01-01
  harness.setUrlFetchHandler(() => ({
    status: 200,
    body: {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  headline: '2026年の鑑賞記録',
                  summary: '2026年の日付確定作品のみを集計しました。',
                  favorite_themes: ['ドラマ'],
                  style_tendency: '劇場中心',
                  blind_spot_suggestion: '旧作特集'
                })
              }
            ]
          }
        }
      ]
    }
  }));

  const res2026 = harness.postJson({
    passcode: 'secret-pass',
    action: 'ai_viewing_profile',
    payload: { year: '2026' }
  });
  assert.equal(res2026.ok, true);
  assert.equal(res2026.profile.movie_count, 1);

  const reqBody = JSON.parse(harness.fetchCalls[0].params.payload);
  const promptText = reqBody.contents[0].parts[0].text;
  assert.ok(promptText.includes('通常鑑賞作品C'));
  assert.ok(!promptText.includes('既存シートの1899作品'), '1899-12-31 must be excluded from yearly profile');
  assert.ok(!promptText.includes('時差ずれ作品A'), 'Normalized 1900-01-01 must be excluded from yearly profile');
});




