// =============================================================
// Drizzle ORM スキーマ定義 (D1/SQLite)
// =============================================================
import { sqliteTable, text, integer, real, primaryKey, uniqueIndex, index } from "drizzle-orm/sqlite-core";

export const members = sqliteTable("members", {
  id:                  text("id").primaryKey(),
  email:               text("email").notNull().unique(),
  name:                text("name").notNull(),
  furigana:            text("furigana").notNull().default(""),
  romaji:              text("romaji"),
  emoji:               text("emoji").notNull().default("🙂"),
  bgColor:             text("bg_color").notNull().default("bg-amber-100"),
  company:             text("company"),
  role:                text("role"),
  phone:               text("phone"),
  address:             text("address"),
  characterKey:        text("character_key"),
  category:            text("category").notNull().default(""),
  bigCategoryId:       text("big_category_id"), // 大カテゴリー（member_big_categories.id。未設定は null）
  bigCategoryRequestId:   text("big_category_request_id"),   // 本人が希望している大カテゴリー（管理者が見て割り当てを変える）
  bigCategoryRequestNote: text("big_category_request_note"), // 希望の理由・ひとこと
  businessDescription: text("business_description").notNull().default(""),
  skills:              text("skills").notNull().default("[]"),  // JSON
  qrCodeUrl:           text("qr_code_url"),
  facebookUrl:         text("facebook_url"),
  linkedinUrl:         text("linkedin_url"),
  instagramUrl:        text("instagram_url"),
  customFields:        text("custom_fields").default("{}"),
  cardImageKey:        text("card_image_key"),
  avatarImageKey:      text("avatar_image_key"),
  timezone:            text("timezone"),
  status:              text("status").notNull().default("pending"), // 'pending' | 'active' | 'guest' | 'on_leave' | 'rejected' | 'deleted'
  approvedAt:          integer("approved_at"),
  // 初めてのログイン時の「ようこそ」通知・メールを配信した時刻（NULL = まだ）
  firstLoginWelcomedAt: integer("first_login_welcomed_at"),
  createdAt:           integer("created_at").notNull(),
  updatedAt:           integer("updated_at").notNull(),

  // 個人用カラーテーマ（null = アプリ全体のテーマに従う）
  personalTheme:       text("personal_theme"),
  // ホームのカレンダーの見た目（null = スタンダード）。値は shared/calendar-design.ts
  calendarDesign:      text("calendar_design"),
  // Google連携・Zoom連携を「使わない」と選んだ日時（ISO文字列）。記録があるあいだは、自動で連携の案内を出さない
  googleSetupSkippedAt: text("google_setup_skipped_at"),
  zoomSetupSkippedAt:   text("zoom_setup_skipped_at"),
  // 会議ツールの選び方: 'choose'（相手に選んでもらう）| 'google_meet' | 'zoom'（相手には選ばせず、常にそのツールを使う）
  conferencePreference: text("conference_preference").notNull().default("choose"),

  // ビジネスコミュニティ（用語は card_designs.term_business_community でチャプターごとにカスタマイズ可能。
  // 例: 白樺チャプターでは「BNI」）への入会日（"YYYY-MM-DD"形式）。日にちは正確でなくてもよく、
  // 年月さえ合っていればよい（日は覚えている範囲・仮の値でよい）。
  businessCommunityJoinedDate: text("business_community_joined_date"),

  // 所在地（都道府県）。会社名・屋号（または名刺の住所）から自動で入力し、本人・管理者が手で直すこともできる
  prefecture:          text("prefecture"),
  prefectureStatus:    text("prefecture_status").notNull().default("pending"), // 'pending' | 'processing' | 'done' | 'not_found' | 'manual' | 'error'
  prefectureClaimedAt: integer("prefecture_claimed_at"),
});

export const admins = sqliteTable("admins", {
  id:        text("id").primaryKey(),
  email:     text("email").notNull().unique(),
  name:      text("name").notNull(),
  role:      text("role").notNull().default("admin"),
  createdAt: integer("created_at").notNull(),
});

// メンバーへの追加ロール付与（パイロット枠・パワーチームコーディネーター等）
export const memberRoles = sqliteTable(
  "member_roles",
  {
    id:        text("id").primaryKey(),
    memberId:  text("member_id").notNull(),
    role:      text("role").notNull(), // 'pilot' | 'power_team_coordinator'
    grantedBy: text("granted_by").notNull(),
    grantedAt: integer("granted_at").notNull(),
    revokedAt: integer("revoked_at"),
  },
  (t) => [uniqueIndex("uniq_member_role").on(t.memberId, t.role)]
);

