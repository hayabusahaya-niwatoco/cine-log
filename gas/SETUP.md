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
| `GMAIL_TICKET_QUERY` | 任意 (Step 2) | Gmail チケット検索クエリの上書き用。未設定時は主要映画館チェーン（TOHOシネマズ / T・ジョイ / KINEZO / 109シネマズ / MOVIX / イオンシネマ / ユナイテッド・シネマ / シネマサンシャイン等、`newer_than:30d`）のデフォルトクエリを使用 |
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

### 移行後の TMDb メタデータ一括補完 (`backfillTmdbMetadata`)

旧スプレッドシートからの移行直後は `tmdb_id`・`poster_url`・`genres`・`runtime_min` が空欄のため、GAS エディタからバッチ補完を実行できます。

1. スクリプトプロパティに **`TMDB_API_KEY`** が設定されていることを確認します（v3 API Key / v4 Read Access Token いずれも対応）。
2. Apps Script エディタ上部の関数選択ドロップダウンから **`backfillTmdbMetadata`** を選択し、**「実行」** をクリックします。
   - GAS の 6 分実行制限内で安全に完了するよう、1 回の実行につき最大 **40 件**（`movies` → `watchlist` の順）ずつ処理します。
   - 既存の邦題・メモ・一言・評価・鑑賞日・入力済みの監督／主演などは上書きせず、空欄項目（`tmdb_id`, `poster_url`, `genres`, `runtime_min`、および空欄／`未定`・`公開未定` の `original_title`/`director`/`cast`/`release_date`）のみ補完します。
3. 実行ログに出力されるサマリー（例: `{"ok":true,"processed":40,"updated":38,"missed":2,"remaining":166,"missed_titles":[...]}`）を確認し、**`remaining: 0` になるまで `backfillTmdbMetadata` を繰り返し実行**します。
   - TMDb でヒットしなかった行の `id` は `settings_cache`（キー: `tmdb_backfill_missed_ids`）に記録されるため、次回実行時は自動スキップされて残りの行へ進みます。
   - `missed_titles` に出力された作品は、PWA の編集モーダル内 TMDb 検索から手動で紐付けてください。後日あらためて未ヒット行を再試行したい場合は **`resetTmdbBackfillMissed`** を実行してから再度 `backfillTmdbMetadata` を実行します。

---

## 5. Web アプリとしてデプロイ

1. Apps Script エディタ右上の **「デプロイ」→「新しいデプロイ」** をクリックします。
2. 種類の選択（歯車アイコン）で **「ウェブアプリ」** を選択し、以下を設定します：
   - **説明**: `CINE LOG v2`
   - **次のユーザーとして実行**: **自分**
   - **アクセスできるユーザー**: **全員**（※ CORS 制約下でブラウザから直接 `POST` するために必要です。実データの読み書きはすべて `doPost` 内の `API_PASSCODE` 検証で保護され、`doGet` は一切データを返しません）
3. **「デプロイ」** をクリックし、発行された **ウェブアプリの URL（`https://script.google.com/macros/s/.../exec`）** をコピーします。
4. CINE LOG v2 PWA の **「設定」タブ** を開き、コピーした `/exec` URL と `API_PASSCODE` を入力して保存し、**「接続テスト (Ping)」** が成功することを確認します。

> **コード更新時の注意**: `gas/Code.gs` を更新した際は、**「デプロイ」→「デプロイを管理」** → 既存デプロイの鉛筆アイコン → バージョンを **「新バージョン」** に変更して **「デプロイ」** をクリックしてください。これにより同じ `/exec` URL を維持したまま最新のコード・スコープが反映されます。

---

## 6. Step 2: Gmail チケット自動取込の権限承認と日次トリガー設定

Step 2 で追加された `sync_gmail_tickets` / `syncGmailTicketsTrigger` は Gmail 読み取りスコープ（`GmailApp`）を使用します。以下の手順で初回承認と自動実行トリガーを設定してください。

1. **最新コードの反映とプロパティ確認**:
   - `gas/Code.gs` を最新化し、スクリプトプロパティに `GEMINI_API_KEY` が設定されていることを確認します（未設定でも安全な正規表現フォールバックで動作しますが、Gemini 設定を推奨します）。
   - 検索対象メールをカスタマイズしたい場合のみ、任意プロパティ **`GMAIL_TICKET_QUERY`** を設定します。
