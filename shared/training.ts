// =============================================================
// トレーニングレポート（BNIの年間の受講状況レポート）— 講座の一覧・PDFの読み取り・計算
// 管理ダッシュボード「トレーニングレポート」で使う。フロント・バックの両方から読む。
//
// 【レポートの読み方の前提】
//  ・レポートは「過去12か月」の窓。入会1年未満の人の「未受講」は、まだ受けていないこと。
//    入会1年以上の人の「未受講」は、一度も受けていないのか、受けて1年以上たったのか、このレポートだけでは区別できない。
//    （毎月の取り込みを積み上げて、過去の月に受講の記録があれば「期限切れの可能性」と推定する）
//  ・受講済数・受講率には「メンバーズフォーラム」を含めない（参考データ）。
// =============================================================

export type TrainingKey =
  | "msp" | "msAddon" | "accelerator" | "networking" | "chapter" | "tlt" | "basic"
  | "ks1to1" | "ksWeekly" | "ksMain" | "ksReferral"
  | "ambassador" | "module1" | "module2" | "forum";

export type TrainingGroup = "journey" | "leader" | "reference";

export type TrainingLevel = "required" | "recommended" | "optional" | "reference";

export type TrainingDef = {
  key: TrainingKey;
  /** 正式な名前（説明の見出し） */
  label: string;
  /** 表の見出し（レポートに合わせた短い名前） */
  header: string;
  group: TrainingGroup;
  level: TrainingLevel;
  /** 受ける時期（「入会から2か月以内（修了必須）」など） */
  timing: string;
  /** 1行の説明 */
  summary: string;
  /** くわしい説明（ポップアップ） */
  detail: string;
  /** 受けていない人への、受講を勧める言葉（入会初期に推奨期間を過ぎたとき） */
  advice: string;
  /** 入会から何か月目に受けるとよいか（入会1年目向け）。ない講座は「期間のフォーカス」の対象外 */
  window?: { from: number; to: number };
};

