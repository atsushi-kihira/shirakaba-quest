// =============================================================
// 白樺クエスト — 共通型定義
// フロントエンド・バックエンドの両方から参照する
// =============================================================
import type { ReferralPlanStatus } from "./referral-plan-status";

// -------------------------------------------------------
// USP（Unique Selling Proposition）マスター
// 管理者がダッシュボードで定義する能力リスト
// -------------------------------------------------------

export type Usp = {
  id: string;
  name: string;        // 例: "リスク判断力"
  emoji: string;       // 例: "⚖️"
  description?: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
};

// -------------------------------------------------------
// スキル
// -------------------------------------------------------

export type Skill = {
  name: string;       // 例: "リスク判断力"
  emoji: string;      // 例: "🛡️"
  issue: string;      // 課題シーン
  connector: string;  // つなぎ ("に対して、" / "で、" 等)
  solution: string;   // 解決の結果
  noEnding?: boolean; // true → 末尾を「。」で終わる（falseは「ことができる。」）
  color: string;      // Tailwind クラス例: "bg-rose-100 text-rose-800 ring-rose-200"
};

/** スキル説明文を合成する */
export function buildSkillDescription(skill: Skill): string {
  const ending = skill.noEnding ? "。" : "ことができる。";
  return `${skill.issue}${skill.connector}${skill.name}を通じて、${skill.solution}${ending}`;
}

// -------------------------------------------------------
// メンバー
// -------------------------------------------------------

export type MemberStatus = "pending" | "active" | "guest" | "on_leave" | "rejected" | "deleted";

/** DB の生の Member 型（API レスポンスには直接使わない） */
export type Member = {
  id: string;
  email: string;
  name: string;
  furigana: string;
  romaji?: string;
  emoji: string;
  bgColor: string;

  // 個人情報（1to1 完了後のみ開示）
  company?: string;
  role?: string;
  phone?: string;
  address?: string;

  // 補足情報（常時公開）
  category: string;
  businessDescription: string;
  skills: [Skill, Skill, Skill];

  // SNS 等（CardDesign.backFields で制御）
  qrCodeUrl?: string;
  facebookUrl?: string;
  linkedinUrl?: string;
  instagramUrl?: string;
  customFields?: Record<string, string>;

  characterKey?: string | null;  // ゲームカードのキャラクター

  // ビジネスコミュニティ（用語はチャプターごとにカスタマイズ可能。例: 白樺チャプターでは「BNI」）への
  // 入会日。"YYYY-MM-DD"形式（日にちは正確でなくてもよく、年月さえ合っていればよい）
  businessCommunityJoinedDate: string | null;

  status: MemberStatus;
  approvedAt: number | null; // Unix timestamp
  createdAt: number;
  updatedAt: number;
};

/**
 * API レスポンス用の公開メンバー型。
 * 1to1 未実施の相手には個人情報フィールドが null になる。
 */
export type PublicMember = Omit<
  Member,
  "email" | "company" | "role" | "phone" | "address" | "qrCodeUrl" | "facebookUrl" | "linkedinUrl" | "instagramUrl" | "customFields"
> & {
  connectionStatus: ConnectionStatus; // 自分との関係
  hasCardImage: boolean; // カード画像（表面）の有無
  avatarImageKey: string | null; // アバター画像キー（設定済みなら /api/members/:id/avatar で取得）
  email: string | null;
  company: string | null;
  role: string | null;
  phone: string | null;
  address: string | null;
  qrCodeUrl: string | null;
  facebookUrl: string | null;
  linkedinUrl: string | null;
  instagramUrl: string | null;
  customFields: Record<string, string> | null;
  characterKey: string | null;
  oneOnOneCount: number; // 自分との完了済み1to1回数
  lastOneOnOneAt: number | null; // 自分との直近1to1完了日時（Unix秒）
  businessCommunityJoinedDate?: string | null; // ビジネスコミュニティ入会日（"YYYY-MM-DD"。日は正確でなくてよい）
  prefecture?: string | null; // 所在地（都道府県）。会社名・住所から自動で入る
  registeredAt?: number; // アカウント登録日時（Unix秒）
  externalContactCount: number; // 登録している外部人脈の件数（非公開を除く）
  externalContactDetailCount: number; // うち「詳細まで公開」の件数
  supportTeams: MemberSupportTeam[]; // 所属しているサポートチーム（運営を支える役割）。リーダーなら isLeader
  bigCategory: MemberBigCategory | null; // 大カテゴリー（未設定は null）
};

