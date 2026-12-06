import type { ConnectionSettings, NavTabId } from '../types/models';

interface PlaceholderSpecItem {
  label: string;
  detail: string;
}

interface TabBlueprint {
  eyebrow: string;
  title: string;
  lead: string;
  phaseBadge: string;
  cardTitle: string;
  specs: PlaceholderSpecItem[];
}

const TAB_BLUEPRINTS: Record<Exclude<NavTabId, 'settings'>, TabBlueprint> = {
  logs: {
    eyebrow: 'VIEWING ARCHIVE',
    title: '鑑賞ログ',
    lead: '劇場での体験も配信での静かな夜も、作品ごとの一言レビューと長文メモの2層構造で記録するアーカイブ。',
    phaseBadge: 'Step 1 Core UI',
    cardTitle: '実装予定のエディトリアル骨格',
    specs: [
      {
        label: '2層レビュー構造',
        detail: 'one_liner 未入力時は memo 先頭2行を自動フォールバック表示'
      },
      {
        label: 'TMDb 作品検索・手動補正',
        detail: '自動検索不一致時の手動再検索・未紐付け保存に対応'
      },
      {
        label: 'Gmail 予約チケット取込連携',
        detail: 'Step 2 にて inbox トリアージ枠を追加'
      },
      {
        label: 'ミニマル幾何学 SVG ポスター',
        detail: 'Step 4 にて ★4+ 作品向け生成・Drive 保存'
      }
    ]
  },
  watchlist: {
    eyebrow: 'CURATED QUEUE',
    title: 'Watchlist',
    lead: '気になっている映画を優先度・予定フォーマット・気分タグとともに整理し、鑑賞後はワンアクションでログへ移行します。',
    phaseBadge: 'Step 1–2 Queue & Streaming',
    cardTitle: '実装予定のキュー管理・配信確認',
    specs: [
      {
        label: '優先度 & 鑑賞予定形式',
        detail: 'high / medium / low と映画館・配信の整理'
      },
      {
        label: 'アトミック鑑賞済み移行',
        detail: 'move_watchlist_to_movie による安全な一括移動'
      },
      {
        label: '国内配信状況チェック',
        detail: 'Step 2: TMDb Watch Providers + Gemini 検索グラウンディング'
      },
      {
        label: '今夜観る1本 (Tonight’s Pick)',
        detail: 'Step 2: 上映時間・配信有無・気分で即座に絞り込み'
      }
    ]
  },
  discover: {
    eyebrow: 'AI DISCOVERY',
    title: '発見',
    lead: 'これまでの鑑賞履歴と評価傾向をもとに、次に観るべき作品を静かに提案するディスカバリー面。',
    phaseBadge: 'Step 3 AI Curation',
    cardTitle: '実装予定のレコメンド機構',
    specs: [
      {
        label: 'パーソナル AI レコメンド',
        detail: '鑑賞傾向・好きな監督・ムードを踏まえた作品提案'
      },
      {
        label: '除外リスト学習 (ai_dismissed)',
        detail: '既見・興味なし作品の再提案を永続的に抑止'
      },
      {
        label: '経過秒数インジケータ',
        detail: '推論待機中のリアルタイム秒数表示'
      }
    ]
  },
  stats: {
    eyebrow: 'EDITORIAL ANALYTICS',
    title: '統計',
    lead: '年間鑑賞ペース、劇場・フォーマット比率、年間ベストランキング、AI 鑑賞プロファイルを紙面のように振り返ります。',
    phaseBadge: 'Step 3 Editorial Stats',
    cardTitle: '実装予定の集計・振り返り仕様',
    specs: [
      {
        label: '鑑賞日不明データの厳密除外',
        detail: 'watched_date が空欄または 1900-01-01 の作品を年別統計から除外'
      },
      {
        label: '年間ベスト Top 5 / Top 10',
        detail: 'year_best_rank に基づく年間ランキング編成'
      },
      {
        label: 'AI 鑑賞プロファイル',
        detail: 'settings_cache を活用した鑑賞傾向サマリ'
      }
    ]
  }
};

interface EditorialPlaceholderProps {
  tabId: Exclude<NavTabId, 'settings'>;
  settings: ConnectionSettings;
  onOpenSettings: () => void;
  onEnableDemoMode: () => void;
}

export function EditorialPlaceholder({
  tabId,
  settings,
  onOpenSettings,
  onEnableDemoMode
}: EditorialPlaceholderProps) {
  const blueprint = TAB_BLUEPRINTS[tabId];
  const isConfigured = Boolean(settings.gasUrl && settings.passcode);

  return (
    <section aria-labelledby={`heading-${tabId}`}>
      <header className="page-header">
        <div className="page-header__eyebrow">
          <span className="accent-dot" aria-hidden="true" />
          <span>{blueprint.eyebrow}</span>
        </div>
        <h1 id={`heading-${tabId}`} className="page-header__title">
          {blueprint.title}
        </h1>
        <p className="page-header__lead">{blueprint.lead}</p>
      </header>

      <article className="editorial-card">
        <div className="editorial-card__header">
          <h2 className="editorial-card__title">{blueprint.cardTitle}</h2>
          <span className="editorial-card__meta">{blueprint.phaseBadge}</span>
        </div>

        <p className="field-hint">
          現在は <strong>Step 0 (Foundation)</strong> の基盤シェルが稼働しています。GAS Web API・4シート構成・レガシー移行・デザイントークンの準備が完了しており、次ステップでこの画面に実データ UI が接続されます。
        </p>

        <ul className="spec-list">
          {blueprint.specs.map((item) => (
            <li key={item.label} className="spec-list__item">
              <span className="spec-list__label">{item.label}</span>
              <span className="spec-list__detail">{item.detail}</span>
            </li>
          ))}
        </ul>

        {!isConfigured && !settings.demoMode && (
          <div className="placeholder-actions">
            <button
              id={`btn-goto-settings-${tabId}`}
              type="button"
              className="btn btn--primary"
              onClick={onOpenSettings}
            >
              GAS 接続を設定する
            </button>
            <button
              id={`btn-enable-demo-${tabId}`}
              type="button"
              className="btn btn--secondary"
              onClick={onEnableDemoMode}
            >
              Demo モードで試す
            </button>
          </div>
        )}
      </article>
    </section>
  );
}