/** レポートの列の順番どおり */
export const TRAINING_DEFS: TrainingDef[] = [
  {
    key: "msp", label: "MSP（メンバーサクセスプログラム）", header: "MSP", group: "journey", level: "required",
    timing: "入会から2か月（60日）以内・修了必須",
    summary: "ネットワーキングとリファーラルマーケティングの土台をつくる基礎プログラム",
    detail: "BNIでの活動の土台になる基礎プログラム（MSP2.0）です。メンバーシップ申込書の同意事項にも「加入から30日以内に受講する」ことが含まれています。60日以内に修了しないと、メンバー資格が剥奪されてカテゴリーが開放されます。メインプレゼンテーションを担当するための第一の条件でもあり、更新前の再受講も推奨されています。",
    advice: "決まりで60日以内の修了が必要な、いちばん大切な講座です。メインプレゼンを担当する第一の条件でもあります。最優先で次の開催に申し込みましょう。どうしてよいか分からないときは、メンターコーディネーターに気軽に相談してください。",
    window: { from: 0, to: 2 },
  },
  {
    key: "msAddon", label: "MSアドオンプログラム", header: "MSアドオン", group: "journey", level: "recommended",
    timing: "キースキルズの前（入会6か月以内が目安）",
    summary: "BNIアカデミーの動画で学ぶ、キースキルズの下準備",
    detail: "BNIアカデミー（オンライン学習）の動画で、キースキルズ・ワークショップの該当モジュールをあらかじめ学ぶプログラムです。キースキルズはこのアドオンの上位コースなので、受けておくとワークショップがぐっと理解しやすくなります。メインプレゼンテーションの順番に入るための条件にもなっています。",
    advice: "キースキルズの前に動画で学んでおく講座です。ワークショップで何をやるのかがつかめて、事前課題も作りやすくなります。空いた時間に動画を見るだけなので、まずここから始めてみましょう。",
    window: { from: 0, to: 6 },
  },
  {
    key: "accelerator", label: "BNIメンバーアクセラレーター", header: "アクセラレータ", group: "journey", level: "recommended",
    timing: "入会から2か月（60日）以内",
    summary: "BNIを最大限に活用するためのマインドセットを学ぶ",
    detail: "「BNIを最大限活用するためのマインドセット」を学ぶトレーニングです。スキルの前に考え方を整える位置づけで、Givers Gain® を自分の行動にどう落とすかを扱います。MSPと並行して、最初の2か月で受けておくのが理想です。",
    advice: "スキルを学ぶ前に、考え方を整えるための講座です。入会して間もないうちに受けるほど、毎週の行動が変わります。まだ記録がないので、次の開催に申し込んでみましょう。",
    window: { from: 0, to: 2 },
  },
  {
    key: "networking", label: "ネットワーキングスキル", header: "ネットワーキング", group: "journey", level: "recommended",
    timing: "入会から6か月以内",
    summary: "人脈を「知り合い」から、いざという時に動いてくれる関係へ",
    detail: "信頼関係の築き方と、生きた人脈のつくり方を学びます。人脈を「知っている人の集まり」から、いざという時に動いてくれる関係へ育てるための講座です。",
    advice: "人脈を「知り合い止まり」で終わらせないための講座です。リファーラルが回り始める人ほど、この時期に受けています。次の開催に申し込んでみましょう。",
    window: { from: 0, to: 6 },
  },
  {
    key: "chapter", label: "チャプターディベロップメント", header: "チャプター", group: "journey", level: "recommended",
    timing: "入会から6か月以内",
    summary: "パワーチーム・ビジター招待・必要なカテゴリーを学ぶ",
    detail: "パワーチームの形成、ビジターの招待、チャプターに必要なカテゴリーとは何かを学びます。チャプター全員で受けると、士気と目線がそろいます。",
    advice: "チャプターを一緒に育てていくための講座です。ビジターの呼び方が分かり、仲間とも目線がそろいます。次の開催に申し込んでみましょう。",
    window: { from: 0, to: 6 },
  },
  {
    key: "tlt", label: "チームリーダーズトレーニング（TLT）", header: "チームリーダーズ", group: "journey", level: "required",
    timing: "毎期、新しい期の開始前に修了（全員必須）",
    summary: "役割と責務を理解する。毎期の開始前に全員の修了が必須",
    detail: "チームリーダーとしての役割と責務を理解するトレーニングです。チャプターでは、新しい期の活動が始まる前に、全員が修了することになっています。",
    advice: "新しい期の活動が始まる前に、全員が修了する決まりの講座です。次の期が始まる前に、日程を確認して申し込みましょう。",
  },
  {
    key: "basic", label: "BNIベーシック", header: "BNIベーシック", group: "journey", level: "recommended",
    timing: "入会から6か月以内",
    summary: "BNIの理念とリファーラルマーケティング全体を学ぶ入口",
    detail: "BNIの理念とリファーラルマーケティング全体をあらためて確認し、リーダーシップとBNIの組織文化を学ぶ入口になる講座です。スキルを学ぶのと並行して、6か月以内に受けておきます。次の段階のBNIスタンダードにつながります。",
    advice: "BNIの考え方の全体像をつかめる講座です。次のステップ（BNIスタンダード）の土台にもなります。まだ記録がないので、次の開催に申し込んでみましょう。",
    window: { from: 0, to: 6 },
  },
  {
    key: "ks1to1", label: "キースキルズ・ワークショップ（1to1）", header: "キースキルズ 1to1", group: "journey", level: "recommended",
    timing: "入会3〜6か月目",
    summary: "信頼関係を築く最短の方法。成果の出る1to1のやり方",
    detail: "信頼関係を築く最短の方法を正しく理解し、体系的にVCPプロセスを進めます。GAINSワークシートとメンバー略歴シートを使い、雑談で終わらない1to1にしていきます。受講には事前課題（1to1プランニングドキュメント・GAINSワークシート・メンバー略歴シート）が必要で、課題が未了だと受講できません。",
    advice: "雑談で終わらない1to1にするための講座です。事前課題があるので、受講日から逆算して早めに準備を始めましょう。MSアドオンの動画を先に見ておくと進めやすくなります。",
    window: { from: 3, to: 6 },
  },
  {
    key: "ksWeekly", label: "キースキルズ・ワークショップ（ウィークリープレゼンテーション）", header: "キースキルズ ウィークリー", group: "journey", level: "recommended",
    timing: "入会3〜6か月目",
    summary: "30秒で、仕事と紹介してほしい相手を伝える",
    detail: "白樺チャプターの持ち時間は30秒。その中で、仕事と紹介してほしい相手をどう伝えるかを、「WPプランニング用ドキュメント」を使って言葉にしていきます。より質の高いリファーラルを受け取れるようになります。事前課題が必要です。",
    advice: "毎週の30秒で、紹介してほしい相手を具体的に伝えられるようになる講座です。事前課題（WPプランニング用ドキュメント）があるので、早めに準備を始めましょう。",
    window: { from: 3, to: 6 },
  },
  {
    key: "ksMain", label: "キースキルズ・ワークショップ（メインプレゼンテーション）", header: "キースキルズ メイン", group: "journey", level: "recommended",
    timing: "入会3〜6か月目",
    summary: "USPを自己分析し、紹介を出してもらいやすいプレゼンに",
    detail: "与えられた時間枠で、決して外してはいけないポイントを学びます。USP（ユニークセリングプロポジション）を自己分析し、影響力の輪をチャプターの外へ広げます。メンバーがリファーラルを出しやすいプレゼンになります。事前課題が必要です。",
    advice: "メインプレゼンを、仲間が紹介を出しやすい内容にするための講座です。順番が回ってくる前に受けておくと安心です。事前課題があるので、早めに準備を始めましょう。",
    window: { from: 3, to: 6 },
  },
  {
    key: "ksReferral", label: "キースキルズ・ワークショップ（リファーラル）", header: "キースキルズ リファーラル", group: "journey", level: "recommended",
    timing: "入会3〜6か月目",
    summary: "仲間に機会を届け、自分も受け取るためのシンプルな方法",
    detail: "仲間にビジネスの機会を提供する創造的でシンプルな方法と、自分が望む機会を提供してもらう方法を学びます。毎日・毎週・毎月の実践計画まで立てます。より質の高いリファーラルを提供できるようになります。事前課題が必要です。",
    advice: "リファーラルの出し方・受け取り方を、実践計画まで落とし込める講座です。事前課題があるので、早めに準備を始めましょう。",
    window: { from: 3, to: 6 },
  },
  {
    key: "ambassador", label: "アンバサダー", header: "アンバサダー", group: "leader", level: "optional",
    timing: "希望する人（任意）",
    summary: "運営支援側（DNAチーム）への入り口",
    detail: "一般のメンバー向けのトレーニングジャーニーとは異なり、現役メンバーでありながら、他チャプターや所属チャプターのサポートに携わる「運営支援側（DNAチーム）」への入り口にあたる位置づけです。希望する人が受講します。",
    advice: "",
  },
  {
    key: "module1", label: "BNIスタンダード モジュール1", header: "モジュール1", group: "leader", level: "optional",
    timing: "ディレクター・ディレクターを目指す人向け",
    summary: "BNIスタンダードを構成する講座（ディレクター向け）",
    detail: "BNIスタンダードの中に構成されるトレーニングの1つです。主にディレクター、またはディレクターを目指す人向けの内容です。すべてのメンバーの必須ではありません。",
    advice: "",
  },
  {
    key: "module2", label: "BNIスタンダード モジュール2", header: "モジュール2", group: "leader", level: "optional",
    timing: "ディレクター・ディレクターを目指す人向け",
    summary: "BNIスタンダードを構成する講座（ディレクター向け）",
    detail: "BNIスタンダードの中に構成されるトレーニングの1つです。主にディレクター、またはディレクターを目指す人向けの内容です。すべてのメンバーの必須ではありません。",
    advice: "",
  },
  {
    key: "forum", label: "メンバーズフォーラム", header: "メンバーズフォーラム", group: "reference", level: "reference",
    timing: "リージョンで定期開催",
    summary: "リージョン単位で開かれる、ライブ形式の交流・情報共有・学びのイベント",
    detail: "トレーニングジャーニーには入らない、リージョン（地域）単位で定期的に開催されるイベントです。テキストやマニュアルに沿った講義形式のトレーニングではなく、ライブ形式の交流・情報共有・学びの場です。受講済数や受講率には含めず、参考データとして表示します。",
    advice: "",
  },
];

