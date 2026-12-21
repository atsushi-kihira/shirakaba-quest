// =============================================================
// 専門分野（外部人脈に自由入力された言葉）を、大きなカテゴリーに分けたり、
// キーワードで「ぴったり」「近い分野」をさがしたりするための道具
//   ・専門分野は自由入力なので、言葉に含まれるキーワードで、カテゴリーを決める
//   ・どれにも当てはまらないものは「その他」にまとめる
//   ・検索は、あいまいな表記（全角・半角、ひらがな・カタカナ、大文字・小文字）の違いを吸収する
// =============================================================

export type SpecialtyCategory = {
  key: string;
  label: string;
  /** この言葉を含む専門分野は、このカテゴリーに入れる（表記ゆれは normalize で吸収する） */
  keywords: string[];
  /** 「コンサル」「経営」のように、業界を問わず付く言葉が多いカテゴリーは、業界名が優先されるよう軽くする */
  weight?: number;
};

export const SPECIALTY_CATEGORIES: SpecialtyCategory[] = [
  { key: "law-tax", label: "⚖️ 士業・法務・会計", keywords: [
    "弁護士", "司法書士", "行政書士", "税理士", "公認会計士", "会計", "社会保険労務士", "社労士", "弁理士", "土地家屋調査士", "海事代理士",
    "法務", "法律", "労務", "税務", "税金", "経理", "記帳", "相続", "遺言", "登記", "許認可", "知財", "知的財産", "特許", "商標", "監査", "補助金", "助成金", "士業", "契約",
  ] },
  { key: "realestate", label: "🏠 不動産・建築・住宅", keywords: [
    "不動産", "賃貸", "売買", "仲介", "建築", "建設", "設計", "工務店", "リフォーム", "リノベ", "住宅", "注文住宅", "内装", "外構", "土地", "マンション", "大工", "塗装",
    "電気工事", "解体", "設備", "測量", "インテリア", "エクステリア", "防水", "屋根", "左官", "空調", "水道", "上下水", "工事", "施工",
  ] },
  { key: "finance", label: "💴 金融・保険・資産", keywords: [
    "保険", "ファイナンシャル", "fp", "金融", "融資", "証券", "投資", "資産", "運用", "銀行", "信用金庫", "年金", "ローン", "リース", "クレジット", "決済", "ライフプラン", "財務",
  ] },
  { key: "it", label: "💻 IT・Web・システム", keywords: [
    "it", "web", "ウェブ", "システム", "アプリ", "ホームページ", "hp", "サイト", "ソフトウェア", "ソフト", "プログラ", "エンジニア", "dx", "ai", "クラウド", "セキュリティ",
    "ネットワーク", "seo", "ec", "開発", "サーバ", "データ", "デジタル", "ネット", "iot", "ロボット", "rpa", "saas", "wordpress", "ワードプレス", "パソコン", "pc", "通信", "情報",
  ] },
  { key: "marketing", label: "📣 広告・マーケティング・デザイン", keywords: [
    "広告", "マーケ", "販促", "pr", "広報", "ブランディング", "デザイン", "印刷", "映像", "動画", "写真", "撮影", "ロゴ", "チラシ", "イラスト", "クリエイティブ", "sns", "ライティング",
    "編集", "出版", "メディア", "ノベルティ", "看板", "サイン", "名刺", "集客", "プロモーション", "制作", "カメラ", "ビデオ", "翻訳", "通訳",
  ] },
  { key: "consulting", label: "📊 経営・コンサル・人事", weight: 0.5, keywords: [
    "コンサル", "経営", "人事", "採用", "人材", "組織", "戦略", "事業承継", "m&a", "業務改善", "起業", "創業", "開業", "経営者", "顧問", "アドバイザー", "秘書", "代行",
    "総務", "事務", "労働", "働き方", "ダイバーシティ", "管理", "改善", "再生", "支援", "企画", "ビジネス", "営業", "マネジメント", "リーダー",
  ] },
  { key: "education", label: "🎓 教育・研修・子育て", keywords: [
    "教育", "研修", "講師", "セミナー", "コーチ", "コーチング", "塾", "スクール", "保育", "習い事", "英会話", "語学", "教室", "家庭教師", "学習", "学校", "子ども", "子供", "育児",
    "人材育成", "カウンセ", "心理", "講座", "資格", "スキル", "ピアノ", "音楽", "スポーツ", "ゴルフ", "テニス", "習字", "書道", "ダンス", "プログラミング教室",
  ] },
  { key: "medical", label: "🩺 医療・介護・福祉", keywords: [
    "医療", "病院", "歯科", "歯医者", "薬", "看護", "介護", "福祉", "整骨", "鍼灸", "接骨", "治療", "クリニック", "リハビリ", "医師", "医院", "訪問", "障害", "デイサービス",
    "ケア", "老人", "施設", "メンタル", "精神", "眼科", "皮膚科", "内科", "整形", "動物病院", "獣医", "検査", "臨床",
  ] },
  { key: "beauty", label: "💆 美容・健康・ヘルスケア", keywords: [
    "美容", "エステ", "理容", "美容室", "ヘアー", "ヘア", "ネイル", "化粧", "コスメ", "ヨガ", "ピラティス", "フィットネス", "ジム", "トレーナー", "トレーニング", "健康", "サプリ",
    "栄養", "マッサージ", "脱毛", "整体", "カイロ", "リラクゼーション", "アロマ", "セラピ", "スパ", "ダイエット", "ボディ", "まつげ", "メイク", "ファッション",
  ] },
  { key: "food", label: "🍽 飲食・食品・農業", keywords: [
    "飲食", "レストラン", "カフェ", "居酒屋", "食品", "料理", "弁当", "ケータリング", "酒", "ワイン", "パン", "菓子", "ケーキ", "農", "米", "野菜", "水産", "食材", "食",
    "ラーメン", "寿司", "焼肉", "コーヒー", "茶", "畜産", "果物", "フルーツ", "給食", "調理", "バー", "洋食", "和食", "惣菜", "漁",
  ] },
  { key: "manufacturing", label: "🏭 製造・物流・貿易", keywords: [
    "製造", "工場", "加工", "部品", "機械", "金属", "樹脂", "プラスチック", "物流", "運送", "運輸", "倉庫", "輸送", "配送", "輸入", "輸出", "貿易", "メーカー", "資材", "包装", "梱包",
    "金型", "溶接", "鉄", "鋼", "化学", "素材", "繊維", "紙", "ゴム", "ガラス", "プラント", "装置", "電子", "電機", "精密", "検品", "海運", "航空", "trading",
  ] },
  { key: "retail", label: "🛍 小売・販売・自動車", keywords: [
    "小売", "販売", "卸", "店舗", "通販", "雑貨", "衣料", "アパレル", "家具", "自動車", "車", "中古車", "バイク", "タイヤ", "ショップ", "ギフト", "リサイクルショップ", "書店", "花", "フラワー",
    "宝石", "時計", "メガネ", "眼鏡", "靴", "鞄", "カー", "買取", "輸入車", "オートバイ", "家電", "文具", "百貨店", "スーパー", "物販",
  ] },
  { key: "travel", label: "✈️ 旅行・イベント・冠婚葬祭", keywords: [
    "旅行", "観光", "宿泊", "ホテル", "旅館", "イベント", "結婚", "ブライダル", "葬儀", "葬祭", "冠婚葬祭", "司会", "ウェディング", "式場", "仏壇", "墓", "霊園", "エンタメ",
    "演出", "パーティ", "レジャー", "旅", "貸切", "バス", "タクシー", "ツアー", "チケット", "劇場", "芸能", "音響", "照明", "ライブ",
  ] },
  { key: "life", label: "🧹 暮らし・清掃・メンテナンス", keywords: [
    "清掃", "クリーニング", "ハウスクリーニング", "警備", "美装", "便利屋", "引越", "害虫", "駆除", "ペット", "庭", "造園", "修理", "保守", "メンテナンス", "ビルメン", "レンタル",
    "見守り", "家事", "片付け", "整理", "遺品", "不用品", "回収", "鍵", "カギ", "防犯", "防災", "洗濯", "ランドリー", "リペア", "ハウス", "トリミング", "駐車場", "コインランドリー", "リサイクル",
  ] },
  { key: "energy", label: "🌱 環境・エネルギー", keywords: [
    "太陽光", "蓄電", "エネルギー", "電力", "環境", "廃棄物", "省エネ", "脱炭素", "再生可能", "発電", "ガス", "水", "水処理", "公害", "リユース", "エコ", "sdgs", "ソーラー", "バイオ", "ev", "充電",
  ] },
];