2. **初回 Gmail スコープ承認（手動実行）**:
   - Apps Script エディタ上部の関数選択ドロップダウンから **`syncGmailTicketsTrigger`** を選択し、**「実行」** をクリックします。
   - 権限承認ダイアログが表示されたら、自分の Google アカウントで Gmail 参照権限を許可します。
   - 実行ログで `{ ok: true, scanned: ..., added: ..., skipped: ... }` が返れば承認完了です（既に処理済みの `gmail_message_id` は `movies` シートおよび `settings_cache` に記録され、再実行しても重複作成されません）。
3. **日次時間主導トリガーの作成**:
   - Apps Script エディタ左メニューの **「トリガー」（時計アイコン）** を開き、右下の **「トリガーを追加」** をクリックします。
   - 以下の通り設定して保存します：
     - **実行する関数を選択**: `syncGmailTicketsTrigger`
     - **実行するデプロイを選択**: `Head`
     - **イベントのソースを選択**: **時間主導型**
     - **時間ベースのトリガーのタイプを選択**: **日付ベースのタイマー**
     - **時刻を選択**: 任意の深夜〜早朝帯（例: `午前 2 時～ 3 時`）
4. **Web アプリを「新バージョン」として再デプロイ**:
   - PWA 上の **`Gmail取込`** / **`配信確認`** / **`今夜の1本をAIに聞く`** ボタンから呼び出せるよう、必ず **「デプロイ」→「デプロイを管理」→ 鉛筆アイコン →「新バージョン」** で再デプロイしてください。

---

## 7. Step 4: ミニマル幾何学 SVG ポスター用 Drive フォルダと権限承認

Step 4 で追加された `generate_svg_poster` / `get_svg_poster` / `delete_svg_poster` は、スプレッドシートを軽量に保つため、生成した SVG ファイルを Google Drive の専用フォルダに保存し、`movies` シートには `svg_poster_file_id` のみを記録します。

1. **Google Drive に `svg-posters` フォルダを作成**:
   - Google Drive の `cine-log/` フォルダ内に新規フォルダを作成し、名前を **`svg-posters`** にします。
   - 作成した `svg-posters` フォルダを開き、ブラウザのアドレスバーにあるフォルダ ID（`https://drive.google.com/drive/folders/<ここ>` の部分）をコピーします。
   - ※ フォルダの共有設定は**非公開（自分のみ）**のままで問題ありません（PWA は GAS 経由・パスコード保護かつ所有権検証付きで SVG を取得します）。
2. **スクリプトプロパティに `SVG_FOLDER_ID` を登録**:
   - Apps Script エディタの **「プロジェクトの設定」（歯車アイコン）→「スクリプト プロパティ」** を開き、以下を追加して保存します：
     - プロパティ: `SVG_FOLDER_ID`
     - 値: 手順 1 でコピーした `svg-posters` のフォルダ ID
   - 併せて `GEMINI_API_KEY` が設定されていることも確認してください（任意で `GEMINI_DEEP_MODEL` を指定可能、未設定時は `gemini-4-hydrogen` を使用）。
3. **初回 Google Drive スコープ承認（手動実行）**:
   - `gas/Code.gs` を最新コードへ貼り付けて保存した後、エディタ上部の関数選択ドロップダウンから **`verifySvgFolderAccess`** を選択し、**「実行」** をクリックします。
   - 権限承認ダイアログが表示されたら、自分の Google アカウントで Google Drive アクセス権限を許可します。
   - 実行ログに `{ ok: true, folder_id: '...', folder_name: 'svg-posters' }` が出力されれば準備完了です。
4. **Web アプリを「新バージョン」として再デプロイ**:
   - 新たに追加された Drive スコープと Step 4 アクションを反映するため、必ず **「デプロイ」→「デプロイを管理」→ 鉛筆アイコン → バージョン「新バージョン」→「デプロイ」** を実行してください。
   - その後、PWA の **「設定」タブ →「接続テスト (Ping)」** を実行し、`SVG_FOLDER_ID` が **「設定済み」** と表示されることを確認します。

