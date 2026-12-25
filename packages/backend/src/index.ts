// =============================================================
// 白樺クエスト バックエンド — Hono on Cloudflare Workers
// =============================================================
import { streamText } from "hono/streaming";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { authRoutes } from "./routes/auth.ts";
import { memberRoutes } from "./routes/members.ts";
import { rankingRoutes } from "./routes/ranking.ts";
import { meReportsRoutes } from "./routes/me-reports.ts";
import { reportListRoutes } from "./routes/report-lists.ts";
import { oneOnOneRoutes } from "./routes/oneonone.ts";
import { oneOnOnePublicRoutes } from "./routes/oneonone-public.ts";
import { shareRoutes } from "./routes/shares.ts";
import { sharedPublicRoutes } from "./routes/shared-public.ts";
import { scheduleSeriesRoutes } from "./routes/schedule-series.ts";
import { scheduleAttachmentRoutes } from "./routes/schedule-attachments.ts";
import { guestContactProposalRoutes } from "./routes/guest-contact-proposals.ts";
import { inviteReservationRoutes } from "./routes/invite-reservations.ts";
import { reminderRoutes } from "./routes/reminders.ts";
import { oneOnOneDmRoutes } from "./routes/oneonone-dm.ts";
import { oneOnOneGuestInviteRoutes } from "./routes/oneonone-guest-invites.ts";
import { oneOnOneGuestInvitePublicRoutes } from "./routes/oneonone-guest-invites-public.ts";
import { oneOnOneMemoRoutes } from "./routes/oneonone-memos.ts";
import { otsunagiRoutes } from "./routes/otsunagi.ts";
import { otsunagiPublicRoutes } from "./routes/otsunagi-public.ts";
import { questRoutes } from "./routes/quests.ts";
import { badgeRoutes } from "./routes/badges.ts";
import { seasonRoutes } from "./routes/seasons.ts";
import { notificationRoutes } from "./routes/notifications.ts";
import { eventRoutes } from "./routes/events.ts";
import { teamRoutes } from "./routes/teams.ts";
import { collabRoutes, sweepPendingCompanySummaries } from "./routes/collab.ts";
import { sweepPendingPrefectures } from "./services/prefecture.ts";
import { shareStoryRoutes } from "./routes/share-stories.ts";
import { enishiRoutes } from "./routes/enishi.ts";
import { registerRoutes } from "./routes/register.ts";
import { emailChangeRoutes } from "./routes/email-change.ts";
import { accessRoutes } from "./routes/access.ts";
import { collabTeamDraftRoutes } from "./routes/collab-team-drafts.ts";
import { collabWorkspaceRoutes } from "./routes/collab-workspace.ts";
import { sweepTeamProfileBackfill } from "./services/team-backfill.ts";
import { adminRoutes } from "./routes/admin/index.ts";
import { meetingRoutes } from "./routes/meetings.ts";
import { meetingSeriesRoutes } from "./routes/meeting-series.ts";
import { meetingAttachmentRoutes } from "./routes/meeting-attachments.ts";
import { profileSheetRoutes } from "./routes/profile-sheets.ts";
import { selfSheetRoutes } from "./routes/self-sheets.ts";
import { bigCategoryRoutes } from "./routes/big-categories.ts";
import { compassRoutes } from "./routes/compass.ts";
import { referralPlanRoutes } from "./routes/referral-plans.ts";
import { visitorCandidateRoutes } from "./routes/visitor-candidates.ts";
import { meetingGroupRoutes } from "./routes/meeting-groups.ts";
import { scheduleRoutes } from "./routes/schedule.ts";
import { schedulerRoutes } from "./routes/scheduler/index.ts";
import { pushRoutes } from "./routes/push.ts";
import { cardOrderRoutes } from "./routes/card-orders.ts";
import { calendarRoutes } from "./routes/calendar.ts";
import { authMiddleware } from "./middleware/auth.ts";
import { adminMiddleware } from "./middleware/auth.ts";
import type { Env, Variables } from "./types.ts";

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