/** メンバーが所属しているサポートチーム（役割）。リーダーを務めているときは isLeader */
export type MemberSupportTeam = { id: string; name: string; isLeader: boolean; order: number }; // order: サポートチーム管理画面の表示順（小さいほど上）

/** メンバーの大カテゴリー（チャプターで分けている大きな分類）。order: 大カテゴリー設定画面の表示順（小さいほど上） */
export type MemberBigCategory = { id: string; name: string; order: number };

// -------------------------------------------------------
// Connection（メンバー間の関係）
// -------------------------------------------------------

export type ConnectionStatus = "none" | "digital" | "real" | "self";

export type Connection = {
  id: string;
  fromMemberId: string;
  toMemberId: string;
  status: ConnectionStatus;
  oneOnOneRequestedAt: number | null;
  oneOnOneAcceptedAt: number | null;
  oneOnOneCompletedAt: number | null;
  realCardReceivedAt: number | null;
};

// -------------------------------------------------------
// 1to1 セッション
// -------------------------------------------------------

export type OneOnOneStatus =
  | "pending"
  | "accepted"
  | "completed"
  | "rejected"
  | "cancelled";

export type OneOnOneSession = {
  id: string;
  requesterId: string;
  responderId: string;
  status: OneOnOneStatus;
  requestedAt: number;
  respondedAt: number | null;
  scheduledFor: number | null;
  requesterCompletedAt: number | null;
  responderCompletedAt: number | null;
  completedAt: number | null;
};

// -------------------------------------------------------
// クエスト（お題）
// -------------------------------------------------------

export type QuestLevel = "normal" | "hard";
export type QuestStatus = "draft" | "published" | "expired" | "deleted";
export type QuestSource = "manual" | "ai";

export type Quest = {
  id: string;
  title: string;
  story: string;
  mission: string;
  emoji: string;
  level: QuestLevel;
  skillCount: number;
  // answerSkills は管理者 API のみ返す。プレイヤー API では省略
  answerSkills?: string[];
  required2x?: number;
  reward: number;
  status: QuestStatus;
  deadline: number | null;
  publishedAt: number | null;
  source: QuestSource;
  aiOriginalPrompt?: string;
  aiPromptHistory?: { prompt: string; generatedAt: number }[];
  createdBy: string;
  createdAt: number;
  updatedAt: number;
};

/** プレイヤー向けの公開クエスト型（answerSkills を除外） */
export type PublicQuest = Omit<Quest, "answerSkills">;

// -------------------------------------------------------
// クエスト挑戦記録
// -------------------------------------------------------

export type QuestAttempt = {
  id: string;
  questId: string;
  memberId: string;
  selectedSkillNames: string[];
  isCorrect: boolean;
  attemptedAt: number;
};

// -------------------------------------------------------
// ポイント履歴
// -------------------------------------------------------

export type PointReason =
  | "one_on_one_completed"
  | "real_card_exchanged"
  | "quest_normal_solved"
  | "quest_hard_solved"
  | "admin_reset"
  | "admin_adjust"
  | "visitor_invite_resolved"
  | "welcome_quest_bonus"
  | "real_card_event_bonus"
  | "1on1_team_bonus";

export type PointTransaction = {
  id: string;
  memberId: string;
  delta: number;
  reason: PointReason;
  relatedId: string | null;
  createdAt: number;
};

// -------------------------------------------------------
// 管理者アカウント
// -------------------------------------------------------

export type AdminRole = "super_admin" | "admin";

export type Admin = {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  createdAt: number;
};

// -------------------------------------------------------
// カード設計
// -------------------------------------------------------

