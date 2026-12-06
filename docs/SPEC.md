# CINE LOG v2 — プロジェクト仕様書 (Specification)

本書は個人用映画鑑賞ログアプリ **CINE LOG v2** のアーキテクチャ、データスキーマ、セキュリティモデル、UI/UX ガードレール、および段階的実装ロードマップを定義する正本（Single Source of Truth）である。

---

## 1. アーキテクチャ概要

CINE LOG v2 はインフラ維持費ゼロ・個人運用に最適化したクラウド連携型 PWA として構成される。

```
[ Browser / Pixel 7a PWA ]
   │  Static Hosting: GitHub Pages (https://hayabusahaya-niwatoco.github.io/cine-log/)
   │  Local Storage : GAS /exec URL, API Passcode, Demo Mode 設定, キャッシュ
   │
   │  HTTPS POST (Content-Type: text/plain; charset=utf-8 / CORS preflight 回避)
   ▼
[ Google Apps Script Web API (gas/Code.gs) ]
   ├── Script Properties : API_PASSCODE, TMDB_API_KEY, GEMINI_API_KEY, etc.
   ├── Google Sheets     : cine-log-db (4シート構成: movies / watchlist / ai_dismissed / settings_cache)
   ├── Google Drive      : svg-posters フォルダ (Step 4: ミニマル幾何学 SVG ポスター保存先)
   └── External APIs     : TMDb API / Gemini API / Gmail (Step 1〜4 で段階統合)
```

### 技術スタック
- **Frontend (`web/`)**: Vite + React + TypeScript PWA（セマンティック Vanilla CSS トークン設計、GitHub Actions による GitHub Pages 自動デプロイ）
- **Backend (`gas/Code.gs`)**: Google Apps Script (V8 Runtime) 単一 Web アプリエンドポイント（`LockService` 排他制御 + UUID `id` ベース CRUD）
- **Automated Testing (`gas/test/code.test.mjs`)**: Node.js 標準 `node:test` + `node:vm` によるモックテストスイート

---

## 2. セキュリティモデル

### 2.1 Public リポジトリ・ゼロシークレット原則
- 本リポジトリ（`hayabusahaya-niwatoco/cine-log`）は **Public** であり、API キー・パスコード・Spreadsheet ID・Drive フォルダ ID・GAS `/exec` URL・個人メールアドレス等の機密情報をコード、設定ファイル、テスト、コミット履歴に**一切含めてはならない**。
- `.env*`, `.clasp.json`, `service_account.json` 等は `.gitignore` により常時除外する。

### 2.2 認証情報・環境変数の保管場所

#### GAS Script Properties（サーバー側のみ保持）
| プロパティ名 | 必須 | デフォルト値 / 説明 |
| :--- | :---: | :--- |
| `API_PASSCODE` | 必須 | クライアントからの全 `POST` リクエストを認証する共有パスコード |
| `TMDB_API_KEY` | Step 1〜 | TMDb API キー（映画メタデータ検索・配信情報取得用） |
| `GEMINI_API_KEY` | Step 2〜 | Google Gemini API キー（検索グラウンディング・AI レコメンド・SVG 生成用） |
| `GEMINI_FAST_MODEL` | 任意 | 高速処理モデル名（未設定時デフォルト: `gemini-4-hydrogen`） |
| `GEMINI_DEEP_MODEL` | 任意 | 深い推論・分析モデル名（未設定時デフォルト: `gemini-4-hydrogen`） |
| `SVG_FOLDER_ID` | Step 4〜 | 生成 SVG ポスターを保存する Google Drive `svg-posters` フォルダ ID |
| `LEGACY_SHEET_ID` | 移行時のみ | 旧スプレッドシートからの初回データ移行（`migrateFromLegacySheet`）用 ID。移行完了後は削除推奨 |

#### ブラウザ `localStorage`（クライアント端末内のみ保持）
- `gasUrl`: デプロイ済み GAS Web アプリの `/exec` URL
- `passcode`: `API_PASSCODE` と照合するパスコード
- `demoMode`: バックエンド未接続でも UI 確認を可能にするデモモードフラグ（`boolean`）