// ---- 大カテゴリー（メンバーの大きな分類。マイグレーション 0132） ----
export const memberBigCategories = sqliteTable(
  "member_big_categories",
  {
    id:        text("id").primaryKey(),
    name:      text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_member_big_categories_name").on(t.name)]
);

// ---- 人脈検索の専門分野のカテゴリー分けを、管理者が手動で直した結果（専門分野ごとに1行） ----
export const specialtyCategoryOverrides = sqliteTable("specialty_category_overrides", {
  specialty:   text("specialty").primaryKey(),
  categoryKey: text("category_key").notNull(), // shared/specialty-categories.ts のカテゴリーkey
  updatedAt:   integer("updated_at").notNull(),
});

// ---- サポートチーム（運営を支える役割） ----
export const supportRoles = sqliteTable("support_roles", {
  id:          text("id").primaryKey(),
  name:        text("name").notNull(),
  description: text("description").notNull().default(""),
  sortOrder:   integer("sort_order").notNull().default(0),
  createdAt:   integer("created_at").notNull(),
});

export const supportRoleMembers = sqliteTable(
  "support_role_members",
  {
    id:        text("id").primaryKey(),
    roleId:    text("role_id").notNull(),
    memberId:  text("member_id").notNull(),
    isLeader:  integer("is_leader").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_support_role_member").on(t.roleId, t.memberId)]
);

export const supportRolePermissions = sqliteTable(
  "support_role_permissions",
  {
    id:         text("id").primaryKey(),
    roleId:     text("role_id").notNull(),
    permission: text("permission").notNull(),
    leaderOnly: integer("leader_only").notNull().default(0),
    createdAt:  integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_support_role_permission").on(t.roleId, t.permission)]
);

// ---- 協働マップ ----

export const collaborationLinks = sqliteTable(
  "collaboration_links",
  {
    id:             text("id").primaryKey(),
    memberLowId:    text("member_low_id").notNull(),   // 2名を辞書順で正規化した小さい方
    memberHighId:   text("member_high_id").notNull(),
    oneOnOneCount:  integer("one_on_one_count").notNull().default(0),
    lastActivityAt: integer("last_activity_at"),
    possibleLow:    integer("possible_low").notNull().default(0),
    possibleHigh:   integer("possible_high").notNull().default(0),
    referralLow:    integer("referral_low").notNull().default(0),
    referralHigh:   integer("referral_high").notNull().default(0),
    promptedCountLow:  integer("prompted_count_low").notNull().default(0),  // このoneOnOneCountまで確認済み(low側)
    promptedCountHigh: integer("prompted_count_high").notNull().default(0), // このoneOnOneCountまで確認済み(high側)
    stage:          text("stage").notNull().default("one"),    // 'one' | 'seed' | 'loose'
    stalled:        text("stalled").notNull().default("active"), // 'active' | 'stalled' | 'intervene'
    createdAt:      integer("created_at").notNull(),
    updatedAt:      integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_collab_link").on(t.memberLowId, t.memberHighId)]
);

export const collabTeams = sqliteTable("collab_teams", {
  id:        text("id").primaryKey(),
  name:      text("name").notNull(),
  type:      text("type").notNull(), // 'loose' | 'power'
  createdBy: text("created_by").notNull(),
  createdAt: integer("created_at").notNull(),
  archived:  integer("archived").notNull().default(0),
});

export const collabTeamMembers = sqliteTable(
  "collab_team_members",
  {
    id:           text("id").primaryKey(),
    teamId:       text("team_id").notNull(),
    memberId:     text("member_id").notNull(),
    status:       text("status").notNull(), // 'active' | 'pending' | 'declined'
    invitedBy:    text("invited_by"),
    respondedAt:  integer("responded_at"),
    createdAt:    integer("created_at").notNull(),
    prospectId:   text("prospect_id"), // 募集人材への「興味あり」の場合、その募集人材のID
  },
  (t) => [uniqueIndex("uniq_collab_team_member").on(t.teamId, t.memberId)]
);

// チームの「次回までのアクション」。特定の投稿に紐づく一時的なメモではなく、
// 完了するまでチームに永続する（毎回の活動投稿で未完了分を引き継いで表示する）。
export const collabTeamActionItems = sqliteTable("collab_team_action_items", {
  id:               text("id").primaryKey(),
  teamId:           text("team_id").notNull(),
  task:             text("task").notNull(),
  assigneeMemberId: text("assignee_member_id"),
  dueDate:          text("due_date"), // "YYYY-MM-DD"（任意）
  visibility:       text("visibility").notNull().default("team"), // 'team' | 'chapter' | 'private'（投稿本文とは別に個別設定できる）
  completed:        integer("completed").notNull().default(0),
  completedAt:      integer("completed_at"),
  createdByPostId:  text("created_by_post_id"), // 起票のきっかけになった投稿（履歴用、任意）
  createdAt:        integer("created_at").notNull(),
  updatedAt:        integer("updated_at").notNull(),
});

// ---- 活動と記録（協働の投稿・シェアストーリー）----

export const collaborationPosts = sqliteTable("collaboration_posts", {
  id:          text("id").primaryKey(),
  authorId:    text("author_id").notNull(),
  contextType: text("context_type").notNull(),               // 'link' | 'team'
  linkId:      text("link_id"),
  teamId:      text("team_id"),
  visibility:  text("visibility").notNull().default("chapter"), // 'team' | 'chapter' | 'private'
  isPrivate:   integer("is_private").notNull().default(0),
  stageAtPost: text("stage_at_post"),                          // 'seed' | 'loose' | 'power'
  source:      text("source").notNull().default("user"),       // 'user' | 'meeting' | 'growth' | 'system'
  body:        text("body"),
  createdAt:   integer("created_at").notNull(),
  updatedAt:   integer("updated_at").notNull(),
  deletedAt:   integer("deleted_at"),
});

export const collaborationPostMembers = sqliteTable(
  "collaboration_post_members",
  {
    postId:   text("post_id").notNull(),
    memberId: text("member_id").notNull(),
  },
  (t) => [uniqueIndex("uniq_collab_post_member").on(t.postId, t.memberId)]
);

export const collaborationPostReactions = sqliteTable(
  "collaboration_post_reactions",
  {
    id:        text("id").primaryKey(),
    postId:    text("post_id").notNull(),
    memberId:  text("member_id").notNull(),
    type:      text("type").notNull(), // 'ouen' | 'shokai' | 'join'
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_collab_post_reaction").on(t.postId, t.memberId, t.type)]
);

export const collaborationComments = sqliteTable("collaboration_comments", {
  id:        text("id").primaryKey(),
  postId:    text("post_id").notNull(),
  authorId:  text("author_id").notNull(),
  body:      text("body").notNull(),
  createdAt: integer("created_at").notNull(),
  deletedAt: integer("deleted_at"),
});

export const collaborationCommentReactions = sqliteTable(
  "collaboration_comment_reactions",
  {
    id:        text("id").primaryKey(),
    commentId: text("comment_id").notNull(),
    memberId:  text("member_id").notNull(),
    type:      text("type").notNull().default("like"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_collab_comment_reaction").on(t.commentId, t.memberId, t.type)]
);

// メンバーごとの「協働の活動タイムラインを最後に見た日時」（新着バッジの算出に使う）
export const collabActivityReads = sqliteTable("collab_activity_reads", {
  memberId:   text("member_id").primaryKey(),
  lastReadAt: integer("last_read_at").notNull(),
});

// 「紹介できそう」「私も参加したい」リアクション時のメッセージ通知（宛先ごとに1行）
export const collabReactionNotifications = sqliteTable("collab_reaction_notifications", {
  id:           text("id").primaryKey(),
  postId:       text("post_id").notNull(),
  reactionType: text("reaction_type").notNull(), // 'shokai' | 'join'
  reactorId:    text("reactor_id").notNull(),
  memberId:     text("member_id").notNull(),
  message:      text("message").notNull(),
  readAt:       integer("read_at"),
  createdAt:    integer("created_at").notNull(),
});

export const shareStories = sqliteTable("share_stories", {
  id:          text("id").primaryKey(),
  teamId:      text("team_id"),
  seasonId:    text("season_id"),
  authorId:    text("author_id").notNull(),
  title:       text("title").notNull(),
  summary:     text("summary"),
  presentedOn: integer("presented_on"),
  visibility:  text("visibility").notNull().default("chapter"), // 'team' | 'chapter' | 'private'
  createdAt:   integer("created_at").notNull(),
  updatedAt:   integer("updated_at").notNull(),
  deletedAt:   integer("deleted_at"),
});

export const shareStoryAttachments = sqliteTable("share_story_attachments", {
  id:        text("id").primaryKey(),
  storyId:   text("story_id").notNull(),
  kind:      text("kind").notNull(), // 'slide' | 'video' | 'minutes' | 'photo' | 'link'
  label:     text("label").notNull(),
  url:       text("url"),
  fileKey:   text("file_key"),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const shareStoryMembers = sqliteTable(
  "share_story_members",
  {
    storyId:  text("story_id").notNull(),
    memberId: text("member_id").notNull(),
  },
  (t) => [uniqueIndex("uniq_share_story_member").on(t.storyId, t.memberId)]
);

// ---- 人脈レイヤー（外部人脈）----
// 連絡先情報（メール・電話・住所・SNS）は設計上そもそも保持しない。
// 名前・専門分野・会社名/屋号・備考のみを扱う。

export const externalContacts = sqliteTable("external_contacts", {
  id:            text("id").primaryKey(),
  ownerMemberId: text("owner_member_id").notNull(),
  name:          text("name").notNull(),
  specialty:     text("specialty"),                            // 専門分野
  company:       text("company"),                              // 会社名/屋号
  note:          text("note"),                                 // 備考（自由記述）
  visibility:    text("visibility").notNull().default("existence"), // 'private' | 'existence' | 'full'
  // メールアドレス（任意）。招待メールの送り先にだけ使う。登録した本人以外には、どの画面・AIにも渡さない
  email:         text("email"),
  // SNSのつながり（任意）。その人を見分けられるURLまたはID。メールアドレスと同じく、登録した本人以外には、どの画面・AIにも渡さない
  snsMessenger:  text("sns_messenger"), // Facebookメッセンジャー
  snsLinkedin:   text("sns_linkedin"),  // LinkedIn
  snsLine:       text("sns_line"),      // LINE
  source:        text("source").notNull().default("manual"),   // 'manual' | 'generic' | 'eight'
  createdAt:     integer("created_at").notNull(),
  updatedAt:     integer("updated_at").notNull(),

  // 会社名からWeb検索で自動生成する事業概要（登録時に生成。名前・会社名の公開設定とは無関係に生成する）
  businessSummary:            text("business_summary"),          // 一覧表示用の一言概要
  businessSummaryDetail:      text("business_summary_detail"),   // 詳細表示用のより詳しい説明
  businessSummaryStatus:      text("business_summary_status").notNull().default("pending"), // 'pending' | 'processing' | 'done' | 'not_found' | 'skipped' | 'error'
  businessSummaryGeneratedAt: integer("business_summary_generated_at"),
  businessSummaryClaimedAt:   integer("business_summary_claimed_at"), // 'processing'に切り替えた時刻。一定時間が経っても完了しない行を再取得するために使う

  // 会社名・屋号の所在地（都道府県）。登録時に会社名からWeb検索で自動入力し、手で直すこともできる
  prefecture:          text("prefecture"),
  prefectureStatus:    text("prefecture_status").notNull().default("pending"), // 'pending' | 'processing' | 'done' | 'not_found' | 'manual' | 'error'
  prefectureClaimedAt: integer("prefecture_claimed_at"),
});

export const externalContactFavorites = sqliteTable("external_contact_favorites", {
  id:        text("id").primaryKey(),
  memberId:  text("member_id").notNull(),   // お気に入りした本人
  contactId: text("contact_id").notNull(),  // 対象の人脈（他人の人脈も自分の人脈も可）
  createdAt: integer("created_at").notNull(),
});

// 人脈の「関係性」（BNI・倫理法人会・前職の同僚 等）は複数所属できるため多対多で持つ
export const externalContactRelationships = sqliteTable("external_contact_relationships", {
  id:           text("id").primaryKey(),
  contactId:    text("contact_id").notNull(),
  relationship: text("relationship").notNull(),
  createdAt:    integer("created_at").notNull(),
});

export const collabIntroRequests = sqliteTable("collab_intro_requests", {
  id:            text("id").primaryKey(),
  contactId:     text("contact_id").notNull(),
  ownerMemberId: text("owner_member_id").notNull(),
  requesterId:   text("requester_id").notNull(),
  message:       text("message"),
  status:        text("status").notNull().default("pending"), // 'pending' | 'handled'
  createdAt:     integer("created_at").notNull(),
  respondedAt:   integer("responded_at"),
});

// ---- ご縁さがし（金の卵・金のガチョウ） ----
// メンバーが登録する「たどり着きたい理想の案件・お客様（卵）」と
// 「その卵を継続的に運んでくれる立場の人（ガチョウ）」。各メンバー最大15件ずつ（route側でバリデーション）。

export const goldenEggs = sqliteTable("golden_eggs", {
  id:          text("id").primaryKey(),
  memberId:    text("member_id").notNull(),
  description: text("description").notNull(),  // どんな企業か（必須・AI分析の主入力）
  issue:       text("issue"),                   // 相手が抱える課題
  priceRange:  text("price_range"),             // 想定単価帯
  region:      text("region"),                  // 地域
  createdAt:   integer("created_at").notNull(),
  updatedAt:   integer("updated_at").notNull(),
});

export const goldenGeese = sqliteTable("golden_geese", {
  id:                 text("id").primaryKey(),
  memberId:           text("member_id").notNull(),
  description:        text("description").notNull(), // どんな立場の人か（必須・AI分析の主入力）
  contactHypothesis:  text("contact_hypothesis"),     // なぜ卵を持ちうるか（接点仮説）
  priority:           text("priority"),               // '高' | '中' | '低'
  createdAt:          integer("created_at").notNull(),
  updatedAt:          integer("updated_at").notNull(),
});

// ご縁さがしの検索履歴。AIコストをかけて検索した結果を保存し、再度開いた際は
// 再検索せず保存済みの結果をそのまま表示する。resultJson内の各結果カードには
// cardId・goodMatch（「良いご縁だった」フラグ、本人のみ有効）を含めて保存する。
export const enishiSearchHistory = sqliteTable("enishi_search_history", {
  id:         text("id").primaryKey(),
  memberId:   text("member_id").notNull(),
  mode:       text("mode").notNull(),        // 'for-me' | 'giver'
  title:      text("title").notNull(),       // 実施日時・内容がわかるタイトル（保存時に生成）
  paramsJson: text("params_json").notNull(), // 検索時に指定した条件（参考情報）
  resultJson: text("result_json").notNull(), // 検索結果一式（カードごとのcardId・goodMatchを含む）
  createdAt:  integer("created_at").notNull(),
});

// 「私のご縁」「人脈をさがす」を裏で実行するための検索ジョブ。終わったら履歴に保存し、通知する
export const enishiSearchJobs = sqliteTable("enishi_search_jobs", {
  id:            text("id").primaryKey(),
  memberId:      text("member_id").notNull(),
  mode:          text("mode").notNull(),            // 'for-me' | 'contact-search'
  paramsJson:    text("params_json").notNull(),
  stage:         text("stage").notNull().default("prepare"), // 'prepare' | 'match' | 'members' | 'collab' | 'finalize'
  status:        text("status").notNull().default("running"), // 'running' | 'done' | 'error'
  stageAttempts: integer("stage_attempts").notNull().default(0),
  totalBatches:  integer("total_batches").notNull().default(0),
  doneBatches:   integer("done_batches").notNull().default(0),
  failedBatches: integer("failed_batches").notNull().default(0),
  truncated:     integer("truncated").notNull().default(0),
  membersJson:   text("members_json"),
  collabJson:    text("collab_json"),
  historyId:     text("history_id"),
  resultCount:   integer("result_count"),
  errorMessage:  text("error_message"),
  claimedAt:     integer("claimed_at"),
  createdAt:     integer("created_at").notNull(),
  updatedAt:     integer("updated_at").notNull(),
});

export const enishiSearchJobBatches = sqliteTable("enishi_search_job_batches", {
  jobId:            text("job_id").notNull(),
  idx:              integer("idx").notNull(),
  candidateIdsJson: text("candidate_ids_json").notNull(),
  status:           text("status").notNull().default("pending"), // 'pending' | 'processing' | 'done' | 'failed'
  attempts:         integer("attempts").notNull().default(0),
  matchesJson:      text("matches_json"),
  lastError:        text("last_error"), // 直近の失敗の理由（失敗が多いときの、管理者へのお知らせに使う）
}, (t) => [primaryKey({ columns: [t.jobId, t.idx] })]);

// 「共有」：自分だけ／チームだけのものを、読み取り専用で他の人に見せる。行がない状態が「自分だけ」
export const contentShares = sqliteTable("content_shares", {
  id:            text("id").primaryKey(),
  kind:          text("kind").notNull(),        // 'team_profile' | 'contacts' | 'team_draft' | 'enishi_result'
  subjectId:     text("subject_id").notNull(),
  ownerMemberId: text("owner_member_id").notNull(),
  scope:         text("scope").notNull(),       // 'selected' | 'members' | 'link'
  linkToken:     text("link_token"),
  createdAt:     integer("created_at").notNull(),
  updatedAt:     integer("updated_at").notNull(),
}, (t) => [uniqueIndex("uniq_content_share_subject").on(t.kind, t.subjectId), uniqueIndex("uniq_content_share_token").on(t.linkToken)]);

export const contentShareTargets = sqliteTable("content_share_targets", {
  shareId:    text("share_id").notNull(),
  targetType: text("target_type").notNull(),    // 'member' | 'guild' | 'collab_team'
  targetId:   text("target_id").notNull(),
}, (t) => [primaryKey({ columns: [t.shareId, t.targetType, t.targetId] })]);

// 「私のご縁」検索で「このご縁で繋がりました」とチェックされた人脈。立てた本人の今後の
// 検索候補から除外するために使う（本人のみに有効・他ユーザーの検索結果には影響しない）。
export const enishiTransactedContacts = sqliteTable("enishi_transacted_contacts", {
  id:        text("id").primaryKey(),
  memberId:  text("member_id").notNull(),
  contactId: text("contact_id").notNull(),
  createdAt: integer("created_at").notNull(),
});

// 「私のご縁」検索で「今後の表示は不要です」とチェックされた人脈。「このご縁で繋がりました」とは
// 別の理由（繋がった実績はないが、単純に今後表示してほしくない）として記録を分けるための別テーブル。
// 立てた本人の今後の検索候補から除外する（本人のみに有効・他ユーザーの検索結果には影響しない）。
export const enishiHiddenContacts = sqliteTable("enishi_hidden_contacts", {
  id:        text("id").primaryKey(),
  memberId:  text("member_id").notNull(),
  contactId: text("contact_id").notNull(),
  createdAt: integer("created_at").notNull(),
});

// 「貢献のご縁」検索で「紹介しました」とチェックされた組み合わせ（自分の人脈×相手の金の卵/ガチョウ）。
// 同じ組み合わせを立てた本人の今後の検索結果から除外する（人脈自体・相手の卵/ガチョウ自体は
// 他の組み合わせでは引き続き候補になり得るため、ペア単位で記録する）。
export const enishiIntroducedContacts = sqliteTable("enishi_introduced_contacts", {
  id:          text("id").primaryKey(),
  memberId:    text("member_id").notNull(),
  myContactId: text("my_contact_id").notNull(),
  candidateId: text("candidate_id").notNull(),
  createdAt:   integer("created_at").notNull(),
});

// 手入力でのメンバー登録時、プロフィール入力後にメールアドレスの所有確認を行うためのトークン
export const emailVerifications = sqliteTable("email_verifications", {
  token:      text("token").primaryKey(),
  email:      text("email").notNull(),
  verifiedAt: integer("verified_at"),
  expiresAt:  integer("expires_at").notNull(),
  createdAt:  integer("created_at").notNull(),
});

// メンバー本人によるメールアドレス変更の申請（新しいアドレスに届く確認リンクのトークン）
export const emailChangeRequests = sqliteTable("email_change_requests", {
  token:     text("token").primaryKey(),
  memberId:  text("member_id").notNull(),
  newEmail:  text("new_email").notNull(),
  expiresAt: integer("expires_at").notNull(),
  usedAt:    integer("used_at"),
  createdAt: integer("created_at").notNull(),
});

// メンバーのアクセス記録（アプリを開いたときに1行。5分以内の連続アクセスは記録しない）
export const accessLogs = sqliteTable("access_logs", {
  id:        integer("id").primaryKey({ autoIncrement: true }),
  memberId:  text("member_id").notNull(),
  createdAt: integer("created_at").notNull(),
});

// メンバーが画面を開いた記録（ホーム・ミーティング・通知などの情報参照。同じ画面の5分以内の連続閲覧は記録しない）
export const screenViews = sqliteTable("screen_views", {
  id:        integer("id").primaryKey({ autoIncrement: true }),
  memberId:  text("member_id").notNull(),
  screen:    text("screen").notNull(),
  createdAt: integer("created_at").notNull(),
});

// 協働チームの「検討中のチーム案」（作った本人だけに見えるローカルな案）
export const teamDrafts = sqliteTable("team_drafts", {
  id:               text("id").primaryKey(),
  ownerMemberId:    text("owner_member_id").notNull(),
  title:            text("title").notNull(),
  goal:             text("goal").notNull().default(""),
  ideasJson:        text("ideas_json"),
  ideasGeneratedAt: integer("ideas_generated_at"),
  createdAt:        integer("created_at").notNull(),
  updatedAt:        integer("updated_at").notNull(),
});

export const teamDraftMembers = sqliteTable(
  "team_draft_members",
  {
    id:        text("id").primaryKey(),
    draftId:   text("draft_id").notNull(),
    kind:      text("kind").notNull(), // 'member' | 'contact'
    refId:     text("ref_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_team_draft_member").on(t.draftId, t.kind, t.refId)]
);

// チームプロフィール（チーム案・緩いチーム・パワーチーム共通）。subjectType: 'draft' | 'team'
export const teamProfiles = sqliteTable(
  "team_profiles",
  {
    id:              text("id").primaryKey(),
    subjectType:     text("subject_type").notNull(),
    subjectId:       text("subject_id").notNull(),
    businessTitle:   text("business_title").notNull().default(""),
    summary:         text("summary").notNull().default(""),
    targetCustomers: text("target_customers").notNull().default(""),
    goal:            text("goal").notNull().default(""),
    firstStepsJson:  text("first_steps_json").notNull().default("[]"),
    rolesJson:       text("roles_json").notNull().default("{}"), // { "m:<id>" | "c:<id>" | "t:<id>": 役割 }
    isProvisional:   integer("is_provisional").notNull().default(0), // 1 = AIが仮に作った内容（リーダーの確認待ち）
    backfillStatus:  text("backfill_status"),                       // 'generating' | 'done' | 'failed'
    backfillAt:      integer("backfill_at"),
    confirmedAt:     integer("confirmed_at"),
    updatedBy:       text("updated_by"),
    createdAt:       integer("created_at").notNull(),
    updatedAt:       integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_team_profile_subject").on(t.subjectType, t.subjectId)]
);

// AIによる再検討の提案の履歴
export const teamProfileProposals = sqliteTable("team_profile_proposals", {
  id:               text("id").primaryKey(),
  subjectType:      text("subject_type").notNull(),
  subjectId:        text("subject_id").notNull(),
  createdBy:        text("created_by").notNull(),
  perspectivesJson: text("perspectives_json").notNull().default("[]"),
  note:             text("note").notNull().default(""),
  proposalJson:     text("proposal_json").notNull(),
  appliedJson:      text("applied_json").notNull().default("{}"),
  status:           text("status").notNull().default("open"), // 'open' | 'closed'
  baseUpdatedAt:    integer("base_updated_at").notNull(),
  createdAt:        integer("created_at").notNull(),
});

// 候補（メンバー・外部人脈）と募集人材
export const teamProspects = sqliteTable(
  "team_prospects",
  {
    id:               text("id").primaryKey(),
    subjectType:      text("subject_type").notNull(),
    subjectId:        text("subject_id").notNull(),
    kind:             text("kind").notNull(), // 'member' | 'contact' | 'talent'
    refId:            text("ref_id"),
    ownerMemberId:    text("owner_member_id"),
    locked:           integer("locked").notNull().default(0),
    talentTitle:      text("talent_title"),
    talentProfile:    text("talent_profile"),
    talentReason:     text("talent_reason"),
    published:        integer("published").notNull().default(0),
    filledByMemberId: text("filled_by_member_id"),
    filledAt:         integer("filled_at"),
    addedBy:          text("added_by"),
    source:           text("source").notNull().default("manual"), // 'ai'（AIが提案した人）| 'manual'（自分で追加した人）
    createdAt:        integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_team_prospect_ref").on(t.subjectType, t.subjectId, t.kind, t.refId)]
);

// 他のメンバーの役割を書き換える提案（リーダーの承認待ち）
export const teamRoleRequests = sqliteTable("team_role_requests", {
  id:           text("id").primaryKey(),
  teamId:       text("team_id").notNull(),
  targetKey:    text("target_key").notNull(),
  requestedBy:  text("requested_by").notNull(),
  proposedRole: text("proposed_role").notNull(),
  status:       text("status").notNull().default("pending"), // 'pending' | 'approved' | 'rejected'
  decidedBy:    text("decided_by"),
  decidedAt:    integer("decided_at"),
  createdAt:    integer("created_at").notNull(),
});

// チームの歩み
export const teamMilestones = sqliteTable("team_milestones", {
  id:        text("id").primaryKey(),
  teamId:    text("team_id").notNull(),
  type:      text("type").notNull(),
  refId:     text("ref_id"),
  createdAt: integer("created_at").notNull(),
});

export const authSessions = sqliteTable("auth_sessions", {
  id:        text("id").primaryKey(),
  userId:    text("user_id").notNull(),
  userType:  text("user_type").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const connections = sqliteTable(
  "connections",
  {
    id:                     text("id").primaryKey(),
    fromMemberId:           text("from_member_id").notNull(),
    toMemberId:             text("to_member_id").notNull(),
    status:                 text("status").notNull().default("none"),
    oneOnOneRequestedAt:    integer("one_on_one_requested_at"),
    oneOnOneAcceptedAt:     integer("one_on_one_accepted_at"),
    oneOnOneCompletedAt:    integer("one_on_one_completed_at"),
    realCardReceivedAt:     integer("real_card_received_at"),
  },
  (t) => [uniqueIndex("uniq_conn").on(t.fromMemberId, t.toMemberId)]
);

export const oneOnOneSessions = sqliteTable("one_on_one_sessions", {
  id:                   text("id").primaryKey(),
  requesterId:          text("requester_id").notNull(),
  responderId:          text("responder_id").notNull(),
  status:               text("status").notNull().default("pending"),
  requestedAt:          integer("requested_at").notNull(),
  respondedAt:          integer("responded_at"),
  scheduledFor:         integer("scheduled_for"),
  requesterCompletedAt: integer("requester_completed_at"),
  responderCompletedAt: integer("responder_completed_at"),
  completedAt:          integer("completed_at"),
  responseToken:        text("response_token"),
  manualConferenceUrl:  text("manual_conference_url"),
  autoTransitionReason: text("auto_transition_reason"), // "candidates_expired" | "date_passed" | null(手動操作)。"pending_timeout"は廃止済み（過去データにのみ残る）
  // 通常申込（相手が公開予約URLで日時を選ぶ方式）で、申込者がこの1件だけに指定したタイトル・所要時間・メッセージ。
  // 公開予約ページ全体の既定値（member_scheduling_settings）は変更せず、このリンク経由の予約にのみ適用する。
  customTitle:            text("custom_title"),
  customDurationMinutes:  integer("custom_duration_minutes"),
  customNote:             text("custom_note"),
  // 自動完了（実施日から1週間経過）した1to1について、本人が「1to1の振り返り」
  // （協業の可能性・リファーラルの可能性）を確認済みかどうか。手動完了時はそもそも
  // ホーム画面で振り返りを促さないため、このセッションが対象にする側だけを記録する。
  requesterReviewedAt:    integer("requester_reviewed_at"),
  responderReviewedAt:    integer("responder_reviewed_at"),

  // 日程の決め方: 'public_url'（申込者の公開予約URLから相手が選ぶ・従来方式） | 'candidates'（申込者が2〜20件の候補日を提示し、相手が選ぶ） | 'common_slots'（二人の空き時間を探して決める）
  arrangementMethod:       text("arrangement_method").notNull().default("public_url"),
  selectedCandidateSlotId: text("selected_candidate_slot_id"), // one_on_one_candidate_slots.id
  // 相手が候補日から日時を選んだときに添えた一言コメント（申込者に表示する）
  selectedComment:         text("selected_comment"),
  // 会議URLの状態: null（従来通り・URL未確認）| 'none'（あえて「URLなし」を選んだ） | 'unresolved'（自動発行を試みたが失敗した）
  conferenceUrlStatus:     text("conference_url_status"),
  // 申込時に選んだ1to1イベント（ポイントはイベントに設定）。null は従来どおり（シーズン設定のポイント）
  eventCampaignId:         text("event_campaign_id"),
});

// arrangementMethod='candidates' の1to1申込で、申込者があらかじめ提示する候補日時（2〜5件）
export const oneOnOneCandidateSlots = sqliteTable("one_on_one_candidate_slots", {
  id:                text("id").primaryKey(),
  oneOnOneSessionId: text("one_on_one_session_id").notNull(),
  startsAt:          integer("starts_at").notNull(), // unix秒（one_on_one_sessions.scheduled_forと同じ単位）
  endsAt:            integer("ends_at").notNull(),
  sortOrder:         integer("sort_order").notNull().default(0),
  createdAt:         integer("created_at").notNull(),
});

// 外部ゲスト（未登録者）を名前・メールで指定して招待する1to1。
// one_on_one_sessions は responder_id が NOT NULL（メンバー前提）のため流用せず、別テーブルとして持つ。
export const oneOnOneGuestInvites = sqliteTable("one_on_one_guest_invites", {
  id:                    text("id").primaryKey(),
  hostMemberId:          text("host_member_id").notNull(),
  guestName:             text("guest_name").notNull(),
  guestEmail:            text("guest_email").notNull(),
  token:                 text("token").notNull().unique(), // 発行後ローテーションしない（1人のゲストに送った1本のリンクを維持する）
  arrangementMethod:     text("arrangement_method").notNull(), // 'public_url' | 'candidates'
  status:                text("status").notNull().default("pending"), // 'pending' | 'selected' | 'cancelled' | 'expired'
  expiresAt:             integer("expires_at").notNull(),
  customTitle:           text("custom_title"),
  customDurationMinutes: integer("custom_duration_minutes"),
  customNote:            text("custom_note"),
  selectedSlotId:        text("selected_slot_id"), // one_on_one_guest_invite_candidate_slots.id
  resultingBookingId:    text("resulting_booking_id"), // bookings.id
  eventCampaignId:       text("event_campaign_id"), // 招待時に選んだ「ビジターとの1to1」イベント
  contactId:             text("contact_id"), // 招待時に選んだ、登録済みの外部人脈（external_contacts.id）。同じ方との1to1を、同じ人脈の更新として扱う
  relationships:         text("relationships"), // その方との関係性（文字列の配列のJSON）。予約と、1to1後の外部人脈に引き継ぐ
  createdAt:             integer("created_at").notNull(),
});

// ---- お繋ぎ（ご紹介）。紹介者が、メンバーと外部の人をつなぐ。日程調整は、お繋ぎ先のメンバーが主催者（マイグレーション 0114）----
export const otsunagiRequests = sqliteTable("otsunagi_requests", {
  id:                     text("id").primaryKey(),
  introducerMemberId:     text("introducer_member_id").notNull(),
  memberId:               text("member_id").notNull(),             // お繋ぎ先のメンバー（1to1の主催者になる）
  guestName:              text("guest_name").notNull(),
  guestCompany:           text("guest_company"),
  guestEmail:             text("guest_email").notNull().default(""), // 紹介者がわかっていた場合、または外部の人が受付ページで入力したもの
  guestEmailConsent:      integer("guest_email_consent").notNull().default(0), // 紹介者が「ご本人の了承を得ている」と確認した
  message:                text("message").notNull().default(""),
  token:                  text("token").notNull().unique(),         // 受付ページのURL用（変わらない）
  status:                 text("status").notNull().default("active"), // 'active' | 'declined' | 'cancelled'
  guestInviteId:          text("guest_invite_id"),                   // one_on_one_guest_invites.id（メンバーが日程の決め方を選んだあと）
  preparedAt:             integer("prepared_at"),
  guestOpenedAt:          integer("guest_opened_at"),
  guestEmailRegisteredAt: integer("guest_email_registered_at"),
  memberRemindedAt:       integer("member_reminded_at"),
  guestRemind1At:         integer("guest_remind1_at"),
  guestRemind2At:         integer("guest_remind2_at"),
  confirmedNotifiedAt:    integer("confirmed_notified_at"),
  declinedAt:             integer("declined_at"),
  expiresAt:              integer("expires_at").notNull(),
  createdAt:              integer("created_at").notNull(),
  updatedAt:              integer("updated_at").notNull(),
});

export const oneOnOneGuestInviteCandidateSlots = sqliteTable("one_on_one_guest_invite_candidate_slots", {
  id:        text("id").primaryKey(),
  inviteId:  text("invite_id").notNull(),
  startsAt:  integer("starts_at").notNull(),
  endsAt:    integer("ends_at").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at").notNull(),
});

export const quests = sqliteTable("quests", {
  id:                text("id").primaryKey(),
  title:             text("title").notNull(),
  story:             text("story").notNull(),
  mission:           text("mission").notNull().default(""),
  emoji:             text("emoji").notNull().default("📋"),
  level:             text("level").notNull().default("normal"),
  skillCount:        integer("skill_count").notNull(),
  answerSkills:      text("answer_skills").notNull().default("[]"),  // JSON
  required2x:        integer("required_2x"),
  reward:            integer("reward").notNull().default(5),
  status:            text("status").notNull().default("draft"),
  deadline:          integer("deadline"),
  publishedAt:       integer("published_at"),
  source:            text("source").notNull().default("manual"),
  aiOriginalPrompt:  text("ai_original_prompt"),
  aiPromptHistory:   text("ai_prompt_history").default("[]"),
  createdBy:         text("created_by").notNull(),
  createdAt:         integer("created_at").notNull(),
  updatedAt:         integer("updated_at").notNull(),
});

export const questAttempts = sqliteTable("quest_attempts", {
  id:                 text("id").primaryKey(),
  questId:            text("quest_id").notNull(),
  memberId:           text("member_id").notNull(),
  selectedSkillNames: text("selected_skill_names").notNull().default("[]"),
  isCorrect:          integer("is_correct").notNull().default(0),
  attemptedAt:        integer("attempted_at").notNull(),
});

// 「今週のクエスト」選出（メンバー×週の開始日時ごとに、未クリアからランダムで選ばれたクエスト）
export const questWeeklySelections = sqliteTable("quest_weekly_selections", {
  id:        text("id").primaryKey(),
  memberId:  text("member_id").notNull(),
  weekStart: integer("week_start").notNull(), // Unix秒（組織タイムゾーンの月曜0時）
  questId:   text("quest_id").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const pointTransactions = sqliteTable("point_transactions", {
  id:        text("id").primaryKey(),
  memberId:  text("member_id").notNull(),
  delta:     integer("delta").notNull(),
  reason:    text("reason").notNull(),
  relatedId: text("related_id"),
  createdAt: integer("created_at").notNull(),
});

// USP（Unique Selling Proposition）マスター — 管理者が定義する能力リスト
export const usps = sqliteTable("usps", {
  id:          text("id").primaryKey(),
  name:        text("name").notNull().unique(),   // 例: "リスク判断力"
  emoji:       text("emoji").notNull().default("⭐"),
  description: text("description"),               // 任意の補足説明
  sortOrder:   integer("sort_order").notNull().default(0),
  createdAt:   integer("created_at").notNull(),
  updatedAt:   integer("updated_at").notNull(),
});

export const uspRequests = sqliteTable("usp_requests", {
  id:             text("id").primaryKey(),
  requesterEmail: text("requester_email").notNull(),
  requesterName:  text("requester_name").notNull().default(""),
  uspName:        text("usp_name").notNull(),
  emoji:          text("emoji").notNull().default("⭐"),
  description:    text("description"),
  status:         text("status").notNull().default("pending"), // pending | approved | rejected
  reviewNote:     text("review_note"),
  reviewedBy:     text("reviewed_by"),
  reviewedAt:     integer("reviewed_at"),
  createdAt:      integer("created_at").notNull(),
});

export const teams = sqliteTable("teams", {
  id:          text("id").primaryKey(),
  name:        text("name").notNull(),
  emblemEmoji: text("emblem_emoji").notNull().default("🦊"),
  seasonId:    text("season_id"),
  sortOrder:   integer("sort_order").notNull().default(0), // 管理画面での表示順（ドラッグ&ドロップで並び替え可能）
  createdAt:   integer("created_at").notNull(),
  updatedAt:   integer("updated_at").notNull(),
});

export const teamMembers = sqliteTable(
  "team_members",
  {
    id:       text("id").primaryKey(),
    teamId:   text("team_id").notNull(),
    memberId: text("member_id").notNull(),
    isLeader: integer("is_leader").notNull().default(0),
    joinedAt: integer("joined_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_team_member").on(t.teamId, t.memberId)]
);

export const eventTypeDefinitions = sqliteTable("event_type_definitions", {
  id:                   text("id").primaryKey(),
  slug:                 text("slug").notNull(),
  name:                 text("name").notNull(),
  description:          text("description").notNull().default(""),
  emoji:                text("emoji").notNull().default("🎉"),
  triggerType:          text("trigger_type").notNull().default("display_only"),
  // 'one_on_one' | 'meeting_attendance' | 'display_only'
  pointValue:           integer("point_value").notNull().default(0),
  rewardTarget:         text("reward_target").notNull().default("participant"),
  // 'participant' | 'partner_of_related' | 'none'
  requiresTargetMember: integer("requires_target_member").notNull().default(0),
  creatorRole:          text("creator_role").notNull().default("admin"),
  // 'admin' | 'member'
  linksToMeeting:       integer("links_to_meeting").notNull().default(0),
  linksToOneOnOne:      integer("links_to_one_on_one").notNull().default(0), // 1to1に結びつけるイベント種別か
  titleColor:           text("title_color"), // この種別のミーティング・定例会のタイトル文字の色（"#rrggbb"。マイグレーション 0113）。NULL = ふつうの色
  isSystem:             integer("is_system").notNull().default(0),
  isActive:             integer("is_active").notNull().default(1),
  sortOrder:            integer("sort_order").notNull().default(0),
  createdAt:            integer("created_at").notNull(),
  updatedAt:            integer("updated_at").notNull(),
});

export const eventCampaigns = sqliteTable("event_campaigns", {
  id:              text("id").primaryKey(),
  type:            text("type").notNull(),
  eventTypeDefId:  text("event_type_def_id"),
  title:           text("title").notNull(),
  description:     text("description").notNull().default(""),
  startsAt:        integer("starts_at").notNull(),
  endsAt:          integer("ends_at"),
  relatedMemberId:  text("related_member_id"),
  relatedMemberIds: text("related_member_ids"),
  multiplier:       integer("multiplier"),
  pointAwardTiming: text("point_award_timing"),  // 'on_view' | 'on_complete' | null
  allowRepeat:      integer("allow_repeat").notNull().default(1), // 1=何度でも実施可（デフォルト）、0=1度のみ
  oneOnOneTarget:   text("one_on_one_target"), // 1to1に結びつける種別のイベントのみ: 'member'（メンバーとの1to1向け） | 'visitor'（ビジターとの1to1向け）
  status:             text("status").notNull().default("active"),
  createdByMemberId:  text("created_by_member_id"),
  createdAt:          integer("created_at").notNull(),
  updatedAt:          integer("updated_at").notNull(),
});

// 繰り返し実施イベントの実施ログ（eventParticipations は unique 制約があるため別テーブル）
export const eventActionLogs = sqliteTable("event_action_logs", {
  id:              text("id").primaryKey(),
  eventCampaignId: text("event_campaign_id").notNull(),
  memberId:        text("member_id").notNull(),
  createdAt:       integer("created_at").notNull(),
});

export const eventParticipations = sqliteTable(
  "event_participations",
  {
    id:              text("id").primaryKey(),
    eventCampaignId: text("event_campaign_id").notNull(),
    memberId:        text("member_id").notNull(),
    createdAt:       integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("idx_event_part_unique").on(t.eventCampaignId, t.memberId)]
);

export const visitorInvites = sqliteTable("visitor_invites", {
  id:           text("id").primaryKey(),
  memberId:     text("member_id").notNull(),
  visitorName:  text("visitor_name").notNull().default(""),
  attendedAt:   integer("attended_at"),
  status:       text("status").notNull().default("pending"),
  resolvedAt:   integer("resolved_at"),
  pointsAwarded: integer("points_awarded").notNull().default(5),
  createdAt:    integer("created_at").notNull(),
});

export const seasons = sqliteTable("seasons", {
  id:        text("id").primaryKey(),
  name:      text("name").notNull(),
  theme:     text("theme").notNull().default(""),
  startsAt:  integer("starts_at").notNull(),
  endsAt:    integer("ends_at"),
  isActive:  integer("is_active").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  // ポイント設定（null = デフォルト値を使用）
  pointOneOnOne:          integer("point_one_on_one"),
  pointRealCard:          integer("point_real_card"),
  pointQuestNormal:       integer("point_quest_normal"),
  pointQuestHard:         integer("point_quest_hard"),
  pointWelcomeQuestBonus: integer("point_welcome_quest_bonus"),
});

export const seasonRankings = sqliteTable(
  "season_rankings",
  {
    id:       text("id").primaryKey(),
    seasonId: text("season_id").notNull(),
    memberId: text("member_id").notNull(),
    points:   integer("points").notNull().default(0),
  },
  (t) => [uniqueIndex("uniq_season_ranking").on(t.seasonId, t.memberId)]
);

export const badges = sqliteTable("badges", {
  id:             text("id").primaryKey(),
  name:           text("name").notNull(),
  emoji:          text("emoji").notNull(),
  description:    text("description").notNull().default(""),
  conditionType:  text("condition_type").notNull(),
  conditionValue: integer("condition_value"),
  sortOrder:      integer("sort_order").notNull().default(0),
  createdAt:      integer("created_at").notNull(),
});

export const memberBadges = sqliteTable(
  "member_badges",
  {
    id:       text("id").primaryKey(),
    memberId: text("member_id").notNull(),
    badgeId:  text("badge_id").notNull(),
    earnedAt: integer("earned_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_member_badge").on(t.memberId, t.badgeId)]
);

// ---- ミーティング（日程調整）----

export const meetings = sqliteTable("meetings", {
  id:                   text("id").primaryKey(),
  title:                text("title").notNull(),
  description:          text("description"),
  descriptionDoc:       text("description_doc"), // 書式つきの説明（JSON文字列。マイグレーション 0112）。description は、これから作った文章だけの版
  customFieldsJson:     text("custom_fields_json"), // 主催者が追加した入力項目（JSON文字列。マイグレーション 0113）
  hostMemberId:         text("host_member_id").notNull(),
  scope:                text("scope").notNull().default("all"), // 'all' | 'team' | 'collab_team' | 'selected'
  teamId:               text("team_id"),
  collabTeamId:         text("collab_team_id"),
  status:               text("status").notNull().default("open"), // 'open' | 'confirmed' | 'cancelled'
  confirmedCandidateId:  text("confirmed_candidate_id"),
  deadline:              integer("deadline"),
  eventCampaignId:       text("event_campaign_id"),
  eventTypeDefId:        text("event_type_def_id"),
  registrationDeadline:  integer("registration_deadline"),
  conferenceType:        text("conference_type").notNull().default("manual"),
  conferenceUrl:         text("conference_url"),
  conferenceMetaJson:    text("conference_meta_json"),
  calendarEventId:       text("calendar_event_id"),
  inviteToken:           text("invite_token"),
  lastReminderSentAt:    integer("last_reminder_sent_at"),
  seriesId:              text("series_id"), // 定例会（meeting_series）から生成された回の場合に設定
  seriesOccurrenceIndex: integer("series_occurrence_index"), // シリーズ内の何回目か（1始まり）
  groupId:               text("group_id"), // 対象者を「グループ」で指定して作成した場合のグループID（series由来の回には設定しない）
  // 開催のしかた（マイグレーション 0109）。定例会由来の回は、定例会の設定を引き継ぐ
  noAttendanceCheck:     integer("no_attendance_check").notNull().default(0), // 1 = あらかじめ出欠を確認しない（お知らせのみ）
  isPaid:                integer("is_paid").notNull().default(0),             // 1 = 有料
  feeAmount:             integer("fee_amount"),                                // 参加費（円）。有料のときのみ
  feeNote:               text("fee_note"),                                     // 支払い方法などの補足（任意）
  createdAt:             integer("created_at").notNull(),
  updatedAt:             integer("updated_at").notNull(),
});

export const meetingDateCandidates = sqliteTable("meeting_date_candidates", {
  id:              text("id").primaryKey(),
  meetingId:       text("meeting_id").notNull(),
  startsAt:        integer("starts_at").notNull(),
  endsAt:          integer("ends_at"),
  note:            text("note"),
  sortOrder:       integer("sort_order").notNull().default(0),
  isConfirmed:     integer("is_confirmed").notNull().default(0),
  conferenceUrl:   text("conference_url"),
  addedByMemberId: text("added_by_member_id"), // 主催者作成時は主催者ID。あとから追加された候補日はその追加者ID
  // 確定時に主催者のGoogleカレンダーへブロック予定として登録したイベントID（ダブルブッキング防止用）。
  // 会議URLの種類（Zoom/Google Meet/手入力）に関わらず、日程が確定した時点で作成する。
  calendarEventId: text("calendar_event_id"),
});

export const meetingInvitees = sqliteTable("meeting_invitees", {
  id:        text("id").primaryKey(),
  meetingId: text("meeting_id").notNull(),
  memberId:  text("member_id").notNull(),
});

export const meetingExternalInvitees = sqliteTable("meeting_external_invitees", {
  id:        text("id").primaryKey(),
  meetingId: text("meeting_id").notNull(),
  name:      text("name").notNull().default(""),
  email:     text("email"),
  token:     text("token").notNull(),
  createdAt: integer("created_at").notNull(),
  invitedAt: integer("invited_at"),   // 招待メールを送った時刻
  contactId: text("contact_id"),      // 外部人脈から追加した場合の人脈ID
  company:   text("company"),         // 回答時に入力された会社名・屋号
});

export const meetingResponses = sqliteTable("meeting_responses", {
  id:                 text("id").primaryKey(),
  meetingId:          text("meeting_id").notNull(),
  candidateId:        text("candidate_id").notNull(),
  memberId:           text("member_id"),
  externalInviteeId:  text("external_invitee_id"),
  availability:       text("availability").notNull().default("yes"), // 'yes' | 'maybe' | 'no'
  comment:            text("comment"),
  respondedAt:        integer("responded_at").notNull(),
});

// 日程の回答に添える一言コメント（ミーティング／定例会の投票1件につき、1人1つ）。マイグレーション 0107
export const responseComments = sqliteTable("response_comments", {
  id:                 text("id").primaryKey(),
  kind:               text("kind").notNull(), // 'meeting' | 'series'
  targetId:           text("target_id").notNull(), // meetings.id | meeting_series.id
  memberId:           text("member_id"),
  externalInviteeId:  text("external_invitee_id"),
  comment:            text("comment").notNull(),
  updatedAt:          integer("updated_at").notNull(),
});

export const meetingNotifications = sqliteTable("meeting_notifications", {
  id:        text("id").primaryKey(),
  meetingId: text("meeting_id").notNull(),
  memberId:  text("member_id").notNull(),
  type:      text("type").notNull(),  // 'confirmed' | 'details_updated' | 'invited'
  message:   text("message"),
  readAt:    integer("read_at"),
  createdAt: integer("created_at").notNull(),
});

export const meetingDeclines = sqliteTable(
  "meeting_declines",
  {
    id:          text("id").primaryKey(),
    meetingId:   text("meeting_id").notNull(),
    memberId:    text("member_id").notNull(),
    declinedAt:  integer("declined_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_meeting_decline").on(t.meetingId, t.memberId)]
);

// ---- 定例会（繰り返しミーティング）----
// 「毎週火曜19:00〜20:00」のような繰り返しパターンの候補を複数提示し、参加者の投票で
// 1つに確定させたら、終了条件（日付 or 回数）までの全occurrenceを一括生成する。
// 生成された各回は通常の meetings 行そのもの（meetings.seriesId で紐づく）で、
// 出欠確認・個別回のリスケ/キャンセルは既存の meetings 機能をそのまま使う。
export const meetingSeries = sqliteTable("meeting_series", {
  id:                  text("id").primaryKey(),
  title:               text("title").notNull(),
  description:         text("description"),
  descriptionDoc:      text("description_doc"), // 書式つきの説明（JSON文字列。マイグレーション 0112）
  customFieldsJson:    text("custom_fields_json"), // 主催者が追加した入力項目（JSON文字列。マイグレーション 0113）
  hostMemberId:        text("host_member_id").notNull(),
  scope:               text("scope").notNull(), // 'all' | 'team' | 'collab_team' | 'selected'
  teamId:              text("team_id"),         // scope='team' の場合（ギルド）
  collabTeamId:        text("collab_team_id"),  // scope='collab_team' の場合（パワーチーム/緩いチーム）
  status:              text("status").notNull().default("voting"), // 'voting' | 'confirmed' | 'ended' | 'cancelled'
  confirmedPatternId:  text("confirmed_pattern_id"),
  deadline:            integer("deadline"), // 投票期限（任意）
  endCondition:        text("end_condition"), // 'date' | 'count'（繰り返しパターンのときのみ必須。固定日モードでは不要）
  endDate:             integer("end_date"),
  occurrenceCount:     integer("occurrence_count"),
  conferenceType:      text("conference_type"), // 'manual' | 'google_meet' | 'zoom' | null（各回の会議URLをどう用意するか）
  conferenceUrl:       text("conference_url"),  // 全回共通で使う会議URL（manualは手入力URL、zoom/google_meetは確定時に1回だけ自動発行したURL）
  // 全回共通URLを自動発行した場合の後始末用（Zoom: {"meetingId"}、Google Meet: URL発行用の予定ID）。
  // conferenceType が zoom/google_meet で conferenceUrl が null の定例会は、旧方式（各回ごとにURLを発行）。
  conferenceMetaJson:  text("conference_meta_json"),
  conferenceCalendarEventId: text("conference_calendar_event_id"),
  dateMode:            text("date_mode").notNull().default("recurring"), // 'recurring'（繰り返しパターン） | 'fixed'（個別の固定日リスト）
  inviteToken:         text("invite_token"), // 外部ゲスト用の共有URLのトークン
  eventTypeDefId:      text("event_type_def_id"),
  eventCampaignId:     text("event_campaign_id"), // 紐づけたイベント（インスタンス）。ポイントはここに設定する
  groupId:             text("group_id"),          // 対象者を「グループ」で指定して作成した場合のグループID
  noAttendanceCheck:   integer("no_attendance_check").notNull().default(0), // 1 = あらかじめ出欠を確認しない（お知らせのみ）。各開催回に引き継ぐ
  isPaid:              integer("is_paid").notNull().default(0),
  feeAmount:           integer("fee_amount"),
  feeNote:             text("fee_note"),
  // 開催ルール・タイトルの連番（マイグレーション 0110）
  skipHolidays:        integer("skip_holidays").notNull().default(0),   // 1 = 祝日と重なる日は開催しない
  excludedDatesJson:   text("excluded_dates_json"),                      // 開催しない日 ["YYYY-MM-DD", ...]（日本時間）
  numberedTitles:      integer("numbered_titles").notNull().default(1),  // 1 = 各回のタイトルに「第N回」をつける
  createdAt:           integer("created_at").notNull(),
  updatedAt:           integer("updated_at").notNull(),
});

export const meetingSeriesPatternCandidates = sqliteTable("meeting_series_pattern_candidates", {
  id:              text("id").primaryKey(),
  seriesId:        text("series_id").notNull(),
  recurrenceType:  text("recurrence_type").notNull(), // 'weekly' | 'biweekly' | 'monthly'
  dayOfWeek:       integer("day_of_week").notNull(),  // 0=日 .. 6=土
  weekOfMonth:     integer("week_of_month"),           // 1〜5 or -1(最終週)。monthlyのみ使用
  // 毎月の「第N曜日」の2つ目以降（最大2件）。[{"weekOfMonth":3,"dayOfWeek":3}]。1つ目は dayOfWeek / weekOfMonth。monthlyのみ使用
  extraSlotsJson:  text("extra_slots_json"),
  startTimeLocal:  text("start_time_local").notNull(), // "19:00"（Asia/Tokyo固定）
  endTimeLocal:    text("end_time_local").notNull(),   // "20:00"
  note:            text("note"),
  sortOrder:       integer("sort_order").notNull().default(0),
  isConfirmed:     integer("is_confirmed").notNull().default(0),
});

// dateMode='fixed' の定例会向け：繰り返しパターンではなく、個別に指定した開催日リスト（記録・表示用。
// 実際のoccurrenceは確定時にそのまま meetings 行として一括生成される）
export const meetingSeriesFixedDates = sqliteTable("meeting_series_fixed_dates", {
  id:        text("id").primaryKey(),
  seriesId:  text("series_id").notNull(),
  startsAt:  integer("starts_at").notNull(),
  endsAt:    integer("ends_at").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const meetingSeriesInvitees = sqliteTable("meeting_series_invitees", {
  id:        text("id").primaryKey(),
  seriesId:  text("series_id").notNull(),
  memberId:  text("member_id").notNull(),
});

export const meetingSeriesResponses = sqliteTable("meeting_series_responses", {
  id:            text("id").primaryKey(),
  seriesId:      text("series_id").notNull(),
  candidateId:   text("candidate_id").notNull(),
  memberId:      text("member_id").notNull(),
  availability:  text("availability").notNull().default("yes"), // 'yes' | 'maybe' | 'no'
  comment:       text("comment"),
  respondedAt:   integer("responded_at").notNull(),
});

export const meetingAttendances = sqliteTable("meeting_attendances", {
  id:            text("id").primaryKey(),
  meetingId:     text("meeting_id").notNull(),
  memberId:      text("member_id").notNull(),
  candidateId:   text("candidate_id"),    // 複数確定日程がある場合に参加する日を指定
  status:        text("status").notNull(), // 'attended' | 'absent'
  recordedAt:    integer("recorded_at").notNull(),
  pointsAwarded: integer("points_awarded"),
});

// 「出席確認をしてください」の表示を、本人が消した記録（出席・欠席は記録せず、表示だけを消す）
export const meetingAttendanceDismissals = sqliteTable("meeting_attendance_dismissals", {
  meetingId: text("meeting_id").notNull(),
  memberId:  text("member_id").notNull(),
  createdAt: integer("created_at").notNull(),
}, (t) => [primaryKey({ columns: [t.meetingId, t.memberId] })]);

// ---- スケジューラー（1on1日程調整機能 Phase 1）----

// 1メンバーが複数のGoogleアカウントを連携できる（例: 個人用・仕事用）。
// 自動で予定を作成・ブロックする処理（会議URL発行、ダブルブッキング防止等）は、
// 常にそのメンバーの isDefault=1 の1件だけを使う（メンバーに必ず0〜1件、
// 連携が1件以上あれば常にちょうど1件が isDefault=1 になるようアプリ側で維持する）。
export const googleCalendarAccounts = sqliteTable("google_calendar_accounts", {
  id:                   text("id").primaryKey(),
  memberId:             text("member_id").notNull(),
  googleAccountEmail:   text("google_account_email").notNull(),
  isDefault:            integer("is_default").notNull().default(0),
  primaryCalendarId:    text("primary_calendar_id").notNull(), // 会議イベントの作成先（書き込み用）。初期値は "primary"
  // 空き状況判定（freeBusy）の対象カレンダー一覧。JSON配列 [{id, summary}]。
  // 未設定（null）の場合は primaryCalendarId のみを対象にする（連携直後のデフォルト動作）。
  busyCalendars:        text("busy_calendars"),
  accessTokenEnc:       text("access_token_enc").notNull(),
  refreshTokenEnc:      text("refresh_token_enc").notNull(),
  accessTokenExpiresAt: text("access_token_expires_at").notNull(),
  scopes:               text("scopes").notNull(),
  connectedAt:          text("connected_at").notNull(),
  lastRefreshedAt:      text("last_refreshed_at"),
});

export const memberSchedulingSettings = sqliteTable("member_scheduling_settings", {
  memberId:           text("member_id").primaryKey(),
  slug:               text("slug").notNull().unique(), // 廃止済み。公開URLでは使わず、shareToken を使う（過去の名残として列は残す）
  displayTitle:       text("display_title").notNull().default("1on1 ミーティング"),
  description:        text("description"),
  durationMinutes:    integer("duration_minutes").notNull().default(30),
  bufferBeforeMinutes: integer("buffer_before_minutes").notNull().default(0),
  bufferAfterMinutes: integer("buffer_after_minutes").notNull().default(10),
  minNoticeMinutes:   integer("min_notice_minutes").notNull().default(1440),
  maxAdvanceDays:     integer("max_advance_days").notNull().default(60),
  dailyMaxBookings:   integer("daily_max_bookings"),
  slotIntervalMinutes: integer("slot_interval_minutes").notNull().default(30),
  locationNote:       text("location_note"),
  isPublic:           integer("is_public").notNull().default(1),
  // 期限付き公開URL（恒久URLの代わり）。発行のたびに新しいトークンに置き換わり、古いものは無効になる。
  shareToken:          text("share_token"),
  shareTokenExpiresAt: integer("share_token_expires_at"),
  // Googleカレンダーの「予定なし」（transparency: transparent）設定の予定も、
  // 空き状況判定では「予定あり（busy）」として扱うかどうか。デフォルトtrue（扱う）。
  treatFreeEventsAsBusy: integer("treat_free_events_as_busy").notNull().default(1),
  // 終日の予定を、その日1日ぶん丸ごとブロックする（busy）として扱うかどうか。
  // デフォルトfalse（終日予定は日付指定なしのタスク等の可能性が高く、ブロックしない）。
  blockAllDayEvents:     integer("block_all_day_events").notNull().default(0),
  createdAt:          text("created_at").notNull(),
  updatedAt:          text("updated_at").notNull(),
});

// 期限付き公開URLの発行履歴。「コピーするたびに新しいリンクを発行」しても、
// 既に相手に送った古いリンクをそのまま無効化しないよう、1メンバーが複数の
// 有効なリンクを同時に持てるようにするためのテーブル
// （member_scheduling_settings.share_token は旧方式（1メンバー1トークン）の名残。新規発行はこちらに一本化）。
export const schedulerShareLinks = sqliteTable("scheduler_share_links", {
  token:     text("token").primaryKey(),
  memberId:  text("member_id").notNull(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const availabilityRules = sqliteTable("availability_rules", {
  id:             text("id").primaryKey(),
  memberId:       text("member_id").notNull(),
  dayOfWeek:      integer("day_of_week").notNull(),
  startTimeLocal: text("start_time_local").notNull(),
  endTimeLocal:   text("end_time_local").notNull(),
  timezone:       text("timezone").notNull().default("Asia/Tokyo"),
});

export const availabilityOverrides = sqliteTable("availability_overrides", {
  id:             text("id").primaryKey(),
  memberId:       text("member_id").notNull(),
  dateLocal:      text("date_local").notNull(),
  isBlocked:      integer("is_blocked").notNull().default(0),
  startTimeLocal: text("start_time_local"),
  endTimeLocal:   text("end_time_local"),
  note:           text("note"),
});

export const bookings = sqliteTable("bookings", {
  id:                   text("id").primaryKey(),
  hostMemberId:         text("host_member_id").notNull(),
  guestMemberId:        text("guest_member_id"),
  guestName:            text("guest_name").notNull(),
  guestEmail:           text("guest_email").notNull(),
  guestMessage:         text("guest_message"),
  guestCompany:         text("guest_company"), // 会社名（正式名）。完了後の外部人脈登録に流用する
  startAtUtc:           text("start_at_utc").notNull(),
  endAtUtc:             text("end_at_utc").notNull(),
  timezone:             text("timezone").notNull(),
  status:               text("status").notNull().default("confirmed"),
  cancellationReason:   text("cancellation_reason"),
  cancellationToken:    text("cancellation_token").notNull(),
  rescheduleToken:      text("reschedule_token").notNull(),
  hostCalendarEventId:  text("host_calendar_event_id"),
  conferenceType:       text("conference_type").notNull().default("manual"),
  conferenceUrl:        text("conference_url"),
  conferenceMetaJson:   text("conference_meta_json"),
  oneOnOneSessionId:    text("one_on_one_session_id"),
  source:               text("source").notNull().default("public"), // 'public' | 'prearranged' | 'guest_invite'
  createdAt:            text("created_at").notNull(),
  updatedAt:            text("updated_at").notNull(),
  externalContactId:    text("external_contact_id"),
  guestFollowupDismissedAt: text("guest_followup_dismissed_at"),
  guestFollowupOutcome: text("guest_followup_outcome"), // 'not_held' | 'no_add'（"人脈に追加する"を選んだ場合は externalContactId が入るため null のまま）
  guestInviteId:        text("guest_invite_id"), // one_on_one_guest_invites.id（ゲスト招待経由の予約の場合）
  // 会議URLの状態: null（従来通り） | 'none'（あえて「URLなし」を選んだ） | 'unresolved'（自動発行を試みたが失敗した）
  conferenceUrlStatus:  text("conference_url_status"),
  relationships:        text("relationships"), // その方との関係性（文字列の配列のJSON）。招待から引き継ぐ。主催者にだけ返す
  linkedContactId:      text("linked_contact_id"), // 実施前に結びつけた外部人脈（external_contacts.id）。完了の判定には使わない
});

export const bookingEvents = sqliteTable("booking_events", {
  id:          text("id").primaryKey(),
  bookingId:   text("booking_id").notNull(),
  eventType:   text("event_type").notNull(),
  actorKind:   text("actor_kind").notNull(),
  actorId:     text("actor_id"),
  payloadJson: text("payload_json"),
  occurredAt:  text("occurred_at").notNull(),
});

export const reminderJobs = sqliteTable("reminder_jobs", {
  id:          text("id").primaryKey(),
  bookingId:   text("booking_id").notNull(),
  remindAtUtc: text("remind_at_utc").notNull(),
  kind:        text("kind").notNull(),
  recipient:   text("recipient").notNull(),
  status:      text("status").notNull().default("scheduled"),
  sentAt:      text("sent_at"),
});

export const zoomCredentials = sqliteTable("zoom_credentials", {
  memberId:             text("member_id").primaryKey(),
  zoomAccountEmail:     text("zoom_account_email").notNull().default(""),
  zoomUserId:           text("zoom_user_id").notNull().default(""),
  accessTokenEnc:       text("access_token_enc").notNull(),
  refreshTokenEnc:      text("refresh_token_enc").notNull(),
  accessTokenExpiresAt: text("access_token_expires_at").notNull(),
  scopes:               text("scopes").notNull().default(""),
  connectedAt:          text("connected_at").notNull(),
  lastRefreshedAt:      text("last_refreshed_at"),
});

export const cardDesigns = sqliteTable("card_designs", {
  id:                   text("id").primaryKey().default("default"),
  frontFeatureLabel:    text("front_feature_label").notNull().default("USP・SKILLs"),
  frontFeatureSublabel: text("front_feature_sublabel").notNull().default("〜力（チカラ）"),
  backFields:           text("back_fields").notNull(),
  customBackFields:     text("custom_back_fields").notNull().default("[]"),
  appTitle:             text("app_title").notNull().default("白樺クエスト"),
  appLogo:              text("app_logo").notNull().default("🃏"),
  appPointName:         text("app_point_name").notNull().default("pt"),
  termQuest:            text("term_quest").notNull().default("お題"),
  termUsp:              text("term_usp").notNull().default("USP"),
  termOneOnOne:         text("term_one_on_one").notNull().default("1to1"),
  termExternalGuest:    text("term_external_guest").notNull().default("外部ゲスト"),
  termEnishi:           text("term_enishi").notNull().default("ご縁"),
  termBusinessCommunity: text("term_business_community").notNull().default("ビジネスコミュニティ"),
  termSheetMemo: text("term_sheet_memo").notNull().default("もらった資料のメモ"),
  characterImageKey:    text("character_image_key"),
  timezone:             text("timezone").notNull().default("Asia/Tokyo"),
  theme:                text("theme").notNull().default("playful"), // VALID_THEMES (services/theme.ts) を参照
  externalContactMode:  text("external_contact_mode").notNull().default("email"), // 外部の方との連絡: 'email'（メール主体）| 'dm'（DM主体）
  // カード作成設定
  cardPrintEnabled:       integer("card_print_enabled").notNull().default(0),
  cardPrintCompanyName:   text("card_print_company_name").notNull().default(""),
  cardPrintCompanyUrl:    text("card_print_company_url").notNull().default(""),
  cardPrintContactPerson: text("card_print_contact_person").notNull().default(""),
  cardPrintContactEmail:  text("card_print_contact_email").notNull().default(""),
  cardPrintContactPhone:  text("card_print_contact_phone").notNull().default(""),
  cardPrintImageOnlyPrice: integer("card_print_image_only_price"),
  cardPrintImageOnlyName: text("card_print_image_only_name").notNull().default("カードイメージデータ作成のみ"),
  cardPrintPlans:         text("card_print_plans").notNull().default("[]"),
  cardPrintThankYouMessage: text("card_print_thank_you_message").notNull().default("ご注文いただきありがとうございました。"),
  systemFromEmail:      text("system_from_email"),              // メール送信元の既定アドレス
  emailCommonHeader:    text("email_common_header"),            // 共通メールヘッダー（全テンプレートに付加）
  emailCommonFooter:    text("email_common_footer"),            // 共通メールフッター（全テンプレートに付加）
  // 日程調整の公開URL（期限付き）の有効期間（時間）。最小6・最大336（2週間）を想定
  schedulerLinkValidityHours: integer("scheduler_link_validity_hours").notNull().default(72),
  updatedAt:            integer("updated_at").notNull(),
  updatedBy:            text("updated_by").notNull(),
});

export const cardOrders = sqliteTable("card_orders", {
  id:              text("id").primaryKey(),
  memberId:        text("member_id").notNull(),
  characterKey:    text("character_key").notNull(),
  characterLabel:  text("character_label").notNull(),
  photoKey:        text("photo_key"),
  address:         text("address"),
  phone:           text("phone"),
  planName:        text("plan_name").notNull(),
  planPrice:       integer("plan_price").notNull(),
  memberSnapshot:  text("member_snapshot").notNull().default("{}"),
  status:          text("status").notNull().default("pending"),
  createdAt:       integer("created_at").notNull(),
  updatedAt:       integer("updated_at").notNull(),
});

// メールテンプレート（管理者が管理画面からカスタマイズできる送信設定）
export const emailTemplates = sqliteTable("email_templates", {
  id:          text("id").primaryKey(),
  emailKey:    text("email_key").notNull().unique(),
  enabled:     integer("enabled").notNull().default(1),  // 0=送信しない
  fromEmail:   text("from_email"),                       // null=システム既定を使用
  subject:     text("subject").notNull(),
  bodyHtml:             text("body_html").notNull(),
  disableCommonHeader:  integer("disable_common_header").notNull().default(0),  // 1=共通ヘッダーを使わない
  disableCommonFooter:  integer("disable_common_footer").notNull().default(0),  // 1=共通フッターを使わない
  updatedAt:            integer("updated_at").notNull(),
});

// Web Push購読情報。1メンバーが複数端末/ブラウザを登録できるよう member_id は複数行持てる。
// endpoint はブラウザのpushサービスごとに一意なURLのため、それ自体をユニークキーにする。
export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id:        text("id").primaryKey(),
  memberId:  text("member_id").notNull(),
  endpoint:  text("endpoint").notNull().unique(),
  p256dh:    text("p256dh").notNull(),
  auth:      text("auth").notNull(),
  userAgent: text("user_agent"),
  createdAt: integer("created_at").notNull(),
});

// ---- 運営からのお知らせ配信（管理ダッシュボードから配信する通知＋メール） ----

// 配信文面のテンプレート（管理者が自由に何件でも作れる）。
// includeUsage / includeRecommendations: 受信者ごとの「利用状況」「おすすめ機能」ブロックを差し込むかどうか。
export const broadcastTemplates = sqliteTable("broadcast_templates", {
  id:                    text("id").primaryKey(),
  name:                  text("name").notNull(),
  title:                 text("title").notNull(),
  body:                  text("body").notNull(),
  includeUsage:          integer("include_usage").notNull().default(0),
  includeRecommendations: integer("include_recommendations").notNull().default(0),
  // 自動配信に使う文面を見分けるキー（'first_login' = 初めてのログイン時）。通常のテンプレートはNULL
  systemKey:             text("system_key"),
  createdAt:             integer("created_at").notNull(),
  updatedAt:             integer("updated_at").notNull(),
});

// 配信の履歴（実際に送った文面は、その時点の編集後の内容を保存する）
export const broadcasts = sqliteTable("broadcasts", {
  id:                    text("id").primaryKey(),
  templateId:            text("template_id"),
  title:                 text("title").notNull(),
  body:                  text("body").notNull(),
  includeUsage:          integer("include_usage").notNull().default(0),
  includeRecommendations: integer("include_recommendations").notNull().default(0),
  sendEmail:             integer("send_email").notNull().default(1),
  scope:                 text("scope").notNull(), // 'all' | 'team'(ギルド) | 'collab_team'(チーム) | 'selected'
  scopeLabel:            text("scope_label"),
  recipientCount:        integer("recipient_count").notNull().default(0),
  sentBy:                text("sent_by").notNull(),
  createdAt:             integer("created_at").notNull(),
});

// メンバーごとの通知（受信者ごとに差し込み済みの文面を保存する）
export const memberNotifications = sqliteTable("member_notifications", {
  id:          text("id").primaryKey(),
  broadcastId: text("broadcast_id").notNull(),
  memberId:    text("member_id").notNull(),
  title:       text("title").notNull(),
  body:        text("body").notNull(),
  readAt:      integer("read_at"),
  createdAt:   integer("created_at").notNull(),
});

// 協働マップのアイコン配置（メンバーごとの私的なレイアウト）
export const collabMapPositions = sqliteTable("collab_map_positions", {
  memberId:   text("member_id").notNull(),
  nodeId:     text("node_id").notNull(),
  x:          real("x").notNull(),
  y:          real("y").notNull(),
  userPlaced: integer("user_placed").notNull().default(0),
  updatedAt:  integer("updated_at").notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.memberId, t.nodeId] }),
}));

// 招待されたメンバーのGoogleカレンダーへ自動登録した予定（更新・削除のための記録）
export const memberCalendarEvents = sqliteTable("member_calendar_events", {
  id:              text("id").primaryKey(),
  memberId:        text("member_id").notNull(),
  kind:            text("kind").notNull(), // 'meeting' | 'oneonone'
  refId:           text("ref_id").notNull(),
  slotId:          text("slot_id").notNull().default(""),
  googleAccountId: text("google_account_id").notNull(),
  calendarId:      text("calendar_id").notNull(),
  eventId:         text("event_id").notNull(),
  signature:       text("signature").notNull(),
  startsAt:        integer("starts_at").notNull(),
  createdAt:       integer("created_at").notNull(),
  updatedAt:       integer("updated_at").notNull(),
}, (t) => ({
  uniq: uniqueIndex("uniq_member_calendar_event").on(t.memberId, t.kind, t.refId, t.slotId),
}));

// ---- 確定済みの予定（1to1・ミーティング・定例会）のリマインド通知 ----
// メンバーごとの初期設定（行がなければ「1日前・ホーム画面とメールの両方」）。days_json は「何日前か」の配列（最大2つ。空配列はリマインドなし）
export const memberReminderSettings = sqliteTable("member_reminder_settings", {
  memberId:  text("member_id").primaryKey(),
  daysJson:  text("days_json").notNull().default("[1]"),
  channel:   text("channel").notNull().default("both"), // 'home' | 'email' | 'both'
  updatedAt: integer("updated_at").notNull(),
});

// 予定ごとの設定（その予定だけ初期設定と違うとき）。target_kind: 'oneonone'(1to1のID) | 'meeting'(ミーティングの回) | 'series'(定例会。全回に効く) | 'booking'(外部ゲストとの1to1の予約)
export const reminderOverrides = sqliteTable("reminder_overrides", {
  memberId:   text("member_id").notNull(),
  targetKind: text("target_kind").notNull(),
  targetId:   text("target_id").notNull(),
  daysJson:   text("days_json").notNull(),
  channel:    text("channel").notNull(),
  updatedAt:  integer("updated_at").notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.memberId, t.targetKind, t.targetId] }),
}));

// 届けたリマインド。ホーム画面の表示と、同じリマインドを二重に送らないための記録を兼ねる。
// status: 'sent'(届けた) | 'skipped'(時期を過ぎていて、届けなかった)
export const reminderNotices = sqliteTable("reminder_notices", {
  id:         text("id").primaryKey(),
  memberId:   text("member_id").notNull(),
  kind:       text("kind").notNull(), // 'oneonone' | 'meeting' | 'booking'
  refId:      text("ref_id").notNull(),
  startsAt:   integer("starts_at").notNull(),
  daysBefore: integer("days_before").notNull(),
  status:     text("status").notNull().default("sent"),
  channel:    text("channel").notNull(),
  title:      text("title").notNull(),
  body:       text("body").notNull(),
  linkPath:   text("link_path"),
  readAt:     integer("read_at"),
  createdAt:  integer("created_at").notNull(),
}, (t) => ({
  uniq: uniqueIndex("uniq_reminder_notice").on(t.memberId, t.kind, t.refId, t.startsAt, t.daysBefore),
}));

// ---- ミーティング・定例会の作成前に発行する、外部ゲスト用の共有URLの予約 ----
// 作成するとトークンがミーティング（meetings.invite_token）・定例会（meeting_series.invite_token）に引き継がれ、この行は消える。
// 作成されなかったものは、期限（既定7日）を過ぎたら自動で削除する。作成前にURLを開いたゲストには「準備中」と表示する
export const inviteReservations = sqliteTable("invite_reservations", {
  token:        text("token").primaryKey(),
  kind:         text("kind").notNull(), // 'meeting' | 'series'
  hostMemberId: text("host_member_id").notNull(),
  expiresAt:    integer("expires_at").notNull(),
  createdAt:    integer("created_at").notNull(),
});

// ---- 定例会の外部ゲスト（個別URL）と、候補パターンへの投票 ----
export const meetingSeriesExternalInvitees = sqliteTable("meeting_series_external_invitees", {
  id:        text("id").primaryKey(),
  seriesId:  text("series_id").notNull(),
  name:      text("name").notNull().default(""),
  email:     text("email"),
  token:     text("token").notNull(),
  contactId: text("contact_id"),
  invitedAt: integer("invited_at"),
  createdAt: integer("created_at").notNull(),
  company:   text("company"),
});

export const meetingSeriesExternalResponses = sqliteTable("meeting_series_external_responses", {
  id:                text("id").primaryKey(),
  seriesId:          text("series_id").notNull(),
  candidateId:       text("candidate_id").notNull(),
  externalInviteeId: text("external_invitee_id").notNull(),
  availability:      text("availability").notNull().default("yes"), // 'yes' | 'maybe' | 'no'
  respondedAt:       integer("responded_at").notNull(),
});

// ---- 外部ゲストの回答からの人脈の自動登録で、登録件数の上限に達していたときの、主催者への確認待ち ----
// status: 'pending'（確認待ち） | 'registered'（登録した） | 'dismissed'（登録しないことにした）
export const guestContactProposals = sqliteTable("guest_contact_proposals", {
  id:            text("id").primaryKey(),
  ownerMemberId: text("owner_member_id").notNull(),
  name:          text("name").notNull(),
  email:         text("email").notNull(),
  company:       text("company").notNull(),
  context:       text("context"), // どの招待への回答か（表示用）
  status:        text("status").notNull().default("pending"),
  createdAt:     integer("created_at").notNull(),
  resolvedAt:    integer("resolved_at"),
});


// ---- 対象者の「グループ」（ミーティング・定例会の対象者として、あらかじめまとめておく。作成した本人だけが使える）----
// メンバーと外部ゲスト（ビジター）の両方を入れられる。グループで作成したミーティング・定例会（meetings.group_id / meeting_series.group_id）
// には、グループに後から追加された人も、確定済みの回を含めて招待される。
export const meetingGroups = sqliteTable("meeting_groups", {
  id:            text("id").primaryKey(),
  ownerMemberId: text("owner_member_id").notNull(),
  name:          text("name").notNull(),
  createdAt:     integer("created_at").notNull(),
  updatedAt:     integer("updated_at").notNull(),
});

export const meetingGroupMembers = sqliteTable(
  "meeting_group_members",
  {
    id:        text("id").primaryKey(),
    groupId:   text("group_id").notNull(),
    memberId:  text("member_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_meeting_group_member").on(t.groupId, t.memberId)]
);

export const meetingGroupGuests = sqliteTable(
  "meeting_group_guests",
  {
    id:        text("id").primaryKey(),
    groupId:   text("group_id").notNull(),
    name:      text("name").notNull(),
    email:     text("email").notNull(), // 小文字にそろえて保存
    contactId: text("contact_id"),      // 外部人脈から追加した場合の人脈ID
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_meeting_group_guest_email").on(t.groupId, t.email)]
);

// ミーティング・定例会の説明に添付する画像・ファイル（マイグレーション 0111）
export const meetingAttachments = sqliteTable("meeting_attachments", {
  id:          text("id").primaryKey(),
  ownerType:   text("owner_type"),   // 'meeting' | 'series'。会を作る前（アップロード直後）は null
  ownerId:     text("owner_id"),
  uploaderId:  text("uploader_id").notNull(),
  fileName:    text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes:   integer("size_bytes").notNull(),
  r2Key:       text("r2_key").notNull(),
  sortOrder:   integer("sort_order").notNull().default(0),
  inline:      integer("inline").notNull().default(0), // 1 = 説明の文章の中に差し込んだ画像（マイグレーション 0112）
  createdAt:   integer("created_at").notNull(),
});

// 相手の紹介シート（マイグレーション 0116）。登録した本人（ownerMemberId）だけが見られる。
export const profileSheets = sqliteTable(
  "profile_sheets",
  {
    id:              text("id").primaryKey(),
    ownerMemberId:   text("owner_member_id").notNull(),
    subjectType:     text("subject_type").notNull(),   // 'member' | 'contact'
    subjectId:       text("subject_id").notNull(),
    name:            text("name").notNull().default(""),
    furigana:        text("furigana").notNull().default(""),
    company:         text("company").notNull().default(""),
    title:           text("title").notNull().default(""),
    oneononeDate:    text("oneonone_date").notNull().default(""),
    expertise:       text("expertise").notNull().default(""),
    wantedReferrals: text("wanted_referrals").notNull().default(""),
    personality:     text("personality").notNull().default(""),
    contactInfo:     text("contact_info").notNull().default(""),
    tags:            text("tags").notNull().default("[]"), // JSON配列
    impression:      text("impression").notNull().default(""),     // 1to1をした自分から見た印象
    supplement:      text("supplement").notNull().default(""),     // 補足情報（議事メモなど）
    companyUrl:      text("company_url").notNull().default(""),    // 会社のホームページ
    companyDescription: text("company_description").notNull().default(""), // 会社の事業内容
    companyLookupStatus: text("company_lookup_status").notNull().default(""), // ''|'pending'|'done'|'not_found'|'error'
    companyLookupFor:    text("company_lookup_for").notNull().default(""),
    companyLookupAt:     integer("company_lookup_at").notNull().default(0),
    createdAt:       integer("created_at").notNull(),
    updatedAt:       integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_profile_sheet_subject").on(t.ownerMemberId, t.subjectType, t.subjectId)]
);

// 自分自身の略歴シート・GAINSシート・1to1シート（マイページで読み込む。マイグレーション 0131）
// visibility: 'private'（自分だけ）| 'members'（ほかのメンバーも見られる）
export const memberSelfSheets = sqliteTable("member_self_sheets", {
  memberId:           text("member_id").primaryKey(),
  name:               text("name").notNull().default(""),
  furigana:           text("furigana").notNull().default(""),
  company:            text("company").notNull().default(""),
  title:              text("title").notNull().default(""),
  expertise:          text("expertise").notNull().default(""),
  wantedReferrals:    text("wanted_referrals").notNull().default(""),
  personality:        text("personality").notNull().default(""),
  contactInfo:        text("contact_info").notNull().default(""),
  tags:               text("tags").notNull().default("[]"),
  supplement:         text("supplement").notNull().default(""),
  companyUrl:         text("company_url").notNull().default(""),
  companyDescription: text("company_description").notNull().default(""),
  visibility:         text("visibility").notNull().default("private"),
  createdAt:          integer("created_at").notNull(),
  updatedAt:          integer("updated_at").notNull(),
});

// 紹介できそうな人（「もらった資料のメモ」の相手ごと。登録した本人だけが見られる）
export const profileSheetLinks = sqliteTable(
  "profile_sheet_links",
  {
    id:            text("id").primaryKey(),
    ownerMemberId: text("owner_member_id").notNull(),
    subjectType:   text("subject_type").notNull(),   // 'member' | 'contact'
    subjectId:     text("subject_id").notNull(),
    kind:          text("kind").notNull(),           // 'contact' | 'member'（紹介の相手の種類）
    targetId:      text("target_id").notNull(),
    reason:        text("reason").notNull().default(""),
    starred:       integer("starred").notNull().default(0),
    source:        text("source").notNull().default("ai"), // 'ai' | 'manual'
    createdAt:     integer("created_at").notNull(),
    updatedAt:     integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_profile_sheet_link").on(t.ownerMemberId, t.subjectType, t.subjectId, t.kind, t.targetId)]
);

// 保存した「リファーラル予定」（外部人脈 → メンバーの組み合わせ。登録した本人だけが見られる）
export const referralPlans = sqliteTable(
  "referral_plans",
  {
    id:              text("id").primaryKey(),
    ownerMemberId:   text("owner_member_id").notNull(),
    contactId:       text("contact_id").notNull(),
    memberId:        text("member_id").notNull(),
    reason:          text("reason").notNull().default(""),
    dueAt:           integer("due_at").notNull(),            // 紹介する期限（unix秒）
    googleTaskId:    text("google_task_id"),                 // Googleタスクに保存したときのタスクID
    googleAccountId: text("google_account_id"),              // そのタスクを作ったGoogleアカウント
    status:          text("status").notNull().default("not_started"), // 未着手/打診中/ご紹介/完了/辞退/保留（shared/referral-plan-status.ts）
    completedAt:     integer("completed_at"),                // 終了（完了・辞退・保留）にした日時（unix秒）。NULL は、まだ追いかけている予定
    createdAt:       integer("created_at").notNull(),
    updatedAt:       integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_referral_plan").on(t.ownerMemberId, t.contactId, t.memberId)]
);

// 「ビジター招待候補」（外部人脈のうち、定例会にビジターとして招待したい人。登録した本人だけが見られる。1人の人脈に1件）
export const visitorCandidates = sqliteTable(
  "visitor_candidates",
  {
    id:            text("id").primaryKey(),
    ownerMemberId: text("owner_member_id").notNull(),
    contactId:     text("contact_id").notNull(),
    inviteDate:    text("invite_date"),                                  // 招待予定の定例会の日（"YYYY-MM-DD"）
    registerDate:  text("register_date"),                                // ビジター登録予定日（"YYYY-MM-DD"）
    status:        text("status").notNull().default("not_started"),      // 'not_started' | 'approached' | 'guided' | 'registered' | 'attended' | 'on_hold' | 'cancelled'
    note:          text("note").notNull().default(""),
    createdAt:     integer("created_at").notNull(),
    updatedAt:     integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_visitor_candidate").on(t.ownerMemberId, t.contactId)]
);

// 「AIでさがす」の実行の状況（相手ごとに1件）
export const profileSheetMatchRuns = sqliteTable(
  "profile_sheet_match_runs",
  {
    ownerMemberId: text("owner_member_id").notNull(),
    subjectType:   text("subject_type").notNull(),
    subjectId:     text("subject_id").notNull(),
    jobId:         text("job_id").notNull(),
    status:        text("status").notNull(),         // 'running' | 'done' | 'error'
    message:       text("message").notNull().default(""),
    updatedAt:     integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerMemberId, t.subjectType, t.subjectId] })]
);

export const profileSheetExtractions = sqliteTable("profile_sheet_extractions", {
  id:        text("id").primaryKey(),
  memberId:  text("member_id").notNull(),
  createdAt: integer("created_at").notNull(),
});

// ---- メンバー・トラフィック・ライト・レポート（MTLR。管理ダッシュボード「メンバートラフィックライトレポート」） ----
export const mtlrReports = sqliteTable(
  "mtlr_reports",
  {
    id:             text("id").primaryKey(),
    ym:             text("ym").notNull(),                 // 'YYYY-MM'（期間の終わりの年月）
    periodFrom:     text("period_from").notNull(),
    periodTo:       text("period_to").notNull(),
    createdOn:      text("created_on").notNull().default(""),
    standard:       text("standard").notNull().default("2025-10"),
    sourceFilename: text("source_filename").notNull().default(""),
    importedBy:     text("imported_by").notNull().default(""),
    importedAt:     integer("imported_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_mtlr_reports_ym").on(t.ym)]
);

export const mtlrRows = sqliteTable("mtlr_rows", {
  id:             text("id").primaryKey(),
  reportId:       text("report_id").notNull(),
  sortIndex:      integer("sort_index").notNull().default(0),
  personKey:      text("person_key").notNull(),
  displayName:    text("display_name").notNull(),
  rawName:        text("raw_name").notNull(),
  memberId:       text("member_id"),
  attended:       integer("attended").notNull().default(0),
  absent:         integer("absent").notNull().default(0),
  late:           integer("late").notNull().default(0),
  medical:        integer("medical").notNull().default(0),
  substitute:     integer("substitute").notNull().default(0),
  refInGiven:     integer("ref_in_given").notNull().default(0),
  refOutGiven:    integer("ref_out_given").notNull().default(0),
  refOutRate:     integer("ref_out_rate").notNull().default(0),
  refInReceived:  integer("ref_in_received").notNull().default(0),
  refOutReceived: integer("ref_out_received").notNull().default(0),
  visitors:       integer("visitors").notNull().default(0),
  oneToOne:       integer("one_to_one").notNull().default(0),
  tyfcb:          integer("tyfcb").notNull().default(0),
  ceu:            integer("ceu").notNull().default(0),
  recommend:      integer("recommend").notNull().default(0),
  sponsor:        integer("sponsor").notNull().default(0),
  score:          integer("score").notNull().default(0),
});

export const mtlrPersonLinks = sqliteTable("mtlr_person_links", {
  personKey: text("person_key").primaryKey(),
  memberId:  text("member_id"),                 // NULL = アプリのメンバーではない
  updatedAt: integer("updated_at").notNull(),
});

// ---- トレーニングレポート（管理ダッシュボード「トレーニングレポート」） ----
export const trainingReports = sqliteTable(
  "training_reports",
  {
    id:               text("id").primaryKey(),
    ym:               text("ym").notNull(),
    periodFrom:       text("period_from").notNull(),
    periodTo:         text("period_to").notNull(),
    sourceFilename:   text("source_filename").notNull().default(""),
    printedHeadcount: integer("printed_headcount").notNull().default(0),
    printedTotal:     integer("printed_total").notNull().default(0),
    printedRate:      real("printed_rate").notNull().default(0),
    importedBy:       text("imported_by").notNull().default(""),
    importedAt:       integer("imported_at").notNull(),
  },
  (t) => [uniqueIndex("uniq_training_reports_ym").on(t.ym)]
);

export const trainingRows = sqliteTable("training_rows", {
  id:           text("id").primaryKey(),
  reportId:     text("report_id").notNull(),
  sortIndex:    integer("sort_index").notNull().default(0),
  personKey:    text("person_key").notNull(),
  displayName:  text("display_name").notNull(),
  rawName:      text("raw_name").notNull(),
  memberId:     text("member_id"),
  printedCount: integer("printed_count"),
  cells:        text("cells").notNull(),
});

export const trainingPersonFlags = sqliteTable("training_person_flags", {
  personKey:   text("person_key").primaryKey(),
  leaderTrack: integer("leader_track").notNull().default(0),
  updatedAt:   integer("updated_at").notNull(),
});

export const trainingSettings = sqliteTable("training_settings", {
  trainingKey: text("training_key").primaryKey(),
  url:         text("url").notNull().default(""),
  updatedAt:   integer("updated_at").notNull(),
});

// ---- アドバイス観点（MTLR・トレーニングレポートのアドバイスの元になる、運営が編集できる知見） ----
export const adviceViewpoints = sqliteTable(
  "advice_viewpoints",
  {
    id:           text("id").primaryKey(),
    domain:       text("domain").notNull(),                        // 'mtlr' | 'training'
    title:        text("title").notNull(),
    body:         text("body").notNull(),
    icon:         text("icon").notNull().default("💡"),
    kind:         text("kind").notNull().default("info"),           // 'good' | 'next' | 'watch' | 'info'
    conditionKey: text("condition_key").notNull().default("always"),
    threshold:    real("threshold"),
    target:       text("target").notNull().default("all"),          // 'all' | 'new' | 'veteran'
    scoreMin:     integer("score_min"),                             // MTLRだけ
    scoreMax:     integer("score_max"),                             // MTLRだけ
    visibility:   text("visibility").notNull().default("member"),   // 'member' | 'admin'
    note:         text("note").notNull().default(""),                // 運営用のメモ。本人には見せない
    enabled:      integer("enabled").notNull().default(1),
    sortOrder:    integer("sort_order").notNull().default(0),
    createdAt:    integer("created_at").notNull(),
    updatedAt:    integer("updated_at").notNull(),
  },
  (t) => [index("idx_advice_viewpoints_domain").on(t.domain, t.sortOrder)]
);

// 1to1メモ（書いた本人にだけ見える）。1to1ごとに1人1件。member_id で必ず絞り込んで読むこと
export const oneOnOneMemos = sqliteTable("one_on_one_memos", {
  id:        text("id").primaryKey(),
  memberId:  text("member_id").notNull(),
  refKind:   text("ref_kind").notNull(), // 'session' | 'booking' | 'invite'
  refId:     text("ref_id").notNull(),
  body:      text("body").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

// 「私の羅針盤」のAI分析（本人だけが読む。マイグレーション 0137）
export const compassAnalyses = sqliteTable("compass_analyses", {
  memberId:    text("member_id").primaryKey(),
  status:      text("status").notNull().default("none"), // 'none' | 'running' | 'done' | 'error'
  resultJson:  text("result_json"),
  useMemos:    integer("use_memos").notNull().default(1),
  requestedAt: integer("requested_at").notNull().default(0),
  generatedAt: integer("generated_at"),
  runDay:      text("run_day").notNull().default(""),
  runCount:    integer("run_count").notNull().default(0),
});