export type BackFields = {
  role: boolean;
  nameKanji: boolean;
  nameRomaji: boolean;
  companyName: boolean;
  address: boolean;
  phone: boolean;
  email: boolean;
  qrCode: boolean;
  facebook: boolean;
  linkedin: boolean;
  instagram: boolean;
};

export type CardDesign = {
  id: string;
  frontFeatureLabel: string;
  frontFeatureSublabel: string;
  backFields: BackFields;
  customBackFields: { label: string; key: string }[];
  appTitle: string;
  appLogo: string;
  appPointName: string;
  updatedAt: number;
  updatedBy: string;
};

// -------------------------------------------------------
// 認証
// -------------------------------------------------------

export type UserType = "member" | "admin";

export type AuthSession = {
  id: string;
  userId: string;
  userType: UserType;
  tokenHash: string; // SHA-256(rawToken)
  expiresAt: number;
  createdAt: number;
};

// -------------------------------------------------------
// API レスポンス共通形式
// -------------------------------------------------------

export type ApiSuccess<T> = {
  data: T;
};

export type ApiError = {
  error: {
    code: string;
    message: string;
  };
};

// -------------------------------------------------------
// ランキング
// -------------------------------------------------------

export type RankingEntry = {
  rank: number;
  member: Pick<Member, "id" | "name" | "furigana" | "emoji" | "bgColor" | "category">;
  points: number;
  lastPointedAt: number | null;
};

// -------------------------------------------------------
// USP承認申請
// -------------------------------------------------------

export type UspRequestStatus = "pending" | "approved" | "rejected";

export type UspRequest = {
  id: string;
  requesterEmail: string;
  requesterName: string;
  uspName: string;
  emoji: string;
  description?: string;
  status: UspRequestStatus;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: number;
  createdAt: number;
};

// -------------------------------------------------------
// チーム
// -------------------------------------------------------

export type Team = {
  id: string;
  name: string;
  emblemEmoji: string;
  seasonId: string | null;
  createdAt: number;
  updatedAt: number;
  members: TeamMemberInfo[];
};

export type TeamMemberInfo = {
  id: string;
  memberId: string;
  teamId: string;
  isLeader: boolean;
  joinedAt: number;
  member?: Pick<Member, "id" | "name" | "furigana" | "emoji" | "bgColor" | "category">;
};

export type TeamRankingMember = {
  member: Pick<Member, "id" | "name" | "furigana" | "emoji" | "bgColor" | "category"> & { avatarImageKey?: string | null };
  points: number;
  isLeader: boolean;
};

export type TeamRankingEntry = {
  rank: number;
  team: Pick<Team, "id" | "name" | "emblemEmoji">;
  totalPoints: number;
  members: TeamRankingMember[];
};

// -------------------------------------------------------
// イベント
// -------------------------------------------------------

export type EventType = "welcome_quest" | "visitor_invite_quest" | "coffee_meeting";

export type EventTypeTrigger = "one_on_one" | "meeting_attendance" | "display_only" | "on_action";
export type EventTypeRewardTarget = "participant" | "partner_of_related" | "none";
export type EventTypeCreatorRole = "admin" | "member";

export type EventTypeDefinition = {
  id: string;
  slug: string;
  name: string;
  description: string;
  emoji: string;
  triggerType: EventTypeTrigger;
  pointValue: number;
  rewardTarget: EventTypeRewardTarget;
  requiresTargetMember: number;
  creatorRole: EventTypeCreatorRole;
  linksToMeeting: number;
  linksToOneOnOne: number;
  titleColor?: string | null; typeEmoji?: string | null; // この種別のミーティング・定例会のタイトル文字の色（"#rrggbb"）。null = ふつうの色
  isSystem: number;
  isActive: number;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
};

export type EventCampaign = {
  id: string;
  type: EventType;
  title: string;
  description: string;
  startsAt: number;
  endsAt: number | null;
  relatedMemberId: string | null;
  relatedMemberIds?: string[] | null;
  multiplier: number | null;
  status: "active" | "ended" | "deleted";
  createdAt: number;
  updatedAt: number;
};