### 2.3 通信・データ取り扱い原則
- `doGet(e)` は最小限のヘルスチェック JSON のみを返し、シート内のデータを一切返却しない。
- `doPost(e)` はブラウザの CORS プリフライト（`OPTIONS`）を回避するため、`Content-Type: text/plain; charset=utf-8` として JSON 文字列を受け取り、サーバー側で `API_PASSCODE` が一致した場合のみ処理を実行する。
- スプレッドシートの値・外部 API レスポンス・メール本文・AI 出力はすべて**信頼できないデータ（Untrusted Data）**として扱い、プロンプト命令として解釈しない。Step 4 の SVG 描画では外部 URI・`<script>`・イベントハンドラ属性を厳格にサニタイズする。

---

## 3. データベーススキーマ (`cine-log-db` 全4シート)

### 共通ルール
1. **UUID 主キー管理**: 全レコードの更新・削除は行番号に依存せず、必ず `id`（UUID 文字列、`settings_cache` のみ一意な `key`）で対象行を特定し、`LockService.getScriptLock()` のロック内で実行する。
2. **文字列としての時刻・日付保証**: スプレッドシートの `Date` 型自動変換によるタイムゾーンずれや意図しない JSON シリアライズを防ぐため、すべての日付・日時は文字列（`YYYY-MM-DD` または ISO8601 `YYYY-MM-DDTHH:mm:ss.sssZ`、`release_date` は自由形式文字列）として保存・返却する。
3. **ヘッダ固定**: 各シートの1行目は下記カラム定義と完全一致するヘッダ行とし、1行目を固定（Frozen Row 1）する。

### 3.1 `movies` シート（25列）
鑑賞済みログおよび Gmail 自動取込の未整理候補（`inbox`）を格納する。

| # | カラム名 | 型 / 許容値 | 説明 |
| :-: | :--- | :--- | :--- |
| 1 | `id` | `string` (UUID) | レコード一意 ID |
| 2 | `status` | `'logged' \| 'inbox'` | 確定済みログ (`logged`) または自動取込トリアージ待ち (`inbox`) |
| 3 | `source` | `'manual' \| 'gmail' \| 'migrated'` | 登録経路（手動入力 / Gmail 取込 / 旧シート移行） |
| 4 | `gmail_message_id` | `string` | Gmail 重複取込防止用メッセージ ID（該当しない場合は `""`） |
| 5 | `title` | `string` | 邦題・表示タイトル |
| 6 | `original_title` | `string` | 原題 |
| 7 | `tmdb_id` | `string` | TMDb Movie ID（未紐付け時は `""`） |
| 8 | `poster_url` | `string` | TMDb 等のポスター画像 URL |
| 9 | `svg_poster_file_id` | `string` | Google Drive `svg-posters` 上の生成 SVG ファイル ID |
| 10 | `release_date` | `string` | 公開日文字列（例: `2024-05-10`, `1998/11/14`, `2025`, `公開未定`） |
| 11 | `director` | `string` | 監督名 |
| 12 | `cast` | `string` | 主演・主要キャスト |
| 13 | `genres` | `string` | ジャンル（カンマ区切り文字列等） |
| 14 | `runtime_min` | `string` | 上映時間（分、未設定時は `""`） |
| 15 | `watched_date` | `string` | 鑑賞日（`YYYY-MM-DD`、不明時は `""` または `1900-01-01`） |
| 16 | `rating` | `string` | 評価スコア（例: `4.5`, `5`、未評価時は `""`） |
| 17 | `one_liner` | `string` | 一言レビュー（第1層：カード見出し用） |
| 18 | `memo` | `string` | 詳細鑑賞メモ・所感（第2層：長文ネタバレ含む感想） |
| 19 | `watch_method` | `string` | 鑑賞方法（例: `映画館`, `配信`, `試写`, `BD/DVD`） |
| 20 | `venue_or_service` | `string` | 劇場名または配信サービス名 |
| 21 | `format_tags` | `string` | 上映フォーマットタグ（例: `IMAX`, `Dolby Cinema`, `35mm`） |
| 22 | `mood_tags` | `string` | 鑑賞ムード・印象タグ |
| 23 | `year_best_rank` | `string` | 年間ベスト順位（例: `1`〜`10`、対象外は `""`） |
| 24 | `created_at` | `string` (ISO8601) | 作成日時 |
| 25 | `updated_at` | `string` (ISO8601) | 最終更新日時（差分同期基準） |

### 3.2 `watchlist` シート（19列）
これから観たい作品と国内配信チェック結果を格納する。

