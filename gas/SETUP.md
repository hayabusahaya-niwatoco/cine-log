# Google Apps Script (GAS) セットアップ・移行手順書

本書では **CINE LOG v2** のバックエンドとなる Google スプレッドシート（`cine-log-db`）および Google Apps Script（`gas/Code.gs`）の初期構築・旧データ移行・Web アプリデプロイ手順を説明します。

> **重要**: API キー、パスコード、スプレッドシート ID、デプロイ URL（`/exec`）は Git リポジトリに一切コミットしないでください。

---

## 1. 新規スプレッドシート `cine-log-db` の作成

1. Google Drive 上の任意の作業フォルダ（例: `cine-log/`）内に新規 Google スプレッドシートを作成し、名前を **`cine-log-db`** に変更します。
2. メニューバーの **「拡張機能」→「Apps Script」** を開き、プロジェクト名を `cine-log-api` 等に設定します。
3. エディタ内の `コード.gs`（または `Code.gs`）の中身をすべて削除し、本リポジトリの [`gas/Code.gs`](./Code.gs) の内容を貼り付けて保存（`Ctrl + S` / `Cmd + S`）します。
4. **「プロジェクトの設定」（歯車アイコン）** を開き、タイムゾーンが `Asia/Tokyo (GMT+09:00)` になっていることを確認します。

---

## 2. スクリプトプロパティ (Script Properties) の設定

Apps Script エディタ左メニューの **「プロジェクトの設定」（歯車アイコン）→「スクリプト プロパティ」** にて、以下のプロパティを登録します。

| プロパティ | Step 0 必須 | 設定値の例・説明 |
| :--- | :---: | :--- |
| `API_PASSCODE` | **必須** | 十分に長いランダムなパスコード文字列（PWA の設定画面に入力する値と一致させます） |
| `LEGACY_SHEET_ID` | 旧データ移行時のみ | 旧映画ログスプレッドシートの ID（URL の `/spreadsheets/d/<ここ>/edit` 部分） |
| `TMDB_API_KEY` | Step 1 以降 | TMDb API キー（v3 auth または Read Access Token ではなく API Key） |
| `GEMINI_API_KEY` | Step 2 以降 | Google AI Studio で発行した Gemini API キー |
| `GEMINI_FAST_MODEL` | 任意 | 未設定時は自動で `gemini-4-hydrogen` が使用されます |
| `GEMINI_DEEP_MODEL` | 任意 | 未設定時は自動で `gemini-4-hydrogen` が使用されます |
| `SVG_FOLDER_ID` | Step 4 以降 | Google Drive 上の `svg-posters` フォルダ ID |

---

## 3. 4シートの自動初期化 (`initSheets`)

1. Apps Script エディタ上部の関数選択ドロップダウンから **`initSheets`** を選択し、**「実行」** をクリックします。
2. 初回実行時は権限承認ダイアログが表示されるため、自分の Google アカウントで承認します。
3. `cine-log-db` スプレッドシートに以下の4シートが正しいヘッダ行（1行目固定・プレーンテキスト書式）で自動作成されていることを確認します：
   - `movies`（25列）
   - `watchlist`（19列）
   - `ai_dismissed`（5列）
   - `settings_cache`（3列）
   - ※ 元々あった空の `シート1` は不要であれば削除して構いません。

---

## 4. 旧スプレッドシートからのデータ移行 (`migrateFromLegacySheet`)

旧スプレッドシート（`Sheet1` および `Watchlist`）からデータを引き継ぐ場合のみ実行します。

1. スクリプトプロパティに `LEGACY_SHEET_ID` が設定されていることを確認します。
2. エディタ上部の関数選択ドロップダウンから **`migrateFromLegacySheet`** を選択し、**「実行」** をクリックします。
3. 以下の変換・正規化が **冪等（何度実行しても既存 `id` は重複登録せずスキップ）** に行われます：
   - **ヘッダ自動検出**: `タイトル` と `id` の両方を含む最初の行をヘッダとして自動認識（`Sheet1` の3行目ヘッダ構成・`Watchlist` の1行目ヘッダ構成の両方に対応）。
   - **日付の安全な文字列化**: `視聴日付`（`鑑賞日`）・`追加日`・`公開日` が内部的に `Date` 型であっても、`getDisplayValues()` と `Asia/Tokyo` タイムゾーン変換を併用して安全に文字列化（`YYYY-MM-DD` または公開日表記維持、`1900/1/1` → `1900-01-01`、空欄維持）。
   - **鑑賞形式の分解**: `鑑賞形式` が `"IMAX"` の場合は `watch_method = "映画館"`, `format_tags = "IMAX"` に自動整理。
   - **Watchlist 優先度変換**: `高` → `high`, `中` → `medium`, `低` → `low`。
4. `movies` シートおよび `watchlist` シートの件数・内容を確認したら、誤操作防止のためスクリプトプロパティから **`LEGACY_SHEET_ID` を削除** しておくことを推奨します。

---

## 5. Web アプリとしてデプロイ

1. Apps Script エディタ右上の **「デプロイ」→「新しいデプロイ」** をクリックします。
2. 種類の選択（歯車アイコン）で **「ウェブアプリ」** を選択し、以下を設定します：
   - **説明**: `CINE LOG v2 Step 0`
   - **次のユーザーとして実行**: **自分**
   - **アクセスできるユーザー**: **全員**（※ CORS 制約下でブラウザから直接 `POST` するために必要です。実データの読み書きはすべて `doPost` 内の `API_PASSCODE` 検証で保護され、`doGet` は一切データを返しません）
3. **「デプロイ」** をクリックし、発行された **ウェブアプリの URL（`https://script.google.com/macros/s/.../exec`）** をコピーします。
4. CINE LOG v2 PWA の **「設定」タブ** を開き、コピーした `/exec` URL と `API_PASSCODE` を入力して保存し、**「接続テスト (Ping)」** が成功することを確認します。

> **コード更新時の注意**: 今後 `gas/Code.gs` を更新した際は、「デプロイを管理」→ 既存デプロイの鉛筆アイコン → バージョンを **「新バージョン」** に変更して保存すると、同じ `/exec` URL を維持したまま更新を反映できます。