// ---- ミドルウェア ----
app.use("*", async (c, next) => {
  // CORS_ORIGIN はカンマ区切りで複数ドメインを許可できる（例: 旧ドメインと新ドメインの並行運用）
  const origins = (c.env.CORS_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return cors({ origin: origins, credentials: true })(c, next);
});

app.use("*", logger());

// セキュリティ強化のためのレスポンスヘッダー（クリックジャッキング対策・MIME スニッフィング対策など）
app.use("*", async (c, next) => {
  await next();
  c.header("X-Frame-Options", "DENY");
  c.header("Content-Security-Policy", "frame-ancestors 'none'");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  c.header("Permissions-Policy", "geolocation=(), camera=(), microphone=(), payment=(), usb=()");
});

// ---- ヘルスチェック ----
app.get("/api/health", (c) =>
  c.json({ ok: true, env: c.env.ENVIRONMENT, timestamp: Date.now() })
);

// ---- ルート ----
app.route("/api/auth", authRoutes);
app.route("/api/register", registerRoutes);
app.route("/api/email-change", emailChangeRoutes);
app.route("/api/access", accessRoutes);
app.route("/api/members", memberRoutes);
app.route("/api/ranking", rankingRoutes);
app.route("/api/me/reports", meReportsRoutes); // 本人のメンバートラフィックライトレポート・トレーニングレポート（本人の行だけを返す）
app.route("/api/report-lists", reportListRoutes); // メンバー向けの、メンバートラフィックライトレポート・トレーニングレポートの一覧（1か月ぶんの表だけ。各人の詳細は本人の分だけ）
app.route("/api/shared", sharedPublicRoutes); // 認証なし（URLを知っている人に共有したものの閲覧用。読み取り専用）
app.route("/api/shares", shareRoutes);
app.route("/api/otsunagi/public", otsunagiPublicRoutes); // 認証なし（お繋ぎの受付ページ用。認証ありの /api/otsunagi より先に登録する）
app.route("/api/otsunagi", otsunagiRoutes);
app.route("/api/oneonone/public", oneOnOnePublicRoutes); // 認証なし（メール経由の承諾/辞退用）
app.route("/api/oneonone/guest", oneOnOneGuestInvitePublicRoutes); // 認証なし（外部ゲスト招待リンク用）
app.route("/api/oneonone/guest-invites", oneOnOneGuestInviteRoutes);
app.route("/api/oneonone/dm", oneOnOneDmRoutes);
app.route("/api/oneonone-memos", oneOnOneMemoRoutes);
app.route("/api/oneonone", oneOnOneRoutes);
app.route("/api/quests", questRoutes);
app.route("/api", badgeRoutes);
app.route("/api/season", seasonRoutes);
app.route("/api/events", eventRoutes);
app.route("/api/teams", teamRoutes);
app.route("/api/collab/team-drafts", collabTeamDraftRoutes); // 検討中のチーム案（本人だけに見える）。/api/collab より先に登録する
app.route("/api/collab/workspace", collabWorkspaceRoutes); // チーム育成（チーム案・緩い／パワーチーム共通）。/api/collab より先に登録する
app.route("/api/collab", collabRoutes);
app.route("/api/share-stories", shareStoryRoutes);
app.route("/api/enishi", enishiRoutes);
app.route("/api/calendar", calendarRoutes);
app.route("/api/meetings", meetingRoutes);
app.route("/api/meeting-series", meetingSeriesRoutes);
app.route("/api/meeting-attachments", meetingAttachmentRoutes);
app.route("/api/profile-sheets", profileSheetRoutes);
app.route("/api/self-sheet", selfSheetRoutes);
app.route("/api/big-categories", bigCategoryRoutes);
app.route("/api/compass", compassRoutes);
app.route("/api/referral-plans", referralPlanRoutes);
app.route("/api/visitor-candidates", visitorCandidateRoutes);
app.route("/api/meeting-groups", meetingGroupRoutes);
app.route("/api/schedule", scheduleAttachmentRoutes);
app.route("/api/schedule", scheduleSeriesRoutes);
app.route("/api/schedule", scheduleRoutes);
app.route("/api/push", pushRoutes);
app.route("/api/notifications", notificationRoutes);
app.route("/api/reminders", reminderRoutes);
app.route("/api/invite-reservations", inviteReservationRoutes);
app.route("/api/guest-contact-proposals", guestContactProposalRoutes);
app.route("/api/scheduler", schedulerRoutes);

// ---- 内部専用: 会社概要のバックグラウンド生成の自己連鎖呼び出し（一般ユーザーの認証は使わず、共有シークレットで保護） ----
app.post("/api/internal/sweep-pending-summaries", async (c) => {
  const secret = c.req.header("x-internal-task-secret");
  if (!secret || secret !== c.env.INTERNAL_TASK_SECRET) {
    return c.json({ error: { code: "forbidden", message: "許可されていないリクエストです" } }, 403);
  }
  const { createDb } = await import("./db/index.ts");
  const db = createDb(c.env.DB);
  const { hop } = await c.req.json<{ hop?: number }>().catch(() => ({ hop: 0 }));
  const origin = new URL(c.req.url).origin;
  c.executionCtx.waitUntil(sweepPendingCompanySummaries(db, c.env, origin, hop ?? 0));
  return c.json({ ok: true });
});

// ---- 内部専用: 所在地（都道府県）の自動入力の自己連鎖呼び出し（共有シークレットで保護） ----
app.post("/api/internal/sweep-pending-prefectures", async (c) => {
  const secret = c.req.header("x-internal-task-secret");
  if (!secret || secret !== c.env.INTERNAL_TASK_SECRET) {
    return c.json({ error: { code: "forbidden", message: "許可されていないリクエストです" } }, 403);
  }
  const { createDb } = await import("./db/index.ts");
  const db = createDb(c.env.DB);
  const { hop } = await c.req.json<{ hop?: number }>().catch(() => ({ hop: 0 }));
  const origin = new URL(c.req.url).origin;
  c.executionCtx.waitUntil(sweepPendingPrefectures(db, c.env, origin, hop ?? 0));
  return c.json({ ok: true });
});

// ---- 内部専用: ご縁さがしの検索ジョブ（裏で実行する検索）の自己連鎖呼び出し（共有シークレットで保護） ----
app.post("/api/internal/run-enishi-search-job", async (c) => {
  const secret = c.req.header("x-internal-task-secret");
  if (!secret || secret !== c.env.INTERNAL_TASK_SECRET) {
    return c.json({ error: { code: "forbidden", message: "許可されていないリクエストです" } }, 403);
  }
  const { createDb } = await import("./db/index.ts");
  const { runSearchJobStep } = await import("./services/enishi-search-job.ts");
  const db = createDb(c.env.DB);
  const { jobId, hop } = await c.req.json<{ jobId?: string; hop?: number }>().catch(() => ({} as { jobId?: string; hop?: number }));
  if (!jobId) return c.json({ error: { code: "invalid_input", message: "jobId がありません" } }, 400);
  const origin = new URL(c.req.url).origin;
  c.executionCtx.waitUntil(runSearchJobStep(db, c.env, jobId, origin, hop ?? 0));
  return c.json({ ok: true });
});

// ---- 内部専用: 既存チームの仮プロフィール生成の自己連鎖呼び出し（共有シークレットで保護） ----
app.post("/api/internal/team-profile-backfill", async (c) => {
  const secret = c.req.header("x-internal-task-secret");
  if (!secret || secret !== c.env.INTERNAL_TASK_SECRET) {
    return c.json({ error: { code: "forbidden", message: "許可されていないリクエストです" } }, 403);
  }
  const { createDb } = await import("./db/index.ts");
  const db = createDb(c.env.DB);
  const { hop, retryFailed } = await c.req.json<{ hop?: number; retryFailed?: boolean }>().catch(() => ({ hop: 0, retryFailed: false }));
  const origin = new URL(c.req.url).origin;
  c.executionCtx.waitUntil(sweepTeamProfileBackfill(db, c.env, origin, hop ?? 0, !!retryFailed));
  return c.json({ ok: true });
});

// ---- 内部専用: 「私の羅針盤」の分析を裏で実行する（毎分の定期実行 Worker（packages/reminder-worker）から呼ぶ。共有シークレットで保護） ----
app.post("/api/internal/run-compass-jobs", async (c) => {
  const secret = c.req.header("x-internal-task-secret");
  if (!secret || !c.env.REMINDER_CRON_SECRET || secret !== c.env.REMINDER_CRON_SECRET) {
    return c.json({ error: { code: "forbidden", message: "許可されていないリクエストです" } }, 403);
  }
  const { createDb } = await import("./db/index.ts");
  const { runQueuedCompassJobs } = await import("./services/compass-job.ts");
  const db = createDb(c.env.DB);
  // 分析には数分かかることがあるので、少しずつ書き送って、接続を切られないようにする
  return streamText(c, async (stream) => {
    const beat = setInterval(() => { void stream.write("."); }, 10_000);
    try {
      await stream.writeln(JSON.stringify(await runQueuedCompassJobs(db, c.env)));
    } finally {
      clearInterval(beat);
    }
  });
});

// ---- 内部専用: 予定のリマインド通知の送信（毎時の定期実行 Worker（packages/reminder-worker）から呼ぶ。共有シークレットで保護） ----
app.post("/api/internal/send-reminders", async (c) => {
  const secret = c.req.header("x-internal-task-secret");
  if (!secret || !c.env.REMINDER_CRON_SECRET || secret !== c.env.REMINDER_CRON_SECRET) {
    return c.json({ error: { code: "forbidden", message: "許可されていないリクエストです" } }, 403);
  }
  const { createDb } = await import("./db/index.ts");
  const { runEventReminders } = await import("./services/event-reminders.ts");
  const db = createDb(c.env.DB);
  const result = await runEventReminders(db, c.env);
  // 毎時の定期実行のついでに、使われなかったゲスト用URLの予約（期限切れ）を削除する
  const { purgeExpiredReservations } = await import("./services/invite-reservations.ts");
  const purgedReservations = await purgeExpiredReservations(db, Math.floor(Date.now() / 1000));
  // お繋ぎ（ご紹介）の催促（メンバー：2日目／外部の人：日程の準備から2日目・7日目）
  const { runOtsunagiSweep } = await import("./services/otsunagi.ts");
  const otsunagi = await runOtsunagiSweep(db, c.env).catch((e) => { console.error("[otsunagi sweep] failed", e); return null; });
  // 1回だけの整理: 複数日確定のミーティングで、参加しない日まで登録されていたGoogleカレンダーの予定を、メンバー全員分、順に直す（完了したら何もしない）
  const { runCalendarCleanupBatch } = await import("./services/memberCalendarSync.ts");
  c.executionCtx.waitUntil(runCalendarCleanupBatch(db, c.env).catch((e) => console.error("[calendar cleanup] failed", e)));
  // 1回だけの整理: 会議URLが入っていなかった、主催者のGoogleカレンダーの予定を、順に直す（完了したら何もしない）
  const { runHostCalendarUrlRepairBatch } = await import("./services/conferenceService.ts");
  c.executionCtx.waitUntil(runHostCalendarUrlRepairBatch(db, c.env).catch((e) => console.error("[calendar url repair] failed", e)));
  return c.json({ ok: true, ...result, purgedReservations, otsunagi });
});

// ---- 公開アプリ設定（認証不要・全ユーザー対象） ----
app.get("/api/settings", async (c) => {
  const { createDb, schema } = await import("./db/index.ts");
  const db = createDb(c.env.DB);
  const design = await db.select().from(schema.cardDesigns).get();
  return c.json({
    data: {
      appTitle:          design?.appTitle          ?? "白樺クエスト",
      appLogo:           design?.appLogo           ?? "🃏",
      appPointName:      design?.appPointName      ?? "pt",
      termQuest:         design?.termQuest         ?? "お題",
      termUsp:           design?.termUsp           ?? "USP",
      termOneOnOne:      design?.termOneOnOne      ?? "1to1",
      termExternalGuest: design?.termExternalGuest ?? "外部ゲスト",
      termEnishi:        design?.termEnishi        ?? "ご縁",
      termBusinessCommunity: design?.termBusinessCommunity ?? "ビジネスコミュニティ",
      termSheetMemo:     design?.termSheetMemo     ?? "もらった資料のメモ",
      characterImageKey: design?.characterImageKey ?? null,
      timezone:          design?.timezone          ?? "Asia/Tokyo",
      theme:             design?.theme             ?? "playful",
      externalContactMode: design?.externalContactMode === "dm" ? "dm" : "email",
    },
  });
});

// ---- 公開キャラクター画像配信（R2 or デフォルト） ----
app.get("/api/character-image", async (c) => {
  const { createDb, schema } = await import("./db/index.ts");
  const db = createDb(c.env.DB);
  const design = await db.select({ characterImageKey: schema.cardDesigns.characterImageKey }).from(schema.cardDesigns).get();

  if (!design?.characterImageKey) {
    // カスタム未設定: 404 を返してフロントはデフォルト画像を使う
    return c.json({ error: { code: "not_found", message: "カスタムキャラクター画像が未設定です" } }, 404);
  }

  const obj = await c.env.R2.get(design.characterImageKey);
  if (!obj) return c.json({ error: { code: "not_found", message: "画像が見つかりません" } }, 404);

  const contentType = obj.httpMetadata?.contentType ?? "image/png";
  const buf = await obj.arrayBuffer();
  return new Response(buf, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=60",
    },
  });
});

// ---- 公開 USP 一覧（メンバー登録・プロフィール編集で使用、認証不要） ----
app.get("/api/usps", async (c) => {
  const { createDb, schema } = await import("./db/index.ts");
  const db = createDb(c.env.DB);
  const usps = await db.select().from(schema.usps).orderBy(schema.usps.sortOrder).all();
  return c.json({ data: usps });
});
// カード発注設定は公開（認証不要）、発注自体は認証必須
app.use("/api/card-orders/*", authMiddleware);
app.route("/api", cardOrderRoutes);

// 管理者ルートは index.ts 側でミドルウェアを適用
app.use("/api/admin/*", authMiddleware, adminMiddleware);
app.route("/api/admin", adminRoutes);

// ---- 404 ----
app.notFound((c) =>
  c.json({ error: { code: "not_found", message: "エンドポイントが見つかりません" } }, 404)
);

// ---- エラーハンドラー ----
app.onError((err, c) => {
  console.error("[ERROR]", err);
  return c.json(
    { error: { code: "internal_error", message: "サーバーエラーが発生しました。しばらく経ってからお試しください。" } },
    500
  );
});

export default app;
