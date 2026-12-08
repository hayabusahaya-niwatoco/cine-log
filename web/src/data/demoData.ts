import type {
  AiDismissedItem,
  AiRecommendationItem,
  AiRecommendationsCache,
  AiViewingProfile,
  Movie,
  SettingsCacheItem,
  StreamingJpInfo,
  TmdbMovieDetail,
  TmdbSearchCandidate,
  TonightPickRecommendation,
  WatchlistItem
} from '../types/models';
import { isUnknownWatchedDate, parseStreamingJpJson } from '../types/models';
import { extractWatchedYear, normalizeTitleKey } from '../utils/urlSafety';

export const DEMO_MOVIES_SEED: Movie[] = [
  {
    id: 'demo-inbox-001',
    status: 'inbox',
    source: 'gmail',
    gmail_message_id: 'demo-gmail-msg-1001',
    title: '教皇選挙',
    original_title: 'Conclave',
    tmdb_id: '974576',
    poster_url: '',
    svg_poster_file_id: '',
    release_date: '2025-03-20',
    director: 'エドワード・ベルガー',
    cast: 'レイフ・ファインズ、スタンリー・トゥッチ、ジョン・リスゴー',
    genres: 'スリラー,ドラマ',
    runtime_min: '120',
    watched_date: '2026-12-05',
    rating: '',
    one_liner: '',
    memo: '',
    watch_method: '映画館',
    venue_or_service: 'TOHOシネマズ日比谷',
    format_tags: '字幕',
    mood_tags: '',
    year_best_rank: '',
    created_at: '2026-12-05T11:20:00.000Z',
    updated_at: '2026-12-05T11:20:00.000Z'
  },
  {
    id: 'demo-inbox-002',
    status: 'inbox',
    source: 'gmail',
    gmail_message_id: 'demo-gmail-msg-1002',
    title: 'サブスタンス',
    original_title: 'The Substance',
    tmdb_id: '933260',
    poster_url: '',
    svg_poster_file_id: '',
    release_date: '2025-05-16',
    director: 'コラリー・ファルジャ',
    cast: 'デミ・ムーア、マーガレット・クアリー',
    genres: 'ホラー,SF',
    runtime_min: '141',
    watched_date: '2026-12-02',
    rating: '',
    one_liner: '',
    memo: '',
    watch_method: '映画館',
    venue_or_service: 'グランドシネマサンシャイン池袋',
    format_tags: 'IMAX,字幕',
    mood_tags: '',
    year_best_rank: '',
    created_at: '2026-12-02T13:05:00.000Z',
    updated_at: '2026-12-02T13:05:00.000Z'
  },
  {
    id: 'demo-mov-001',
    status: 'logged',
    source: 'manual',
    gmail_message_id: '',
    title: 'デューン 砂の惑星 PART2',
    original_title: 'Dune: Part Two',
    tmdb_id: '693134',
    poster_url: 'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    svg_poster_file_id: 'demo-svg-dune-001',
    release_date: '2024-03-15',
    director: 'ドゥニ・ヴィルヌーヴ',
    cast: 'ティモシー・シャラメ、ゼンデイヤ、レベッカ・ファーガソン',
    genres: 'SF,アドベンチャー',
    runtime_min: '166',
    watched_date: '2026-11-16',
    rating: '5',
    one_liner: '砂虫ライドの低音と砂塵の粒子だけで、劇場という空間の存在意義を証明する166分。',
    memo: '再上映のフルサイズ IMAX にて鑑賞。静寂から一気に身体を揺さぶるハンス・ジマーの音響設計が凄まじい。\nポールが救世主へと変貌していく後半の冷徹な視線と、チャニの孤立した表情の対比が最後まで焼き付く。',
    watch_method: '映画館',
    venue_or_service: 'グランドシネマサンシャイン池袋',
    format_tags: 'IMAX,字幕',
    mood_tags: '圧倒的没入,音響体験',
    year_best_rank: '1',
    created_at: '2026-11-16T14:20:00.000Z',
    updated_at: '2026-11-16T14:20:00.000Z'
  },
  {
    id: 'demo-mov-002',
    status: 'logged',
    source: 'manual',
    gmail_message_id: '',
    title: 'オッペンハイマー',
    original_title: 'Oppenheimer',
    tmdb_id: '872585',
    poster_url: 'https://image.tmdb.org/t/p/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg',
    svg_poster_file_id: '',
    release_date: '2024-03-29',
    director: 'クリストファー・ノーラン',
    cast: 'キリアン・マーフィー、エミリー・ブラント、マット・デイモン',
    genres: 'ドラマ,歴史',
    runtime_min: '180',
    watched_date: '2026-09-08',
    rating: '5',
    one_liner: '',
    memo: 'トリニティ実験の閃光から轟音が届くまでの長い無音が、そのまま取り返しのつかない歴史の断絶として胸に迫る。カラー（主観）とモノクロ（客観）の交錯が単なる形式実験ではなく、個人の悔恨と政治的記録の摩擦として機能していた。\n※以下ネタバレメモ：終盤、アインシュタインとの池のほとりでの短い会話が回収される瞬間、連鎖反応が物理現象ではなく人間の猜疑心そのものだったことが静かに突きつけられる。体育館での演説シーンで足踏みと歓声が遠のき、視界が白く焼き切れる演出は何度思い返しても戦慄する。3時間が一瞬の張り詰めた弦のように過ぎた。',
    watch_method: '映画館',
    venue_or_service: '109シネマズプレミアム新宿',
    format_tags: '35mm,字幕',
    mood_tags: '緊迫感,余韻が重い',
    year_best_rank: '2',
    created_at: '2026-09-08T13:00:00.000Z',
    updated_at: '2026-09-08T13:00:00.000Z'
  },
  {
    id: 'demo-mov-003',
    status: 'logged',
    source: 'manual',
    gmail_message_id: '',
    title: '夜明けのすべて',
    original_title: '夜明けのすべて',
    tmdb_id: '1084736',
    poster_url: 'https://image.tmdb.org/t/p/w500/vW83995n2k8qD7Y93w1W2f7m2e.jpg',
    svg_poster_file_id: '',
    release_date: '2024-02-09',
    director: '三宅唱',
    cast: '松村北斗、上白石萌音、渋川清彦',
    genres: 'ドラマ',
    runtime_min: '119',
    watched_date: '2026-05-24',
    rating: '4',
    one_liner: '恋愛でも救済でもなく、ただ同じ街の空気を分け合う距離感の優しさ。',
    memo: '16mmフィルムの柔らかな光と栗田科学のオフィスの生活音が心地よい。プラネタリウムの解説原稿を読む声のトーンが、夜の静けさそのものだった。',
    watch_method: '配信',
    venue_or_service: 'U-NEXT',
    format_tags: '',
    mood_tags: '静かな肯定,16mmの質感',
    year_best_rank: '3',
    created_at: '2026-05-24T15:10:00.000Z',
    updated_at: '2026-05-24T15:10:00.000Z'
  },
  {
    id: 'demo-mov-005',
    status: 'logged',
    source: 'manual',
    gmail_message_id: '',
    title: 'PERFECT DAYS',
    original_title: 'Perfect Days',
    tmdb_id: '976893',
    poster_url: '',
    svg_poster_file_id: 'demo-svg-perfect-days-001',
    release_date: '2023-12-22',
    director: 'ヴィム・ヴェンダース',
    cast: '役所広司、柄本時生、中野有紗',
    genres: 'ドラマ',
    runtime_min: '124',
    watched_date: '2025-02-02',
    rating: '5',
    one_liner: '朝の箒の音とカセットテープ、木漏れ日の反復に宿る小さな祈り。',
    memo: 'スタンダードサイズの画面設計が平山の生活の規律とぴたりと重なる。ラストショットの長回しにすべてが集約されていた。',
    watch_method: '映画館',
    venue_or_service: 'TOHOシネマズシャンテ',
    format_tags: '',
    mood_tags: '余韻,日常の美',
    year_best_rank: '1',
    created_at: '2025-02-02T11:30:00.000Z',
    updated_at: '2025-02-02T11:30:00.000Z'
  },
  {
    id: 'demo-mov-006',
    status: 'logged',
    source: 'manual',
    gmail_message_id: '',
    title: 'シビル・ウォー アメリカ最後の日',
    original_title: 'Civil War',
    tmdb_id: '929590',
    poster_url: 'https://image.tmdb.org/t/p/w500/sh7Rg8Er3tFcN9BpKIPOMvALgZd.jpg',
    svg_poster_file_id: '',
    release_date: '2024-10-04',
    director: 'アレックス・ガーランド',
    cast: 'キルステン・ダンスト、ケイリー・スピーニー、ワグネル・モウラ',
    genres: '戦争,アクション,ドラマ',
    runtime_min: '109',
    watched_date: '2025-06-19',
    rating: '3',
    one_liner: '政治的背景を削ぎ落とし、シャッター音と銃声の距離感だけに焦点を絞ったロードムービー。',
    memo: '音響の鋭さと一場面ごとの緊張感は見事だが、人物描写の抑制がやや図式的に感じられる瞬間もあった。',
    watch_method: '配信',
    venue_or_service: 'Prime Video',
    format_tags: '字幕',
    mood_tags: '緊張感',
    year_best_rank: '',
    created_at: '2025-06-19T14:00:00.000Z',
    updated_at: '2025-06-19T14:00:00.000Z'
  },
  {
    id: 'demo-mov-007',
    status: 'logged',
    source: 'manual',
    gmail_message_id: '',
    title: '深夜の試作SFアーカイブ',
    original_title: 'Midnight Prototype',
    tmdb_id: '',
    poster_url: '',
    svg_poster_file_id: '',
    release_date: '2021',
    director: 'アラン・スミシー',
    cast: 'ジョン・ドウ',
    genres: 'SF,スリラー',
    runtime_min: '94',
    watched_date: '2024-08-11',
    rating: '2',
    one_liner: 'ワンアイデアの密室設定は面白いが、中盤以降の展開が惜しい小品。',
    memo: 'ポスター未登録作品のタイポグラフィ代替表示確認用エントリ。美術セットのミニマルさは悪くなかったが脚本の詰めが甘い。',
    watch_method: '配信',
    venue_or_service: 'Netflix',
    format_tags: '吹替',
    mood_tags: 'B級SF',
    year_best_rank: '',
    created_at: '2024-08-11T16:00:00.000Z',
    updated_at: '2024-08-11T16:00:00.000Z'
  },
  {
    id: 'demo-mov-008',
    status: 'logged',
    source: 'migrated',
    gmail_message_id: '',
    title: '異端の実験映画集 Vol.1',
    original_title: 'Experimental Reel Vol.1',
    tmdb_id: '',
    poster_url: '',
    svg_poster_file_id: '',
    release_date: '1998/11/14',
    director: '佐藤信介',
    cast: '',
    genres: '実験映画',
    runtime_min: '78',
    watched_date: '2024-04-03',
    rating: '1',
    one_liner: '断片的なノイズ映像が続き、最後まで波長が合わなかった1本。',
    memo: '旧メディア整理時に再見。資料的価値はあるものの鑑賞体験としては厳しかった。',
    watch_method: 'その他',
    venue_or_service: 'BD/DVD',
    format_tags: '',
    mood_tags: '難解',
    year_best_rank: '',
    created_at: '2024-04-03T10:00:00.000Z',
    updated_at: '2024-04-03T10:00:00.000Z'
  },
  {
    id: 'demo-mov-009',
    status: 'logged',
    source: 'migrated',
    gmail_message_id: '',
    title: '東京物語',
    original_title: '東京物語',
    tmdb_id: '18148',
    poster_url: 'https://image.tmdb.org/t/p/w500/g2YbTYKpY7N2y2k7wX9A5R7kK2F.jpg',
    svg_poster_file_id: '',
    release_date: '1953-11-03',
    director: '小津安二郎',
    cast: '笠智衆、東山千栄子、原節子',
    genres: 'ドラマ',
    runtime_min: '136',
    watched_date: '1900-01-01',
    rating: '4',
    one_liner: '学生時代に名画座で観た記憶。ローアングルの畳の視線と尾道の海風が今も残っている。',
    memo: '旧スプレッドシートからの移行データ想定（鑑賞日 1900-01-01 ＝ 日付不明）。年別アーカイブや今年の鑑賞本数母数からは自動的に除外される。',
    watch_method: '映画館',
    venue_or_service: '早稲田松竹',
    format_tags: '35mm',
    mood_tags: '古典,記憶の一本',
    year_best_rank: '',
    created_at: '2024-01-10T09:00:00.000Z',
    updated_at: '2024-01-10T09:00:00.000Z'
  }
];