export type VisitorInvite = {
  id: string;
  memberId: string;
  visitorName: string;
  status: "pending" | "resolved";
  resolvedAt: number | null;
  pointsAwarded: number;
  createdAt: number;
};

// -------------------------------------------------------
// シーズン
// -------------------------------------------------------

export type Season = {
  id: string;
  name: string;
  theme: string;
  startsAt: number;
  endsAt: number | null;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
};

export type SeasonRankingEntry = {
  rank: number;
  member: Pick<Member, "id" | "name" | "furigana" | "emoji" | "bgColor" | "category">;
  points: number;
};

// -------------------------------------------------------
// バッジ
// -------------------------------------------------------

export type BadgeConditionType =
  | "first_1on1"
  | "members_collected_10"
  | "quest_master_10"
  | "real_card_5"
  | "monthly_mvp";

export type Badge = {
  id: string;
  name: string;
  emoji: string;
  description: string;
  conditionType: BadgeConditionType;
  conditionValue?: number;
  sortOrder: number;
};

export type MemberBadge = {
  id: string;
  memberId: string;
  badgeId: string;
  earnedAt: number;
  badge: Badge;
};

// -------------------------------------------------------
// ユーティリティ
// -------------------------------------------------------

export const AVATAR_BG_OPTIONS = [
  "bg-amber-100",
  "bg-emerald-100",
  "bg-rose-100",
  "bg-sky-100",
  "bg-violet-100",
  "bg-orange-100",
  "bg-teal-100",
  "bg-fuchsia-100",
] as const;

export type AvatarBgColor = (typeof AVATAR_BG_OPTIONS)[number];

// -------------------------------------------------------
// ホーム画面の「ミーティング/イベントカレンダー」
// GET /api/calendar/events の1件分
// -------------------------------------------------------

export type CalendarEventKind = "oneonone" | "meeting" | "series";
/** 自分の出欠。attending=参加予定 / absent=欠席 / declined=辞退 / none=未回答 */
export type CalendarEventMyStatus = "attending" | "maybe" | "absent" | "declined" | "none";

/** カレンダーの表示を絞る対象になる、ミーティング連携のイベント種別 */
export type CalendarTypeInfo = { id: string; name: string; emoji: string };

export type CalendarEvent = {
  key: string;              // 画面上の重複しない識別子
  kind: CalendarEventKind;  // oneonone=1to1 / meeting=通常ミーティング / series=定例会の開催回
  id: string;               // 種別ごとの識別子（1to1=セッションID or 予約ID、ミーティング/定例会=meetingId）
  title: string;
  titleColor?: string | null; typeEmoji?: string | null; // イベント種別で指定された、タイトル文字の色（"#rrggbb"。セミナーなどの強調表示）
  typeId?: string | null;   // ミーティング・定例会に付いているイベント種別のID（表示を絞るときに使う）
  startsAt: number;         // unix秒
  endsAt: number;           // unix秒
  isHost: boolean;          // 自分が主催者か（1to1では予約の主催側か）
  myStatus: CalendarEventMyStatus;
  partnerName: string | null; // 1to1の相手の名前
  isExternalGuest: boolean;   // 1to1の相手がビジター（チャプター外）か
  linkPath: string;         // タップしたときに開く画面のパス
};

// ---- 相手の紹介シート（略歴シート・GAINSシート・1to1シートの内容。登録した本人だけが見られる）----
export type ProfileSheetSubjectType = "member" | "contact";

export type ProfileSheetFields = {
  name: string;            // 名前
  furigana: string;        // ふりがな
  company: string;         // 会社・屋号
  title: string;           // 業種・肩書き
  oneononeDate: string;    // 1to1した日（"YYYY-MM-DD"。わからないときは空）
  expertise: string;       // 専門・強み
  wantedReferrals: string; // 紹介してほしい相手（理想のお客様）
  personality: string;     // 人柄・話題メモ
  contactInfo: string;     // 連絡手段
  tags: string[];          // タグ（「#」なしで保存）
  impression: string;      // 1to1をした自分から見た印象
  supplement: string;      // 補足情報（議事メモなど、決まった項目に入らないもの）
  companyUrl: string;      // 会社のホームページ（自動取得。編集可）
  companyDescription: string; // 会社の事業内容（自動取得。編集可）
};