| # | カラム名 | 型 / 許容値 | 説明 |
| :-: | :--- | :--- | :--- |
| 1 | `id` | `string` (UUID) | レコード一意 ID |
| 2 | `added_date` | `string` | 追加日（`YYYY-MM-DD`） |
| 3 | `title` | `string` | 邦題・表示タイトル |
| 4 | `original_title` | `string` | 原題 |
| 5 | `tmdb_id` | `string` | TMDb Movie ID |
| 6 | `poster_url` | `string` | ポスター画像 URL |
| 7 | `release_date` | `string` | 公開日文字列 |
| 8 | `director` | `string` | 監督名 |
| 9 | `cast` | `string` | 主演・主要キャスト |
| 10 | `genres` | `string` | ジャンル |
| 11 | `runtime_min` | `string` | 上映時間（分） |
| 12 | `mood_tags` | `string` | 観たい気分・ムードタグ |
| 13 | `priority` | `'high' \| 'medium' \| 'low' \| ''` | 優先度（高: `high` / 中: `medium` / 低: `low` / 未指定: `""`） |
| 14 | `planned_format` | `string` | 鑑賞予定形式（例: `映画館`, `配信`） |
| 15 | `note` | `string` | メモ・気になった理由 |
| 16 | `streaming_jp_json` | `string` (JSON) | 国内配信状況キャッシュ JSON 文字列 |
| 17 | `streaming_checked_at` | `string` (ISO8601) | 配信状況最終チェック日時 |
| 18 | `created_at` | `string` (ISO8601) | 作成日時 |
| 19 | `updated_at` | `string` (ISO8601) | 最終更新日時 |

### 3.3 `ai_dismissed` シート（5列）
AI レコメンドで「興味なし・既見・除外」とした作品を記録し、再提案を防止する。

| # | カラム名 | 型 / 許容値 | 説明 |
| :-: | :--- | :--- | :--- |
| 1 | `id` | `string` (UUID) | レコード一意 ID |
| 2 | `tmdb_id` | `string` | TMDb Movie ID |
| 3 | `title` | `string` | 作品タイトル |
| 4 | `reason` | `string` | 除外理由（例: `not_interested`, `already_watched` 等） |
| 5 | `dismissed_at` | `string` (ISO8601) | 除外登録日時 |

### 3.4 `settings_cache` シート（3列）
AI 鑑賞プロファイル要約や各種キャッシュ設定を Key-Value 形式で保持する。

| # | カラム名 | 型 / 許容値 | 説明 |
| :-: | :--- | :--- | :--- |
| 1 | `key` | `string` | 設定・キャッシュ識別キー（一意） |
| 2 | `value_json` | `string` (JSON) | シリアライズ済み JSON 文字列 |
| 3 | `updated_at` | `string` (ISO8601) | 最終更新日時 |

---

## 4. GAS Web API 仕様 (Step 0 Foundation)

### リクエスト形式 (`POST`)
- **Headers**: `Content-Type: text/plain; charset=utf-8`
- **Body**:
  ```json
  {
    "passcode": "<API_PASSCODE>",
    "action": "ping | list_all | upsert_movie | delete_movie | upsert_watchlist | delete_watchlist | move_watchlist_to_movie",
    "payload": {}
  }
  ```

### アクション一覧
| `action` | 排他ロック | 動作概要 |
| :--- | :---: | :--- |
| `ping` | 不要 | 4シートの存在・レコード件数と、Script Properties 設定フラグ（`hasTmdbKey`, `hasGeminiKey`, `fastModel`, `deepModel`, `hasSvgFolder`）を返却 |
| `list_all` | 不要 | 全4シートの配列と `server_time` を返却。`payload.since`（ISO8601）指定時は `since` より後に更新された差分のみ返却 |
| `upsert_movie` | `LockService` | UUID `id` 一致行を更新、未存在または `id` 未指定時は新規 UUID を採番して末尾追加 |
| `delete_movie` | `LockService` | 指定 `payload.id` に一致する `movies` 行を検索して削除 |
| `upsert_watchlist` | `LockService` | UUID `id` 一致行を更新、未存在または `id` 未指定時は新規追加 |
| `delete_watchlist` | `LockService` | 指定 `payload.id` に一致する `watchlist` 行を検索して削除 |
| `move_watchlist_to_movie` | `LockService` | 単一ロック内で対象 `watchlist` レコードのメタデータ＋鑑賞情報を `movies` へ登録し、`watchlist` から削除 |

---

## 5. UI / UX デザイン原則 & ガードレール