export const DEMO_WATCHLIST_SEED: WatchlistItem[] = [
  {
    id: 'demo-wl-001',
    added_date: '2026-11-28',
    title: 'ブルータリスト',
    original_title: 'The Brutalist',
    tmdb_id: '549509',
    poster_url: 'https://image.tmdb.org/t/p/w500/vP7Yd6couiAaw9jgMd5cjMRj3hQ.jpg',
    release_date: '2025-02-21',
    director: 'ブラディ・コーベット',
    cast: 'エイドリアン・ブロディ、フェリシティ・ジョーンズ、ガイ・ピアース',
    genres: 'ドラマ',
    runtime_min: '215',
    mood_tags: '建築,重厚な人間ドラマ',
    priority: 'high',
    planned_format: '映画館',
    note: 'インターミッション込み215分。時間に余裕のある休日に大きなスクリーンで観たい。',
    streaming_jp_json: '',
    streaming_checked_at: '',
    created_at: '2026-11-28T10:00:00.000Z',
    updated_at: '2026-11-28T10:00:00.000Z'
  },
  {
    id: 'demo-wl-002',
    added_date: '2026-11-12',
    title: 'アノーラ',
    original_title: 'Anora',
    tmdb_id: '1064213',
    poster_url: 'https://image.tmdb.org/t/p/w500/7MrgIUeq0DD2iF7GR6wqJfYZNeC.jpg',
    release_date: '2025-02-28',
    director: 'ショーン・ベイカー',
    cast: 'マイキー・マディソン、マーク・エイデルシュテイン、ユーリー・ボリソフ',
    genres: 'ドラマ,コメディ',
    runtime_min: '139',
    mood_tags: '疾走感,余韻',
    priority: 'high',
    planned_format: '配信待ち',
    note: '劇場公開を見逃してしまったため見放題配信開始を待機中。ショーン・ベイカー監督の新境地。',
    streaming_jp_json: '',
    streaming_checked_at: '',
    created_at: '2026-11-12T08:30:00.000Z',
    updated_at: '2026-11-12T08:30:00.000Z'
  },
  {
    id: 'demo-wl-003',
    added_date: '2026-10-05',
    title: 'パスト ライブス／再会',
    original_title: 'Past Lives',
    tmdb_id: '666277',
    poster_url: 'https://image.tmdb.org/t/p/w500/k3waqVXSnvCZWfJYNtdamTgTtTA.jpg',
    release_date: '2024-04-05',
    director: 'セリーヌ・ソン',
    cast: 'グレタ・リー、ユ・テオ、ジョン・マガロ',
    genres: 'ドラマ,ロマンス',
    runtime_min: '106',
    mood_tags: '静かな夜,対話',
    priority: 'medium',
    planned_format: '配信',
    note: '106分と観やすい尺なので、金曜の夜に自宅でじっくり観る予定。',
    streaming_jp_json: JSON.stringify({
      checked_at: '2026-12-04T12:30:00.000Z',
      flatrate: ['Prime Video', 'U-NEXT'],
      rent: ['Apple TV'],
      buy: ['Apple TV'],
      note: 'Prime Video・U-NEXTで見放題配信中。',
      sources: [
        {
          title: 'TMDb Watch Providers (JP)',
          url: 'https://www.themoviedb.org/movie/666277/watch?locale=JP'
        }
      ]
    }),
    streaming_checked_at: '2026-12-04T12:30:00.000Z',
    created_at: '2026-10-05T14:15:00.000Z',
    updated_at: '2026-12-04T12:30:00.000Z'
  },
  {
    id: 'demo-wl-004',
    added_date: '2026-09-19',
    title: '関心領域',
    original_title: 'The Zone of Interest',
    tmdb_id: '467244',
    poster_url: 'https://image.tmdb.org/t/p/w500/hUu9zyZmDd8VZegKi1iK1Vk0RYS.jpg',
    release_date: '2024-05-24',
    director: 'ジョナサン・グレイザー',
    cast: 'クリスティアン・フリーデル、ザンドラ・ヒュラー',
    genres: '歴史,ドラマ,戦争',
    runtime_min: '105',
    mood_tags: '音響設計,問題作',
    priority: 'medium',
    planned_format: '配信',
    note: 'ヘッドホン環境を整えてジョニー・バーンの音響設計に集中して観たい作品。',
    streaming_jp_json: JSON.stringify({
      checked_at: '2026-12-05T09:15:00.000Z',
      flatrate: ['Netflix'],
      rent: ['Prime Video', 'Apple TV'],
      buy: ['Prime Video'],
      note: 'Netflixで見放題配信中。Prime Videoでレンタル可。',
      sources: [
        {
          title: 'TMDb Watch Providers (JP)',
          url: 'https://www.themoviedb.org/movie/467244/watch?locale=JP'
        }
      ]
    }),
    streaming_checked_at: '2026-12-05T09:15:00.000Z',
    created_at: '2026-09-19T09:45:00.000Z',
    updated_at: '2026-12-05T09:15:00.000Z'
  },
  {
    id: 'demo-wl-005',
    added_date: '2026-07-02',
    title: '枯れ葉',
    original_title: 'Kuolleet lehdet',
    tmdb_id: '986280',
    poster_url: 'https://image.tmdb.org/t/p/w500/ca7f23l5A0H2vS6P2O8xO9xG5u7.jpg',
    release_date: '2023-12-15',
    director: 'アキ・カウリスマキ',
    cast: 'アルマ・ポウスティ、ユッシ・ヴァタネン',
    genres: 'コメディ,ドラマ,ロマンス',
    runtime_min: '81',
    mood_tags: 'オフビート,北欧,静かな夜',
    priority: 'low',
    planned_format: '配信待ち',
    note: '冬の寒い日にホットコーヒーを淹れて観たい81分。',
    streaming_jp_json: JSON.stringify({
      checked_at: '2026-12-03T14:00:00.000Z',
      flatrate: ['U-NEXT'],
      rent: ['Prime Video', 'Apple TV'],
      buy: [],
      note: 'U-NEXTで見放題配信中。81分でサクッと観られる1本。',
      sources: [
        {
          title: 'TMDb Watch Providers (JP)',
          url: 'https://www.themoviedb.org/movie/986280/watch?locale=JP'
        }
      ]
    }),
    streaming_checked_at: '2026-12-03T14:00:00.000Z',
    created_at: '2026-07-02T11:20:00.000Z',
    updated_at: '2026-12-03T14:00:00.000Z'
  }
];