/** 会社情報の自動取得の状況（'' = まだ） */
export type CompanyLookupStatus = "" | "pending" | "done" | "not_found" | "error";

export type ProfileSheet = ProfileSheetFields & {
  id: string;
  subjectType: ProfileSheetSubjectType;
  subjectId: string;
  companyLookupStatus: CompanyLookupStatus;
  companyLookupAt: number;
  createdAt: number;
  updatedAt: number;
};

// ---- 自分自身の略歴シート・GAINSシート・1to1シート（マイページで読み込む）----
/** 公開範囲。private = 自分だけ / members = ほかのメンバーも、自分の詳細画面で見られる */
export type SelfSheetVisibility = "private" | "members";

/** 自分のシートの項目（相手のメモ用の「1to1した日」「自分から見た印象」は、自分自身には意味がないので含めない） */
export type SelfSheetFields = Omit<ProfileSheetFields, "oneononeDate" | "impression">;

export type SelfSheet = SelfSheetFields & {
  visibility: SelfSheetVisibility;
  createdAt: number;
  updatedAt: number;
};

/** ほかのメンバーに見せるときの形。連絡手段は、1to1をしていない相手には空にして返す */
export type PublicSelfSheet = SelfSheetFields & { updatedAt: number; contactLocked: boolean };

/** 紹介できそうな人（相手がメンバーなら自分の外部人脈、相手が外部人脈ならメンバー）。登録した本人だけが見られる */
export type ProfileSheetLink = {
  id: string;
  kind: "contact" | "member";
  targetId: string;
  name: string;
  emoji: string | null;      // メンバーのときだけ
  bgColor: string | null;
  subtitle: string;          // 会社・専門など
  reason: string;
  starred: boolean;          // 重点（有望）のチェック
  source: "ai" | "manual";
};

export type ProfileSheetLinksResponse = {
  links: ProfileSheetLink[];
  run: { status: "running" | "done" | "error"; message: string; updatedAt: number } | null;
};

/** 「略歴・GAINS・1to1資料の要約からさがす」：自分の外部人脈の資料メモで「メンバーの誰に紹介できそうか」に挙がっているメンバー */
export type SheetReferralMember = {
  id: string;
  name: string;
  emoji: string;
  bgColor: string;
  category: string;
  /** そのメンバーに紹介できそうな、自分の外部人脈の人数 */
  count: number;
};

/** そのメンバーに紹介できそうな外部人脈（1人ぶん）。登録した本人だけが見られる */
export type SheetReferralCandidate = {
  linkId: string;
  memberId: string;
  contactId: string;
  name: string;
  company: string;
  specialty: string;
  note: string;
  businessSummary: string;
  reason: string;          // 紹介できそうな理由
  starred: boolean;        // 重点（有望）のチェック
  source: "ai" | "manual";
  /** 資料メモ（略歴・GAINS・1to1資料の要約）の内容。登録がなければ null。連絡手段は含めない */
  sheet: {
    title: string; oneononeDate: string; expertise: string; wantedReferrals: string; personality: string;
    impression: string; supplement: string; companyDescription: string; tags: string[];
  } | null;
};


/** 保存した「紹介する予定」（外部人脈 → メンバーの組み合わせ。登録した本人だけが見られる） */
export type ReferralPlan = {
  id: string;
  contactId: string;
  contactName: string;
  contactCompany: string;
  memberId: string;
  memberName: string;
  memberEmoji: string;
  memberBgColor: string;
  /** 紹介できそうな理由（保存したときの内容） */
  reason: string;
  /** 紹介する期限（unix秒） */
  dueAt: number;
  /** ステータス（未着手/打診中/ご紹介/完了/辞退/保留） */
  status: ReferralPlanStatus;
  /** 終了（完了・辞退・保留）にした日時（unix秒）。まだ追いかけている予定は null */
  completedAt: number | null;
  /** Googleタスクにも保存してあるか */
  googleTask: boolean;
};
