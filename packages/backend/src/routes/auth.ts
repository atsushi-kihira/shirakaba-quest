// =============================================================
// 認証ルート
// POST /api/auth/request-otp
// POST /api/auth/verify-otp
// POST /api/auth/logout
// GET  /api/auth/me
// =============================================================
import { Hono } from "hono";
import { createDb, schema } from "../db/index.ts";
import {
  generateOtpCode,
  storeOtp,
  verifyAndConsumeOtp,
  findUserByEmail,
  createSession,
  deleteSession,
} from "../services/auth.ts";
import { MailService } from "../services/mailer.ts";
import { getMemberAccess, hasAnyAdminAccess, visibleFeatures } from "../services/support-teams.ts";
import { hasMemberRole } from "../services/member-roles.ts";
import { sendFirstLoginWelcome } from "../services/first-login-welcome.ts";
import { recordAccess } from "../services/access-log.ts";
import { maybeStartTeamBackfill } from "../services/team-backfill.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { eq } from "drizzle-orm";
import type { Env, Variables } from "../types.ts";

export const authRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// ---- POST /api/auth/request-otp ----
authRoutes.post("/request-otp", async (c) => {
  const { email, context } = await c.req.json<{
    email: string;
    context?: "admin" | "member";  // 管理者ログイン時は "admin" を渡す
  }>();

  if (!email || !email.includes("@")) {
    return c.json(
      { error: { code: "invalid_email", message: "メールアドレスが正しくありません" } },
      400
    );
  }

  const db = createDb(c.env.DB);
  const found = await findUserByEmail(db, email.toLowerCase(), context ?? "member");

  if (!found) {
    return c.json({
      error: {
        code: "email_not_registered",
        message: "このメールアドレスは登録されていません。メールアドレスをご確認ください。",
      },
    }, 404);
  }

  // メンバーの場合はアクティブか確認
  if (found.userType === "member") {
    const member = await db
      .select({ status: schema.members.status })
      .from(schema.members)
      .where(eq(schema.members.id, found.id))
      .get();

    // pending（承認待ち）・guest（ゲストユーザー）は、限定機能のゲストとしてログインできるようにする（フロント側でUIを制限）
    if (member?.status === "on_leave") {
      return c.json({
        ok: false,
        status: "on_leave",
        message: "このアカウントは現在休会中です。管理者にお問い合わせください。",
      });
    }
    if (member?.status === "rejected") {
      return c.json({
        ok: false,
        status: "rejected",
        message: "このアカウントのご利用は承認されませんでした。ご不明な点は管理者にお問い合わせください。",
      });
    }
  }

  const code = generateOtpCode();
  await storeOtp({ kv: c.env.KV, email: email.toLowerCase(), code });

  const design = await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get();
  const appTitle = design?.appTitle ?? "白樺クエスト";

  const mailer = new MailService(db, c.env);
  await mailer.send("otp_login", email, { appTitle, otpCode: code });

  return c.json({ ok: true });
});

// ---- POST /api/auth/verify-otp ----
authRoutes.post("/verify-otp", async (c) => {
  const { email, code, context } = await c.req.json<{
    email: string;
    code: string;
    context?: "admin" | "member";
  }>();

  if (!email || !code) {
    return c.json(
      { error: { code: "missing_fields", message: "メールアドレスとコードは必須です" } },
      400
    );
  }

  const isValid = await verifyAndConsumeOtp({
    kv: c.env.KV,
    email: email.toLowerCase(),
    code,
  });

  if (!isValid) {
    return c.json(
      { error: { code: "invalid_otp", message: "コードが正しくないか、有効期限が切れています" } },
      401
    );
  }

  const db = createDb(c.env.DB);
  const found = await findUserByEmail(db, email.toLowerCase(), context ?? "member");

  if (!found) {
    return c.json(
      { error: { code: "user_not_found", message: "アカウントが見つかりません" } },
      404
    );
  }

  const rawToken = await createSession({
    db,
    userId: found.id,
    userType: found.userType,
  });

  // 初めてのログインなら「ようこそ」の通知とメールを配信する（失敗してもログイン自体は成功させる）
  if (found.userType === "member") {
    try {
      await sendFirstLoginWelcome({
        db, env: c.env, waitUntil: (p) => c.executionCtx.waitUntil(p), memberId: found.id,
      });
    } catch (e) {
      console.error("[first-login welcome] failed", found.id, e);
    }
  }

  // ユーザー情報を返す（パスワード等センシティブなものは除く）
  // status は isApprovedMember() の判定に使われるため必須。これを省くと、
  // ログイン直後に承認済み専用画面へ遷移した際、/auth/me の再取得が
  // 完了するまでの一瞬「未承認」と誤判定されてホームへ弾かれてしまう。
  const userInfo = found.userType === "member"
    ? {
        id: found.user.id,
        name: (found.user as typeof schema.members.$inferSelect).name,
        email: (found.user as typeof schema.members.$inferSelect).email,
        emoji: (found.user as typeof schema.members.$inferSelect).emoji,
        bgColor: (found.user as typeof schema.members.$inferSelect).bgColor,
        status: (found.user as typeof schema.members.$inferSelect).status,
      }
    : {
        id: found.user.id,
        name: (found.user as typeof schema.admins.$inferSelect).name,
        email: (found.user as typeof schema.admins.$inferSelect).email,
        emoji: "⚙️",
        bgColor: "bg-stone-100",
        role: (found.user as typeof schema.admins.$inferSelect).role,
      };

  return c.json({
    token: rawToken,
    userType: found.userType,
    user: userInfo,
  });
});