export const DEMO_TMDB_CATALOG: TmdbMovieDetail[] = [
  {
    tmdb_id: '1029955',
    title: '怪物',
    original_title: '怪物',
    release_date: '2023-06-02',
    poster_url: 'https://image.tmdb.org/t/p/w500/c5M8uX9b7r9i4V7v5V8x1Z2A3B4.jpg',
    director: '是枝裕和',
    cast: '安藤サクラ、永山瑛太、黒川想矢',
    genres: 'ドラマ,ミステリー',
    runtime_min: '126',
    overview: '大きな湖のある郊外の町。息子を愛するシングルマザー、生徒思いの学校教師、そして無邪気な子供たち。よくある子供同士のケンカに見えた出来事が、次第に社会やメディアを巻き込んでいく。'
  },
  {
    tmdb_id: '1142162',
    title: 'ルックバック',
    original_title: 'ルックバック',
    release_date: '2024-06-28',
    poster_url: 'https://image.tmdb.org/t/p/w500/8xV47NDrjdZDpkVcCFqkdHa3T0C.jpg',
    director: '押山清高',
    cast: '河合優実、吉田美月喜',
    genres: 'アニメーション,ドラマ',
    runtime_min: '58',
    overview: '学年新聞で4コマ漫画を連載している小学4年生の藤野と、不登校の同級生・京本。漫画へのひたむきな情熱が二人を結びつけていく。'
  },
  {
    tmdb_id: '1059345',
    title: '悪は存在しない',
    original_title: '悪は存在しない',
    release_date: '2024-04-26',
    poster_url: '',
    director: '濱口竜介',
    cast: '大美賀均、西川玲、小坂竜士',
    genres: 'ドラマ',
    runtime_min: '106',
    overview: '自然豊かな高原の町に持ち上がったグランピング場建設計画。住民説明会をきっかけに、町の静かな均衡が少しずつ揺らぎ始める。'
  },
  {
    tmdb_id: '937746',
    title: 'ロボット・ドリームズ',
    original_title: 'Robot Dreams',
    release_date: '2024-11-08',
    poster_url: 'https://image.tmdb.org/t/p/w500/vSzOobYVu16MogSALNg1bjTaGc.jpg',
    director: 'パブロ・ベルヘル',
    cast: 'イヴァン・ラバンダ、アルベルト・トリル・セグラ',
    genres: 'アニメーション,ドラマ,音楽',
    runtime_min: '102',
    overview: '1980年代のニューヨーク。ひとりぼっちのドッグが通販で組み立てたロボットと過ごしたかけがえのない夏と、思いがけない別れを描くセリフなしのアニメーション。'
  },
  {
    tmdb_id: '792307',
    title: '哀れなるものたち',
    original_title: 'Poor Things',
    release_date: '2024-01-26',
    poster_url: 'https://image.tmdb.org/t/p/w500/kCGlIMHnOm8JPXq3rXM6c5wMxcT.jpg',
    director: 'ヨルゴス・ランティモス',
    cast: 'エマ・ストーン、マーク・ラファロ、ウィレム・デフォー',
    genres: 'SF,ロマンス,コメディ',
    runtime_min: '141',
    overview: '風変わりな天才外科医によって蘇生された若き女性ベラが、未知の世界への渇望に導かれて大陸横断の冒険へと旅立つ。'
  },
  {
    tmdb_id: '758866',
    title: 'ドライブ・マイ・カー',
    original_title: 'ドライブ・マイ・カー',
    release_date: '2021-08-20',
    poster_url: 'https://image.tmdb.org/t/p/w500/xl5f4O9v7mR9Z9G1q2Y3W4X5Z6.jpg',
    director: '濱口竜介',
    cast: '西島秀俊、三浦透子、岡田将生',
    genres: 'ドラマ',
    runtime_min: '179',
    overview: '妻を亡くした舞台俳優兼演出家の家福は、広島の演劇祭で寡黙な専属ドライバーのみさきと出会い、喪失と向き合っていく。'
  },
  {
    tmdb_id: '549509',
    title: 'ブルータリスト',
    original_title: 'The Brutalist',
    release_date: '2025-02-21',
    poster_url: 'https://image.tmdb.org/t/p/w500/vP7Yd6couiAaw9jgMd5cjMRj3hQ.jpg',
    director: 'ブラディ・コーベット',
    cast: 'エイドリアン・ブロディ、フェリシティ・ジョーンズ、ガイ・ピアース',
    genres: 'ドラマ',
    runtime_min: '215',
    overview: '第二次世界大戦を生き延びてアメリカへ渡った建築家ラースロー・トートが、謎めいた実業家との出会いによって巨大な建築プロジェクトに身を投じる30年の叙事詩。'
  },
  {
    tmdb_id: '1064213',
    title: 'アノーラ',
    original_title: 'Anora',
    release_date: '2025-02-28',
    poster_url: 'https://image.tmdb.org/t/p/w500/7MrgIUeq0DD2iF7GR6wqJfYZNeC.jpg',
    director: 'ショーン・ベイカー',
    cast: 'マイキー・マディソン、マーク・エイデルシュテイン、ユーリー・ボリソフ',
    genres: 'ドラマ,コメディ',
    runtime_min: '139',
    overview: 'ブルックリンで働くアノーラがロシア新興財閥の御曹司と電撃結婚したことから巻き起こる、騒々しくも切ない真冬の逃避行。'
  },
  {
    tmdb_id: '933260',
    title: 'サブスタンス',
    original_title: 'The Substance',
    release_date: '2025-05-16',
    poster_url: 'https://image.tmdb.org/t/p/w500/lqoMzCcZYEFK729d6qzt349fB4o.jpg',
    director: 'コラリー・ファルジャ',
    cast: 'デミ・ムーア、マーガレット・クアリー、デニス・クエイド',
    genres: 'ホラー,SF,ドラマ',
    runtime_min: '141',
    overview: 'かつての栄光を失いつつある元トップ女優が、細胞分裂によって「より若く美しいもう一人の自分」を生み出す再生医療に手を伸ばす。'
  },
  {
    tmdb_id: '693134',
    title: 'デューン 砂の惑星 PART2',
    original_title: 'Dune: Part Two',
    release_date: '2024-03-15',
    poster_url: 'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    director: 'ドゥニ・ヴィルヌーヴ',
    cast: 'ティモシー・シャラメ、ゼンデイヤ、レベッカ・ファーガソン',
    genres: 'SF,アドベンチャー',
    runtime_min: '166',
    overview: '砂の惑星アラキスでフレメンと合流したポール・アトレイデスが、一族を滅ぼした陰謀への復讐と全宇宙の運命の狭間で決断を迫られる。'
  }
];