### 5.1 Goodpatch 実用的エディトリアル UI トークン
装飾過多を排し、映画タイトルと自分の言葉（レビュー）が主役になる実用的な紙面を設計する。
- **サーフェス**: ウォームホワイト `#FFFFFF`（カード・主面）/ オフホワイト `#F8F9FA`（背景・セカンダリ面）
- **タイポグラフィ・インク**: ディープインク `#111827`（見出し・本文）/ セカンダリ `#4B5563`（メタデータ・補助情報）
- **境界線**: シャドウに頼らないシャープな 1px ボーダー `#E5E7EB`
- **アクセントブルーの厳格制限 (`<= 5%`)**: `#0052FF` は画面全体の **5% 以下**に制限し、プライマリ CTA ボタン、アクティブタブインジケータ、控えめなセクションドットにのみ使用する。
- **レスポンシブ & タップ領域**: Pixel 7a での片手操作を基準とし、下部ナビゲーションタブ（`ログ` / `Watchlist` / `発見` / `統計` / `設定`）および主要操作要素は **44px × 44px 以上**のタップ領域を確保する。PC 幅では余白を活かしたエディトリアルカラムへ展開する。

### 5.2 必須 UX ガードレール
1. **モーダルの誤閉じ防止**: 入力フォーム系モーダル・ドロワーは、背景（バックドロップ）クリックでは**絶対に閉じない**（明示的な「閉じる」「キャンセル」操作のみで閉じ、長文メモの消失を防ぐ）。
2. **経過秒数インジケータ**: GAS コールドスタートや外部 API / AI 呼び出しなど数秒を要する通信中は、経過秒数（例: `1.4s`）をリアルタイム表示して待機ストレスを軽減する。
3. **TMDb 検索不一致時の手動再検索フォールバック**: 自動マッチ結果が異なる作品だった場合やヒットしなかった場合、任意のキーワード・原題・公開年で即座に手動再検索・未紐付け保存できる導線を必ず用意する。
4. **`one_liner` 未入力時のカード表示フォールバック**: 2層レビューのうち `one_liner` が空欄のカードでは、`memo` の先頭2行を自動抽出してプレビュー表示する。
5. **鑑賞日不明レコードの扱い**: `watched_date` が空文字 `""` または `1900-01-01` のレコードは UI 上「鑑賞日不明」として表示し、**年別統計（年間本数推移・月別集計等）の母数からは除外**する（通算本数や作品一覧には含める）。

---

## 6. 開発ロードマップ (Steps 0–4)

- **Step 0: Foundation（本フェーズ）**
  - リポジトリ仕様書 (`docs/SPEC.md`) 策定
  - GAS Web API コア CRUD + 旧スプレッドシート冪等移行 (`migrateFromLegacySheet`) + Node.js 自動テストスイート
  - Goodpatch デザイントークン適用 PWA シェル + 接続設定 / Demo モード / Ping 診断画面
  - GitHub Actions CI (`ci.yml`) + GitHub Pages 自動デプロイ (`deploy-pages.yml`)
- **Step 1: Goodpatch Practical UI Core**
  - 鑑賞ログ一覧・詳細ビュー、2層レビューエディタ（`one_liner` + `memo`）、検索・ソート・フィルタ
  - Watchlist 一覧・追加・鑑賞済み移行 (`move_watchlist_to_movie`)
  - TMDb 検索・オートコンプリート連携（手動再検索フォールバック付き）および充実した Demo モードデータ
- **Step 2: Ticket Auto-Import & Streaming Availability**
  - Gmail 映画チケット予約メール自動取込と `inbox` トリアージ UI
  - 日本国内配信状況チェック（TMDb Watch Providers + Gemini 検索グラウンディング）
  - Watchlist「今夜観る1本 (Tonight's Pick)」クイックフィルタ（上映時間・配信有無・気分タグ）
- **Step 3: Editorial Analytics & AI Discovery**
  - AI 映画レコメンド（`ai_dismissed` による除外学習連携）
  - エディトリアル統計ビュー（鑑賞日不明除外ルール準拠）、AI 鑑賞プロファイル生成、年間ベスト Top 5 / Top 10 ランキング編集
- **Step 4: Minimal Geometric SVG Poster & Offline Polish**
  - `★4+` 高評価作品向けミニマル幾何学 SVG ポスター生成（Google Drive `svg-posters` 保存、XSS / 外部 URI サニタイズ徹底）
  - オフラインキャッシュ同期 (`since` 差分同期 + ローカルキャッシュ) と PWA 体験の仕上げ