export const OTHER_CATEGORY: { key: string; label: string } = { key: "other", label: "🗂 その他（どれにも当てはまらないもの）" };

/** 表記ゆれをそろえる（全角・半角／大文字・小文字／カタカナ・ひらがな／空白・記号をなくす） */
export function normalizeSpecialtyText(s: string): string {
  const nfkc = s.normalize("NFKC").toLowerCase();
  const hira = nfkc.replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  return hira.replace(/[\s\u3000・･、，,。./／\\()（）［］[\]「」『』【】<>＜＞~〜ー\-_–—:：;；!！?？#＃]+/g, "");
}

const NORMALIZED_KEYWORDS: { key: string; weight: number; words: string[] }[] = SPECIALTY_CATEGORIES.map((c) => ({
  key: c.key,
  weight: c.weight ?? 1,
  words: c.keywords.map(normalizeSpecialtyText).filter((w) => w.length > 0),
}));

/** 管理者が手動で決めた分類（専門分野の文字列 → カテゴリーのkey）。自動の分類より優先する */
export type SpecialtyOverrides = Record<string, string>;

/** 選べるカテゴリーの一覧（「その他」を含む） */
export const SPECIALTY_CATEGORY_CHOICES: { key: string; label: string }[] = [
  ...SPECIALTY_CATEGORIES.map((c) => ({ key: c.key, label: c.label })),
  OTHER_CATEGORY,
];

export function isSpecialtyCategoryKey(key: string): boolean {
  return SPECIALTY_CATEGORY_CHOICES.some((c) => c.key === key);
}

/** キーワードによる自動の分類（手動の上書きは見ない） */
export function autoClassifySpecialty(specialty: string): string {
  const text = normalizeSpecialtyText(specialty);
  if (!text) return OTHER_CATEGORY.key;
  let best = OTHER_CATEGORY.key;
  let bestScore = 0;
  for (const c of NORMALIZED_KEYWORDS) {
    let score = 0;
    for (const w of c.words) {
      // 英数字だけの短い言葉（「it」「ai」など）は、別の単語の一部に含まれて誤って当たるのを避けるため、3文字以上のときだけ使う
      if (/^[a-z0-9&]+$/.test(w) && w.length < 3 && !(text === w || text.startsWith(w) || text.endsWith(w))) continue;
      if (text.includes(w)) score += w.length;
    }
    score *= c.weight;
    if (score > bestScore) { best = c.key; bestScore = score; }
  }
  return best;
}

/** 専門分野1つを、カテゴリーに分ける（管理者の手動の分類があればそれを使う。なければキーワードによる自動の分類。どこにも当てはまらなければ「その他」） */
export function classifySpecialty(specialty: string, overrides?: SpecialtyOverrides): string {
  const manual = overrides?.[specialty];
  if (manual && isSpecialtyCategoryKey(manual)) return manual;
  return autoClassifySpecialty(specialty);
}

export type SpecialtyGroup = { key: string; label: string; specialties: string[] };

/** 専門分野の一覧を、カテゴリーごとにまとめる（カテゴリーの並びは固定。中の専門分野は五十音順。「その他」は最後） */
export function groupSpecialties(options: string[], overrides?: SpecialtyOverrides): SpecialtyGroup[] {
  const map = new Map<string, string[]>();
  for (const s of options) {
    const k = classifySpecialty(s, overrides);
    const list = map.get(k);
    if (list) list.push(s); else map.set(k, [s]);
  }
  return SPECIALTY_CATEGORY_CHOICES
    .filter((d) => map.has(d.key))
    .map((d) => ({ key: d.key, label: d.label, specialties: map.get(d.key)!.sort((a, b) => a.localeCompare(b, "ja")) }));
}

function bigrams(s: string): string[] {
  if (s.length < 2) return s ? [s] : [];
  const out: string[] = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

/** 2つの言葉の似ている度合い（0〜1。2文字ずつに区切って、共通する割合を見る） */
function similarity(a: string, b: string): number {
  const x = bigrams(a);
  const y = bigrams(b);
  if (x.length === 0 || y.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const g of y) counts.set(g, (counts.get(g) ?? 0) + 1);
  let common = 0;
  for (const g of x) {
    const n = counts.get(g) ?? 0;
    if (n > 0) { common++; counts.set(g, n - 1); }
  }
  return (2 * common) / (x.length + y.length);
}

export type SpecialtySearchResult = { exact: string[]; near: string[] };

/**
 * キーワードで、専門分野をさがす
 *   exact … キーワード（空白で区切った言葉すべて）を含むもの
 *   near  … 含まないが、似ている・同じカテゴリーのキーワードに近いもの（似ている順）
 */
export function searchSpecialties(query: string, options: string[], overrides?: SpecialtyOverrides): SpecialtySearchResult {
  const tokens = query.split(/[\s\u3000]+/).map(normalizeSpecialtyText).filter((t) => t.length > 0);
  if (tokens.length === 0) return { exact: [], near: [] };
  const whole = tokens.join("");

  const exact: string[] = [];
  const rest: { s: string; norm: string }[] = [];
  for (const s of options) {
    const norm = normalizeSpecialtyText(s);
    if (tokens.every((t) => norm.includes(t))) exact.push(s); else rest.push({ s, norm });
  }
  exact.sort((a, b) => a.length - b.length || a.localeCompare(b, "ja"));

  // 入力された言葉が、カテゴリーのキーワードと重なっていれば、そのカテゴリーの専門分野は「近い分野」として出す
  const relatedCategories = new Set<string>();
  if (whole.length >= 2) {
    for (const c of NORMALIZED_KEYWORDS) {
      if (c.words.some((w) => w.length >= 2 && (whole.includes(w) || w.includes(whole)))) relatedCategories.add(c.key);
    }
  }

  const near: { s: string; score: number }[] = [];
  for (const { s, norm } of rest) {
    const sim = Math.max(similarity(whole, norm), ...tokens.map((t) => similarity(t, norm)));
    const sameCategory = relatedCategories.size > 0 && relatedCategories.has(classifySpecialty(s, overrides));
    if (sim >= 0.3 || sameCategory) near.push({ s, score: sim + (sameCategory ? 0.1 : 0) });
  }
  near.sort((a, b) => b.score - a.score || a.s.localeCompare(b.s, "ja"));
  return { exact, near: near.map((n) => n.s) };
}