function toCandidate(detail: TmdbMovieDetail): TmdbSearchCandidate {
  return {
    tmdb_id: detail.tmdb_id,
    title: detail.title,
    original_title: detail.original_title,
    release_date: detail.release_date,
    poster_url: detail.poster_url,
    overview: detail.overview
  };
}

/**
 * Searches the local Demo TMDb catalog with realistic partial matching,
 * plus a synthesized candidate when an arbitrary title is queried in Demo Mode.
 */
export function searchDemoTmdbCatalog(
  query: string,
  year?: string
): TmdbSearchCandidate[] {
  const normalizedQuery = query.trim().toLowerCase();
  const normalizedYear = (year ?? '').trim();

  if (!normalizedQuery) {
    return [];
  }

  let matched = DEMO_TMDB_CATALOG.filter((item) => {
    const inTitle = item.title.toLowerCase().includes(normalizedQuery);
    const inOrig = item.original_title.toLowerCase().includes(normalizedQuery);
    const inDirector = item.director.toLowerCase().includes(normalizedQuery);
    const yearOk = normalizedYear
      ? item.release_date.startsWith(normalizedYear)
      : true;
    return (inTitle || inOrig || inDirector) && yearOk;
  });

  if (matched.length > 0) {
    return matched.slice(0, 8).map(toCandidate);
  }

  // Synthesize a testable candidate for arbitrary Demo Mode search inputs
  const fallbackYear = normalizedYear || '2025';
  const syntheticId = `999${Math.abs(hashString(normalizedQuery) % 9000 + 1000)}`;
  const syntheticCandidate: TmdbSearchCandidate = {
    tmdb_id: syntheticId,
    title: query.trim(),
    original_title: query.trim(),
    release_date: `${fallbackYear}-01-01`,
    poster_url: '',
    overview: `Demo モードで「${query.trim()}」を検索した際のモック候補です。選択すると詳細フィールドへ自動反映されます。`
  };

  return [
    syntheticCandidate,
    ...DEMO_TMDB_CATALOG.slice(0, 4).map(toCandidate)
  ];
}

