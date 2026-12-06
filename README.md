# CINE LOG v2

個人用映画鑑賞ログ＆ウォッチリスト PWA アプリケーション。  
Goodpatch の実用的エディトリアル UI に着想を得たミニマルな紙面設計と、Google Apps Script (GAS) + Google スプレッドシートをバックエンドとするサーバーレス構成を採用しています。

- **公開 URL (GitHub Pages)**: `https://hayabusahaya-niwatoco.github.io/cine-log/`
- **プロジェクト仕様書**: [docs/SPEC.md](./docs/SPEC.md)
- **GAS セットアップ・移行手順書**: [gas/SETUP.md](./gas/SETUP.md)

## ディレクトリ構成

| パス | 役割 |
| :--- | :--- |
| `docs/SPEC.md` | アーキテクチャ、セキュリティモデル、4シートスキーマ、UI/UX ガードレール、ロードマップ定義 |
| `gas/Code.gs` | GAS 単一 Web API・シート自動初期化 (`initSheets`)・旧シート冪等移行 (`migrateFromLegacySheet`) |
| `gas/SETUP.md` | Google スプレッドシート・Script Properties・Web アプリデプロイ手順 |
| `gas/test/code.test.mjs` | Node.js 標準テストランナー (`node:test` + `node:vm`) による GAS 自動テスト |
| `web/` | Vite + React + TypeScript PWA フロントエンド |
| `.github/workflows/` | GitHub Actions による自動テスト (`ci.yml`) と GitHub Pages デプロイ (`deploy-pages.yml`) |

## ローカル検証コマンド

```bash
# 1. GAS バックエンド単体テスト & 移行ロジック検証 (Node.js 標準機能のみ)
node --test gas/test/code.test.mjs

# 2. フロントエンド型チェック & ビルド
cd web
npm install
npm run typecheck
npm run build
```

## セキュリティ方針

本リポジトリは Public リポジトリとして運用されるため、API キー・Spreadsheet ID・Drive フォルダ ID・GAS `/exec` URL・パスコード等の機密情報はリポジトリ内に一切含めません。詳細は [docs/SPEC.md](./docs/SPEC.md) を参照してください。