export const TRAINING_KEYS: TrainingKey[] = TRAINING_DEFS.map((d) => d.key);
export const TRAINING_BY_KEY: Record<TrainingKey, TrainingDef> = Object.fromEntries(TRAINING_DEFS.map((d) => [d.key, d])) as Record<TrainingKey, TrainingDef>;

export const TRAINING_GROUP_LABEL: Record<TrainingGroup, string> = {
  journey: "基本のトレーニング",
  leader: "運営・リーダー向け（任意）",
  reference: "参考",
};

/** 受講済数・受講率に数える講座（メンバーズフォーラム以外） */
export const COUNTED_KEYS: TrainingKey[] = TRAINING_DEFS.filter((d) => d.group !== "reference").map((d) => d.key);
/** 全員が対象の、基本のトレーニング */
export const JOURNEY_KEYS: TrainingKey[] = TRAINING_DEFS.filter((d) => d.group === "journey").map((d) => d.key);
/** 入会初期の「推奨期間」がある講座 */
export const FOCUS_KEYS: TrainingKey[] = TRAINING_DEFS.filter((d) => d.window).map((d) => d.key);

// ---------------- セルの値 ----------------

/** "none"（未受講）/ "done"（受講済・日付なし）/ "YYYY-MM-DD"（受講日） */
export type TrainingCells = Record<TrainingKey, string>;

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidCell(v: unknown): v is string {
  if (v === "none" || v === "done") return true;
  if (typeof v !== "string" || !ISO_RE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

export function isTaken(v: string | undefined): boolean {
  return v !== undefined && v !== "none";
}

/** 受講日（日付がないときは null） */
export function cellDate(v: string | undefined): string | null {
  return v && ISO_RE.test(v) ? v : null;
}

/** 受講済数（メンバーズフォーラムは数えない。レポートの「受講済数」と同じ数え方） */
export function countTaken(cells: TrainingCells): number {
  return COUNTED_KEYS.filter((k) => isTaken(cells[k])).length;
}

// ---------------- PDF・貼り付けテキストの読み取り ----------------

export type ParsedTrainingRow = { rawName: string; cells: TrainingCells; printedCount: number | null };

export type ParsedTraining = {
  periodFrom: string | null; // YYYY-MM-DD
  periodTo: string | null;
  rows: ParsedTrainingRow[];
  /** レポートの末尾に印刷されていた合計（人数・受講件数合計・受講率%）。読み取れなければ null */
  footer: { headcount: number; total: number; rate: number } | null;
  /** 行として読み取れなかった数字の並び（確認用） */
  skipped: string[];
};

const CELL_RE = /^(?:受講済|未受講|\d{2,4}[/.-]\d{1,2}[/.-]\d{1,2})$/;
/** 表の見出しに出てくる言葉（名前の前に混ざったら取り除く） */
const HEADER_WORDS = new Set([
  "メンバー名", "受講済数", "MSP", "MSアドオン", "アクセラレータ", "ネットワーキング", "チャプター", "チームリーダーズ",
  "BNIベーシック", "キースキルズ", "1to1", "ウィークリー", "リファーラル", "アンバサダー", "モジュール1", "モジュール2",
  "メンバーズフォーラム", "メンバーズフォー", "ラム", "その他", "メイン", "キースキルズメイン", "キースキルズリ", "ファーラル",
]);

/** 見出しの終わりに出てくる言葉（これより後ろが、1人目の名前） */
const HEADER_TAIL_RE = /(?:ラム|その他|ウィークリー|リファーラル|ファーラル)$/;

function isoFromParts(y: string, m: string, d: string): string {
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  return `${year}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

function toCell(token: string): string {
  if (token === "未受講") return "none";
  if (token === "受講済") return "done";
  const m = token.match(/^(\d{2,4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  return m ? isoFromParts(m[1], m[2], m[3]) : "none";
}

/**
 * PDFから取り出した文字（行の並び）や、貼り付けたテキストを、表として読み取る。
 * 1行ずつ読むのではなく、文字を1本の流れとして「名前 → 受講済数 → 15マス」の並びを探す。
 * （PDFの文字の取り出しでは、2人分が1行につながったり、1人の行がページをまたいだりするため）
 */
export function parseTrainingLines(lines: string[]): ParsedTraining {
  // 2026年6月末のレポートのように、数字（0〜9）が特殊な文字コード（U+3FB2〜）で入っているPDFがあるので、ふつうの数字に直す
  const text = lines.join("\n").normalize("NFKC").replace(/[\u3fb2-\u3fbb]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x3fb2 + 48));

  const period = text.match(/(\d{2,4})\/(\d{1,2})\/(\d{1,2})\s*[〜~～－-]\s*(\d{2,4})\/(\d{1,2})\/(\d{1,2})/);
  const periodFrom = period ? isoFromParts(period[1], period[2], period[3]) : null;
  const periodTo = period ? isoFromParts(period[4], period[5], period[6]) : null;

  const foot = text.match(/人数\s*(\d+)\s*受講件数合計\s*(\d+)\s*受講率\s*\(?%?\)?\s*([\d.]+)\s*%/);
  const footer = foot ? { headcount: Number(foot[1]), total: Number(foot[2]), rate: Number(foot[3]) } : null;

  const tokens = text.split(/\s+/).filter(Boolean);
  const N = TRAINING_KEYS.length;
  const rows: ParsedTrainingRow[] = [];
  const skipped: string[] = [];
  let segStart = 0;

  for (let i = 0; i < tokens.length; ) {
    const isCount = /^\d{1,2}$/.test(tokens[i]);
    if (isCount && i + N < tokens.length + 0 && tokens.slice(i + 1, i + 1 + N).length === N && tokens.slice(i + 1, i + 1 + N).every((t) => CELL_RE.test(t))) {
      let seg = tokens.slice(segStart, i);
      // 見出し（最後の列が「メンバーズフォーラム」または「その他」。2行目に「ウィークリー／リファーラル」が来ることもある）より前は、名前ではない
      let cut = -1;
      seg.forEach((t, idx) => { if (HEADER_TAIL_RE.test(t)) cut = idx; });
      if (cut >= 0) seg = seg.slice(cut + 1);
      const name = seg.filter((t) => !HEADER_WORDS.has(t)).join(" ").trim();
      const cellTokens = tokens.slice(i + 1, i + 1 + N);
      if (name) {
        const cells = {} as TrainingCells;
        TRAINING_KEYS.forEach((k, idx) => { cells[k] = toCell(cellTokens[idx]); });
        rows.push({ rawName: name, cells, printedCount: Number(tokens[i]) });
      } else {
        skipped.push(tokens.slice(i, i + 1 + N).join(" "));
      }
      i += N + 1;
      segStart = i;
      continue;
    }
    i++;
  }
  return { periodFrom, periodTo, rows, footer, skipped };
}

// ---------------- 集計 ----------------

/**
 * レポート末尾の「人数・受講件数合計」と、読み取った中身が合っているか。
 * 2026年5月末までのレポートは最後の列（その他）も件数に含め、10月末のレポートは含めない（フォーラムは数えない）ので、
 * どちらの数え方でも合っていればよしとする。
 */
export function footerMatches(rows: TrainingCells[], footer: { headcount: number; total: number } | null): { ok: boolean; includesLast: boolean } | null {
  if (!footer) return null;
  const base = rows.reduce((s, c) => s + countTaken(c), 0);
  const withLast = rows.reduce((s, c) => s + countTaken(c) + (isTaken(c.forum) ? 1 : 0), 0);
  const headOk = footer.headcount === rows.length;
  if (headOk && footer.total === base) return { ok: true, includesLast: false };
  if (headOk && footer.total === withLast) return { ok: true, includesLast: true };
  return { ok: false, includesLast: false };
}

export type RateSummary = { people: number; taken: number; possible: number; rate: number };

/** 人数ぶんの受講率（%・小数第1位）。keys に含まれる講座だけで数える */
export function summarizeRate(rows: TrainingCells[], keys: TrainingKey[]): RateSummary {
  const people = rows.length;
  const possible = people * keys.length;
  const taken = rows.reduce((s, c) => s + keys.filter((k) => isTaken(c[k])).length, 0);
  return { people, taken, possible, rate: possible > 0 ? Math.round((taken / possible) * 1000) / 10 : 0 };
}

/** 講座ごとの受講人数と受講率 */
export function perTrainingRate(rows: TrainingCells[], key: TrainingKey): { taken: number; people: number; rate: number } {
  const people = rows.length;
  const taken = rows.filter((c) => isTaken(c[key])).length;
  return { taken, people, rate: people > 0 ? Math.round((taken / people) * 1000) / 10 : 0 };
}

// ---------------- 入会からの月数・「未受講」の意味 ----------------

/** 入会日（"YYYY-MM-DD"。日は仮でよい）から、基準日までの月数。年月だけで数える。入会日がなければ null */
export function tenureMonths(joinedDate: string | null | undefined, asOf: string): number | null {
  if (!joinedDate || !/^\d{4}-\d{2}/.test(joinedDate)) return null;
  const jy = Number(joinedDate.slice(0, 4));
  const jm = Number(joinedDate.slice(5, 7));
  const ay = Number(asOf.slice(0, 4));
  const am = Number(asOf.slice(5, 7));
  const n = (ay - jy) * 12 + (am - jm);
  return n < 0 ? 0 : n;
}

// ---------------- 運営・リーダー向けの講座をおすすめする人（自動で決める） ----------------

/** 入会から何か月以上で、運営・リーダー向けの講座をおすすめするか（2年） */
export const LEADER_MIN_TENURE_MONTHS = 24;
/** メンバートラフィックライトレポートの最新の月のスコアが、何点以上（グリーン）なら、おすすめするか */
export const LEADER_MIN_SCORE = 70;

/** 運営・リーダー向けの講座（モジュール1・2、アンバサダー）をおすすめする人のルール。BNI経験2年以上で、最新のスコアがグリーンの人 */
export const LEADER_RULE_TEXT = "BNIの経験が2年以上で、最新のメンバートラフィックライトレポートがグリーン（70点以上）の人";

/** 入会からの月数と、メンバートラフィックライトレポートの最新のスコアから、おすすめの対象かを決める。どちらかが分からなければ対象にしない */
export function isLeaderTrack(months: number | null, latestMtlrScore: number | null): boolean {
  return months !== null && months >= LEADER_MIN_TENURE_MONTHS && latestMtlrScore !== null && latestMtlrScore >= LEADER_MIN_SCORE;
}

/** 入会1年未満（レポートの12か月の窓に、入会後のすべてが入っている） */
export function isFirstYear(months: number | null): boolean {
  return months !== null && months < 12;
}

export type CellStatus =
  | { kind: "taken"; date: string | null }
  /** 入会1年未満で未受講 ＝ まだ一度も受けていない */
  | { kind: "notYet" }
  /** 入会1年以上で未受講。過去の取り込みに受講の記録がある ＝ 期限切れの可能性（最後に受けた日が分かれば lastDate） */
  | { kind: "expiredMaybe"; lastDate: string | null }
  /** 入会1年以上で未受講。一度も受けていないのか、期限切れなのか区別できない */
  | { kind: "unclear" }
  /** 入会日が分からないため、判断できない */
  | { kind: "noJoinDate" };

/**
 * 1人・1講座の状態。
 * @param earlier 同じ人・同じ講座の、それより前の月の取り込みでのセルの値（受講の記録を探すため）
 */
export function cellStatus(cell: string, months: number | null, earlier: string[]): CellStatus {
  if (isTaken(cell)) return { kind: "taken", date: cellDate(cell) };
  if (months === null) return { kind: "noJoinDate" };
  if (isFirstYear(months)) return { kind: "notYet" };
  const past = earlier.filter(isTaken);
  if (past.length > 0) {
    const dates = past.map(cellDate).filter((d): d is string => d !== null).sort();
    return { kind: "expiredMaybe", lastDate: dates.length > 0 ? dates[dates.length - 1] : null };
  }
  return { kind: "unclear" };
}

// ---------------- 入会初期の「推奨期間」 ----------------

/** done=受講済 / upcoming=受ける時期はこれから / due=いま受ける時期 / overdue=推奨期間を過ぎている */
export type FocusState = "done" | "upcoming" | "due" | "overdue";

export function focusState(def: TrainingDef, taken: boolean, months: number): FocusState | null {
  if (!def.window) return null;
  if (taken) return "done";
  if (months < def.window.from) return "upcoming";
  if (months <= def.window.to) return "due";
  return "overdue";
}

/** 推奨期間の言い方（「入会から2か月以内」「入会3〜6か月目」） */
export function windowPhrase(def: TrainingDef): string {
  const w = def.window;
  if (!w) return def.timing;
  return w.from >= 3 ? `入会${w.from}〜${w.to}か月目` : `入会から${w.to}か月以内`;
}

/** 推奨期間を過ぎた講座に添える、受講を勧める説明 */
export function overdueMessage(def: TrainingDef): string {
  return `「${def.label}」は、${windowPhrase(def)}の受講をおすすめしている講座です。まだ受講の記録がありません。${def.advice}`;
}

/** 入会1年以上の人に出す、「受講の記録がない」場合の説明（受けたことがないのか、期限切れなのかは区別できない） */
export function veteranMessage(def: TrainingDef, status: CellStatus): string {
  if (status.kind === "expiredMaybe") {
    const when = status.lastDate ? `（前回の受講は ${status.lastDate.replace(/-/g, "/")}）` : "";
    return `「${def.label}」は、過去の取り込みでは受講の記録がありましたが、この1年間の記録はありません${when}。受講から1年以上たち、期限が切れている可能性があります。実践を重ねた今こそ、受け直すと新しい気づきがあります。`;
  }
  return `「${def.label}」は、この1年間の受講の記録がありません。まだ一度も受けていないのか、受講から1年以上たっているのかは、このレポートだけでは区別できません。BNIコネクトで受講履歴を確認し、受けていなければ、ぜひ受講してみてください。`;
}