export function getDemoTmdbCatalogDetail(
  tmdbId: string,
  fallbackTitle?: string
): TmdbMovieDetail {
  const found = DEMO_TMDB_CATALOG.find((item) => item.tmdb_id === tmdbId);
  if (found) {
    return { ...found };
  }

  return {
    tmdb_id: tmdbId,
    title: fallbackTitle || `Demo 作品 (${tmdbId})`,
    original_title: fallbackTitle || `Demo Title (${tmdbId})`,
    release_date: '2025-01-01',
    poster_url: '',
    director: 'デモ監督',
    cast: '出演者A、出演者B、出演者C',
    genres: 'ドラマ',
    runtime_min: '115',
    overview: 'Demo モードのモック作品詳細データです。各フィールドは手動で自由に編集できます。'
  };
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

/**
 * Additional mock Gmail theater ticket candidates returned when clicking `Gmail取込` in Demo Mode.
 * Deduplicated by `gmail_message_id` just like the real GAS backend.
 */
export function buildDemoGmailImportCandidates(nowIso: string): Movie[] {
  return [
    {
      id: 'demo-inbox-003',
      status: 'inbox',
      source: 'gmail',
      gmail_message_id: 'demo-gmail-msg-1003',
      title: '名もなき者／A COMPLETE UNKNOWN',
      original_title: 'A Complete Unknown',
      tmdb_id: '661539',
      poster_url: '',
      svg_poster_file_id: '',
      release_date: '2025-02-28',
      director: 'ジェームズ・マンゴールド',
      cast: 'ティモシー・シャラメ、エドワード・ノートン',
      genres: '音楽,ドラマ',
      runtime_min: '141',
      watched_date: '2026-12-06',
      rating: '',
      one_liner: '',
      memo: '',
      watch_method: '映画館',
      venue_or_service: '109シネマズプレミアム新宿',
      format_tags: 'Dolby Atmos,字幕',
      mood_tags: '',
      year_best_rank: '',
      created_at: nowIso,
      updated_at: nowIso
    }
  ];
}

/**
 * Generates realistic Japanese streaming availability results for Demo Mode `check_streaming`.
 */
export function buildDemoStreamingInfo(
  target: { title?: string; tmdb_id?: string },
  nowIso: string
): StreamingJpInfo {
  const title = (target.title ?? '').trim();
  const tmdbId = (target.tmdb_id ?? '').trim();
  const tmdbWatchUrl = tmdbId
    ? `https://www.themoviedb.org/movie/${encodeURIComponent(tmdbId)}/watch?locale=JP`
    : 'https://www.themoviedb.org/';

  if (title.includes('ブルータリスト')) {
    return {
      checked_at: nowIso,
      flatrate: [],
      rent: ['Prime Video', 'Apple TV', 'U-NEXT'],
      buy: ['Prime Video', 'Apple TV'],
      note: '見放題は未開始。Prime Video・Apple TV・U-NEXTでデジタルレンタル配信中。',
      sources: [
        { title: 'TMDb Watch Providers (JP)', url: tmdbWatchUrl },
        { title: 'JustWatch JP', url: 'https://www.justwatch.com/jp' }
      ]
    };
  }

  if (title.includes('アノーラ')) {
    return {
      checked_at: nowIso,
      flatrate: ['Prime Video'],
      rent: ['Apple TV', 'U-NEXT'],
      buy: ['Prime Video', 'Apple TV'],
      note: 'Prime Videoで見放題配信中。Apple TV・U-NEXTでもレンタル可。',
      sources: [
        { title: 'TMDb Watch Providers (JP)', url: tmdbWatchUrl },
        { title: 'JustWatch JP', url: 'https://www.justwatch.com/jp' }
      ]
    };
  }

  const hash = Math.abs(hashString(title || tmdbId || 'demo'));
  const presets: Array<{ flatrate: string[]; rent: string[]; note: string }> = [
    {
      flatrate: ['Prime Video', 'U-NEXT'],
      rent: ['Apple TV'],
      note: 'Prime Video・U-NEXTで見放題配信中。'
    },
    {
      flatrate: ['Netflix'],
      rent: ['Prime Video', 'Apple TV'],
      note: 'Netflixで見放題配信中。Prime Videoでレンタル可。'
    },
    {
      flatrate: ['Disney+'],
      rent: ['Prime Video'],
      note: 'Disney+で見放題配信中。'
    }
  ];
  const chosen = presets[hash % presets.length];

  return {
    checked_at: nowIso,
    flatrate: chosen.flatrate,
    rent: chosen.rent,
    buy: ['Apple TV'],
    note: chosen.note,
    sources: [{ title: 'TMDb Watch Providers (JP)', url: tmdbWatchUrl }]
  };
}

/**
 * Picks 1 movie from the filtered Watchlist candidates in Demo Mode with an editorial reason.
 */
export function pickDemoTonightMovie(
  candidates: WatchlistItem[],
  mood?: string
): TonightPickRecommendation {
  const moodQuery = (mood ?? '').trim().toLowerCase();

  const scored = candidates.map((item) => {
    let score = 0;
    const streaming = parseStreamingJpJson(item.streaming_jp_json);
    const flatrate = streaming?.flatrate ?? [];
    const runtime = Number.parseInt(item.runtime_min, 10);

    if (flatrate.length > 0) score += 4;
    if (item.priority === 'high') score += 3;
    else if (item.priority === 'medium') score += 2;
    else if (item.priority === 'low') score += 1;

    if (!Number.isNaN(runtime) && runtime > 0 && runtime <= 115) {
      score += 2;
    }

    if (moodQuery) {
      const hay = `${item.title} ${item.mood_tags} ${item.genres} ${item.note}`.toLowerCase();
      const tokens = moodQuery.split(/[\s、,・]+/).filter(Boolean);
      for (const tok of tokens) {
        if (hay.includes(tok)) {
          score += 5;
        }
      }
    }

    return { item, score, flatrate, runtime };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  const { item, flatrate, runtime } = best;

  const tags: string[] = [];
  if (!Number.isNaN(runtime) && runtime > 0) {
    tags.push(`${runtime}分`);
  }
  if (flatrate.length > 0) {
    tags.push(`${flatrate[0]} 見放題`);
  } else if (item.planned_format) {
    tags.push(item.planned_format);
  }
  const firstMood = item.mood_tags
    .split(/[,、]/)
    .map((t) => t.trim())
    .find(Boolean);
  if (firstMood) {
    tags.push(`#${firstMood}`);
  }

  const streamSentence =
    flatrate.length > 0
      ? `${flatrate.join('・')}ですぐに再生でき、`
      : 'ストックの中でも注目度が高く、';
  const runtimeSentence =
    !Number.isNaN(runtime) && runtime > 0
      ? `上映時間${runtime}分で`
      : '';
  const moodSentence = moodQuery
    ? `「${mood?.trim()}」という今夜の気分にも自然と寄り添う1本です。`
    : '夜の静かな時間にじっくり浸る1本としておすすめです。';

  return {
    watchlist_id: item.id,
    title: item.title,
    reason: `${streamSentence}${runtimeSentence}${moodSentence}${
      item.note ? `（メモ: ${item.note.slice(0, 48)}${item.note.length > 48 ? '…' : ''}）` : ''
    }`,
    highlight_tags: tags.slice(0, 4)
  };
}

// ============================================================================
// Step 3 Demo Fixtures: AI Recommendations, Dismissed History & Viewing Profile
// ============================================================================

export const DEMO_AI_DISMISSED_SEED: AiDismissedItem[] = [
  {
    id: 'demo-dismissed-001',
    tmdb_id: '577922',
    title: 'TENET テネット',
    reason: 'already_watched',
    dismissed_at: '2026-11-20T12:15:00.000Z'
  },
  {
    id: 'demo-dismissed-002',
    tmdb_id: '27205',
    title: 'インセプション',
    reason: 'not_interested',
    dismissed_at: '2026-11-28T14:40:00.000Z'
  }
];

export const DEMO_AI_RECOMMENDATIONS_SEED: AiRecommendationItem[] = [
  {
    title: 'メッセージ',
    original_title: 'Arrival',
    release_year: '2016',
    director: 'ドゥニ・ヴィルヌーヴ',
    reason:
      '言語学の静かな解読プロセスを通じて、時間と喪失の受け入れ方を描き切るSFの傑作。巨大な飛行体の静謐な威圧感とヨハン・ヨハンソンの音響設計が、深い余韻を残します。',
    match_tags: ['静かなSF', '音響設計', '時間と記憶'],
    similar_to: 'デューン 砂の惑星 PART2'
  },
  {
    title: 'アフター・ヤン',
    original_title: 'After Yang',
    release_year: '2022',
    director: 'コゴナダ',
    reason:
      '故障したアンドロイドの記憶の断片を辿る96分の静かな近未来ドラマ。過度な演出を排した建築的なフレーミングと坂本龍一のテーマ曲が、日常の微細な光を再発見させてくれます。',
    match_tags: ['96分', '静かなSF', 'ミニマル美学'],
    similar_to: 'PERFECT DAYS'
  },
  {
    title: 'ファースト・マン',
    original_title: 'First Man',
    release_year: '2018',
    director: 'デイミアン・チャゼル',
    reason:
      'アポロ11号の偉業を英雄譚ではなく、軋む金属音と密室の閉塞感、そして個人的な喪失の物語として切り取った作品。IMAX的スケールと親密な16mmの質感が同居します。',
    match_tags: ['音響体験', 'フィルム質感', '歴史ドラマ'],
    similar_to: 'オッペンハイマー'
  },
  {
    title: 'コロンバス',
    original_title: 'Columbus',
    release_year: '2017',
    director: 'コゴナダ',
    reason:
      'モダニズム建築が点在する静かな地方都市で、立ち止まった二人が言葉を交わす104分。誰かを無理に変えようとしない優しい距離感が、『夜明けのすべて』の空気感と響き合います。',
    match_tags: ['建築美', '静かな対話', '余韻'],
    similar_to: '夜明けのすべて'
  }
];

const DEMO_AI_RECOMMENDATIONS_POOL: AiRecommendationItem[] = [
  ...DEMO_AI_RECOMMENDATIONS_SEED,
  {
    title: 'ブレードランナー 2049',
    original_title: 'Blade Runner 2049',
    release_year: '2017',
    director: 'ドゥニ・ヴィルヌーヴ',
    reason:
      'ロジャー・ディーキンスの圧倒的な光と霧の画面設計、身体を震わせる重低音が織りなす孤高のSFノワール。記憶の真贋をめぐる静かな問いが胸に残ります。',
    match_tags: ['映像美', '圧倒的没入', 'SFノワール'],
    similar_to: 'デューン 砂の惑星 PART2'
  },
  {
    title: 'アフターサン',
    original_title: 'Aftersun',
    release_year: '2022',
    director: 'シャーロット・ウェルズ',
    reason:
      'MiniDVカメラの映像を通して、20年前の父との夏休みを振り返る101分。言葉にならない気配と光の粒子だけで観る者の記憶を呼び覚ます、忘れがたい余韻の1本です。',
    match_tags: ['101分', '記憶と光', '余韻が深い'],
    similar_to: '夜明けのすべて'
  },
  {
    title: 'ドライブ・マイ・カー',
    original_title: 'ドライブ・マイ・カー',
    release_year: '2021',
    director: '濱口竜介',
    reason:
      '赤いサーブの車内で交わされる静かな対話と多言語演劇の稽古を通じて、喪失の痛みがゆっくりと言葉へと変わっていく179分。観終わった後に長い沈黙を味わいたくなります。',
    match_tags: ['対話劇', '喪失と再生', '静謐'],
    similar_to: 'PERFECT DAYS'
  },
  {
    title: 'TAR／ター',
    original_title: 'TÁR',
    release_year: '2022',
    director: 'トッド・フィールド',
    reason:
      '世界的指揮者の完璧に統制された日常が、微かな不協和音から徐々に軋み始める心理劇。研ぎ澄まされた音響設計とケイト・ブランシェットの圧倒的な存在感が張り詰めます。',
    match_tags: ['緊張感', '音響設計', '作家性'],
    similar_to: 'オッペンハイマー'
  },
  {
    title: 'インサイド・ルーウィン・デイヴィス 名もなき男の歌',
    original_title: 'Inside Llewyn Davis',
    release_year: '2013',
    director: 'ジョエル・コーエン、イーサン・コーエン',
    reason:
      '1961年冬のニューヨーク、コートも持たずにギターと猫を抱えて彷徨うフォーク歌手の1週間。冷たい空気と温かな歌声の対比が、小津的な反復のリズムで胸に沁みます。',
    match_tags: ['104分', '音楽と日常', 'ビターな余韻'],
    similar_to: 'PERFECT DAYS'
  }
];

export const DEMO_AI_VIEWING_PROFILE_SEED: AiViewingProfile = {
  scope_year: 'all',
  headline: '「圧倒的な劇場音響」と「日常の静かな光」を往復する鑑賞眼',
  summary:
    'あなたの鑑賞ログには、IMAX や 35mm フィルムで身体ごと没入する壮大な叙事詩と、16mm の粒子や日常の反復に宿る静謐な人間ドラマという二つの軸が美しく共存しています。単なる筋書きの起伏よりも、音の設計・画面の規律・鑑賞後に長く残る余韻を深く味わう傾向が顕著です。',
  favorite_themes: ['音響と空間設計', '静かな余韻', '時間と記憶', 'フィルム質感', '人間観察'],
  style_tendency:
    '勝負作はグランドシネマサンシャインや名画座などの映画館（IMAX / 35mm）で体験を最大化し、配信では静かな夜にじっくり対話劇や日本映画を味わうメリハリのある鑑賞スタイルです。',
  blind_spot_suggestion:
    '現代の欧米作家・日本映画の充実度に対して、1970年代のヨーロッパ映画や台湾ニューシネマ（エドワード・ヤン、ホウ・シャオシェン等）の空間設計に触れると、今の好みと強く共鳴する新領域が開けそうです。',
  analyzed_at: '2026-12-04T13:10:00.000Z',
  movie_count: 7
};

export const DEMO_SETTINGS_CACHE_SEED: SettingsCacheItem[] = [
  {
    key: 'ai_last_recommendations',
    value_json: JSON.stringify({
      recommendations: DEMO_AI_RECOMMENDATIONS_SEED,
      generated_at: '2026-12-05T10:30:00.000Z',
      focus_prompt: ''
    } satisfies AiRecommendationsCache),
    updated_at: '2026-12-05T10:30:00.000Z'
  },
  {
    key: 'ai_viewing_profile',
    value_json: JSON.stringify(DEMO_AI_VIEWING_PROFILE_SEED),
    updated_at: DEMO_AI_VIEWING_PROFILE_SEED.analyzed_at
  }
];

/**
 * Generates deduplicated Demo Mode AI recommendations matching an optional focus prompt.
 */
export function buildDemoAiRecommendations(
  movies: Movie[],
  watchlist: WatchlistItem[],
  aiDismissed: AiDismissedItem[],
  focusPrompt?: string
): AiRecommendationItem[] {
  const excluded = new Set<string>();
  const addEx = (s: string) => {
    const k = normalizeTitleKey(s);
    if (k) excluded.add(k);
  };

  for (const m of movies) {
    addEx(m.title);
    addEx(m.original_title);
  }
  for (const w of watchlist) {
    addEx(w.title);
    addEx(w.original_title);
  }
  for (const d of aiDismissed) {
    addEx(d.title);
  }

  const promptTokens = (focusPrompt ?? '')
    .trim()
    .toLowerCase()
    .split(/[\s、,・/／]+/)
    .filter(Boolean);

  const eligible = DEMO_AI_RECOMMENDATIONS_POOL.filter((item) => {
    const tk = normalizeTitleKey(item.title);
    const ok = normalizeTitleKey(item.original_title);
    return !excluded.has(tk) && !(ok && excluded.has(ok));
  });

  if (promptTokens.length > 0) {
    eligible.sort((a, b) => {
      const scoreItem = (rec: AiRecommendationItem) => {
        const hay =
          `${rec.title} ${rec.original_title} ${rec.director} ${rec.reason} ${rec.match_tags.join(' ')}`.toLowerCase();
        let score = 0;
        for (const tok of promptTokens) {
          if (hay.includes(tok)) score += 3;
          if ((tok.includes('90') || tok.includes('短')) && hay.includes('96分')) score += 4;
          if (tok.includes('sf') && hay.includes('sf')) score += 4;
          if (tok.includes('静') && hay.includes('静')) score += 3;
        }
        return score;
      };
      return scoreItem(b) - scoreItem(a);
    });
  }

  return eligible.slice(0, 5).map((item) => ({
    ...item,
    match_tags: [...item.match_tags]
  }));
}

/**
 * Generates a realistic Demo Mode AI viewing profile for `'all'` or a specific 4-digit year.
 */
export function buildDemoAiViewingProfile(
  movies: Movie[],
  scopeYear: string,
  nowIso: string
): AiViewingProfile {
  const logged = movies.filter((m) => m.status === 'logged');
  const qualifying =
    scopeYear === 'all'
      ? logged
      : logged.filter(
          (m) => !isUnknownWatchedDate(m.watched_date) && extractWatchedYear(m.watched_date) === scopeYear
        );

  const movieCount = qualifying.length;
  const theaterCount = qualifying.filter((m) => m.watch_method.trim() === '映画館').length;
  const topTitle =
    qualifying
      .slice()
      .sort((a, b) => (Number.parseFloat(b.rating) || 0) - (Number.parseFloat(a.rating) || 0))[0]
      ?.title ?? '';

  if (scopeYear === 'all') {
    return {
      ...DEMO_AI_VIEWING_PROFILE_SEED,
      scope_year: 'all',
      analyzed_at: nowIso,
      movie_count: movieCount
    };
  }

  return {
    scope_year: scopeYear,
    headline:
      theaterCount >= Math.ceil(movieCount / 2)
        ? `${scopeYear}年は、スクリーンと音響に身を委ねた濃密な一年`
        : `${scopeYear}年は、静かな余韻と対話を丁寧に拾い集めた一年`,
    summary: `${scopeYear}年に記録した ${movieCount} 本の鑑賞ログ${
      topTitle ? `（特に『${topTitle}』など）` : ''
    }からは、作品の規模に関わらず「音と光の設計」と「観終えた後に残る手触り」を重視する一貫した審美眼が浮かび上がります。`,
    favorite_themes: ['音響と空間設計', '静かな余韻', '人間ドラマ', '映像の質感'],
    style_tendency: `映画館での鑑賞が ${theaterCount} 本 / 全 ${movieCount} 本。特別な一本を劇場環境でしっかり味わいつつ、日常のリズムに合わせて配信でも良質な作品を取り入れています。`,
    blind_spot_suggestion: `${scopeYear}年のラインナップに続いて、ドキュメンタリー作品やアジア圏のインディペンデント映画を数本挟むと、鑑賞の視点がさらに立体的に広がりそうです。`,
    analyzed_at: nowIso,
    movie_count: movieCount
  };
}

// ============================================================================
// Step 4 Demo Fixtures: Minimalist Swiss / Mid-Century Geometric SVG Posters
// ============================================================================

export const DEMO_SVG_POSTERS_SEED: Record<string, string> = {
  'demo-svg-dune-001': [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">',
    '<rect width="400" height="600" fill="#F3ECE1"/>',
    '<circle cx="200" cy="215" r="92" fill="#B45309"/>',
    '<circle cx="238" cy="186" r="24" fill="#F3ECE1"/>',
    '<circle cx="200" cy="215" r="134" fill="none" stroke="#1C1917" stroke-width="1.5" stroke-opacity="0.35"/>',
    '<line x1="56" y1="364" x2="344" y2="364" stroke="#1C1917" stroke-width="1.5"/>',
    '<path d="M0 436 Q130 374 252 426 T400 408 L400 600 L0 600 Z" fill="#1C1917"/>',
    '<path d="M0 492 Q178 442 400 508 L400 600 L0 600 Z" fill="#78350F" fill-opacity="0.72"/>',
    '<rect x="197" y="215" width="6" height="196" fill="#F3ECE1"/>',
    '</svg>'
  ].join(''),
  'demo-svg-perfect-days-001': [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">',
    '<rect width="400" height="600" fill="#F6F5F0"/>',
    '<rect x="52" y="64" width="296" height="392" fill="none" stroke="#1F2937" stroke-width="2"/>',
    '<line x1="200" y1="64" x2="200" y2="456" stroke="#1F2937" stroke-width="1.5"/>',
    '<line x1="52" y1="260" x2="348" y2="260" stroke="#1F2937" stroke-width="1.5"/>',
    '<circle cx="152" cy="196" r="64" fill="#2F5D50" fill-opacity="0.88"/>',
    '<circle cx="238" cy="236" r="46" fill="#84A98C" fill-opacity="0.78"/>',
    '<circle cx="258" cy="168" r="22" fill="#D97706"/>',
    '<circle cx="136" cy="316" r="30" fill="#84A98C" fill-opacity="0.55"/>',
    '<rect x="52" y="492" width="148" height="10" fill="#1F2937"/>',
    '<rect x="216" y="492" width="132" height="10" fill="#2F5D50"/>',
    '</svg>'
  ].join('')
};

/**
 * Generates a tasteful, clean mid-century / Swiss editorial geometric SVG poster in Demo Mode
 * (`viewBox="0 0 400 600"`, zero `<text>`, 2–4 restrained colors, <= 12 primitives).
 */
export function buildDemoGeometricSvgPoster(
  movie: Movie,
  motifPrompt?: string,
  salt = ''
): string {
  const seedText = `${movie.title}|${movie.director}|${movie.genres}|${motifPrompt ?? ''}|${salt}`;
  const hash = Math.abs(hashString(seedText));

  const palettes: Array<[string, string, string, string]> = [
    ['#F5F3EE', '#111827', '#B45309', '#9CA3AF'],
    ['#F4F6F8', '#0F172A', '#1D4ED8', '#64748B'],
    ['#F7F3ED', '#1C1917', '#991B1B', '#D6D3D1'],
    ['#F2F5F2', '#14532D', '#D97706', '#86EFAC'],
    ['#18181B', '#F8FAFC', '#D97706', '#52525B']
  ];

  const [bg, primary, accent, muted] = palettes[hash % palettes.length];
  const variant = (hash >> 3) % 4;

  if (variant === 0) {
    // Swiss Bauhaus Concentric Arcs & Horizon
    return [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">',
      `<rect width="400" height="600" fill="${bg}"/>`,
      `<circle cx="200" cy="240" r="118" fill="${primary}"/>`,
      `<circle cx="200" cy="240" r="58" fill="${accent}"/>`,
      `<rect x="64" y="392" width="272" height="12" fill="${primary}"/>`,
      `<rect x="64" y="424" width="168" height="6" fill="${muted}"/>`,
      `<line x1="200" y1="68" x2="200" y2="532" stroke="${bg}" stroke-width="2" stroke-opacity="0.7"/>`,
      '</svg>'
    ].join('');
  }

  if (variant === 1) {
    // Architectural Monolith & Split Sun
    return [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">',
      `<rect width="400" height="600" fill="${bg}"/>`,
      `<path d="M84 310 A116 116 0 0 1 316 310 Z" fill="${accent}"/>`,
      `<rect x="132" y="180" width="136" height="300" fill="${primary}"/>`,
      `<rect x="168" y="216" width="64" height="128" fill="${bg}"/>`,
      `<line x1="56" y1="480" x2="344" y2="480" stroke="${primary}" stroke-width="3"/>`,
      `<circle cx="200" cy="112" r="14" fill="${muted}"/>`,
      '</svg>'
    ].join('');
  }

  if (variant === 2) {
    // Geometric Prism & Orbit Lines
    return [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">',
      `<rect width="400" height="600" fill="${bg}"/>`,
      `<polygon points="200,96 324,380 76,380" fill="${primary}"/>`,
      `<polygon points="200,196 276,380 124,380" fill="${accent}"/>`,
      `<circle cx="200" cy="380" r="82" fill="none" stroke="${muted}" stroke-width="2"/>`,
      `<line x1="52" y1="496" x2="348" y2="496" stroke="${primary}" stroke-width="2"/>`,
      `<circle cx="200" cy="148" r="12" fill="${bg}"/>`,
      '</svg>'
    ].join('');
  }

  // Minimal Grid & Offset Spheres
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">',
    `<rect width="400" height="600" fill="${bg}"/>`,
    `<rect x="56" y="72" width="288" height="456" fill="none" stroke="${muted}" stroke-width="1.5"/>`,
    `<circle cx="164" cy="232" r="84" fill="${primary}"/>`,
    `<circle cx="244" cy="336" r="72" fill="${accent}" fill-opacity="0.9"/>`,
    `<line x1="56" y1="300" x2="344" y2="300" stroke="${bg}" stroke-width="3"/>`,
    `<rect x="84" y="456" width="232" height="8" fill="${primary}"/>`,
    '</svg>'
  ].join('');
}