// ---- POST /api/auth/logout ----
authRoutes.post("/logout", async (c) => {
  const authorization = c.req.header("Authorization");
  if (authorization?.startsWith("Bearer ")) {
    const rawToken = authorization.slice("Bearer ".length);
    const db = createDb(c.env.DB);
    await deleteSession({ db, rawToken });
  }
  return c.json({ ok: true });
});

/** 管理者と同じメールアドレスのメンバー登録（なければ null） */
async function findLinkedMember(db: ReturnType<typeof createDb>, email: string) {
  return (await db.select().from(schema.members).where(eq(schema.members.email, email)).get()) ?? null;
}

// ---- GET /api/auth/me ----
authRoutes.get("/me", authMiddleware, async (c) => {
  const userId = c.get("userId");
  const userType = c.get("userType");
  const db = createDb(c.env.DB);

  // この機能ができる前からあるチームの「仮のプロフィール・役割」を、公開後に最初に誰かがアプリを開いたときに、バックグラウンドで作り始める
  c.executionCtx.waitUntil(maybeStartTeamBackfill(db, c.env, new URL(c.req.url).origin));

  if (userType === "member") {
    const member = await db
      .select()
      .from(schema.members)
      .where(eq(schema.members.id, userId))
      .get();

    if (!member) {
      return c.json(
        { error: { code: "not_found", message: "メンバーが見つかりません" } },
        404
      );
    }

    const [isPilot1, isPilot2] = await Promise.all([
      hasMemberRole(db, member.id, "pilot1"),
      hasMemberRole(db, member.id, "pilot2"),
    ]);

    // サポートチームの役割から受け取った権限（管理ダッシュボードへのアクセス・特別な権限）
    const access = await getMemberAccess(db, member.id);
    const adminAccess = { available: hasAnyAdminAccess(access), full: access.full, features: visibleFeatures(access), permissions: [...access.permissions] };

    // 訪問回数の集計用に記録する（管理画面の「利用状況」）。失敗してもログイン情報の取得には影響させない
    c.executionCtx.waitUntil(recordAccess(db, member.id));

    return c.json({
      data: {
        id: member.id,
        name: member.name,
        email: member.email,
        emoji: member.emoji,
        bgColor: member.bgColor,
        userType: "member",
        status: member.status,
        avatarImageKey: member.avatarImageKey ?? null,
        timezone: (member as typeof member & { timezone?: string | null }).timezone ?? null,
        personalTheme: member.personalTheme ?? null,
        calendarDesign: member.calendarDesign ?? null,
        businessCommunityJoinedDate: member.businessCommunityJoinedDate ?? null,
        prefecture: member.prefecture ?? null,
        prefectureStatus: member.prefectureStatus,
        isPilot1,
        isPilot2,
        adminAccess,
      },
    });
  }

  // admin
  const admin = await db
    .select()
    .from(schema.admins)
    .where(eq(schema.admins.id, userId))
    .get();

  if (!admin) {
    return c.json(
      { error: { code: "not_found", message: "管理者が見つかりません" } },
      404
    );
  }

  // 同じメールアドレスのメンバー登録がある管理者は、メンバーとしての情報も返す
  // （id はメンバーIDにして、メンバー向け画面の「自分」の判定をメンバーでログインした場合と同じにする。adminId が管理者ID）
  const linked = await findLinkedMember(db, admin.email);
  if (linked) {
    const [isPilot1, isPilot2] = await Promise.all([
      hasMemberRole(db, linked.id, "pilot1"),
      hasMemberRole(db, linked.id, "pilot2"),
    ]);
    return c.json({
      data: {
        id: linked.id,
        adminId: admin.id,
        name: linked.name,
        email: admin.email,
        emoji: linked.emoji,
        bgColor: linked.bgColor,
        userType: "admin",
        role: admin.role,
        status: linked.status,
        avatarImageKey: linked.avatarImageKey ?? null,
        timezone: linked.timezone ?? null,
        personalTheme: linked.personalTheme ?? null,
        calendarDesign: linked.calendarDesign ?? null,
        businessCommunityJoinedDate: linked.businessCommunityJoinedDate ?? null,
        prefecture: linked.prefecture ?? null,
        prefectureStatus: linked.prefectureStatus,
        isPilot1,
        isPilot2,
      },
    });
  }

  return c.json({
    data: {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      emoji: "⚙️",
      bgColor: "bg-stone-100",
      userType: "admin",
      role: admin.role,
    },
  });
});
