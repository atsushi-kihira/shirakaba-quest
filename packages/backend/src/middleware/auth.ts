// =============================================================
// 認証ミドルウェア — Bearer token 検証
// =============================================================
import { createMiddleware } from "hono/factory";
import { eq } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { isAllowedForStatsAdmin } from "../services/admin-roles.ts";
import { verifySession } from "../services/auth.ts";
import { findLinkedFullAdmin, getMemberAccess, isAllowedForMember } from "../services/support-teams.ts";
import { resolveEffectiveMemberId } from "../services/resolve-member.ts";
import type { Env, Variables } from "../types.ts";

/** 認証必須ミドルウェア */
export const authMiddleware = createMiddleware<{
  Bindings: Env;
  Variables: Variables;
}>(async (c, next) => {
  const authorization = c.req.header("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return c.json(
      { error: { code: "unauthorized", message: "ログインが必要です" } },
      401
    );
  }

  const rawToken = authorization.slice("Bearer ".length);
  const db = createDb(c.env.DB);
  const result = await verifySession({ db, rawToken });

  if (!result) {
    return c.json(
      { error: { code: "session_expired", message: "セッションが期限切れです。再度ログインしてください。" } },
      401
    );
  }

  c.set("userId", result.userId);
  c.set("userType", result.userType);

  // 管理者でログインしていても、同じメールアドレスのメンバー登録がある人は、管理画面以外ではメンバー本人として扱う。
  // （管理者ログインで入った人が、マイページや各種機能でメンバーとしての機能を使えない状態を防ぐため。
  //   メンバーとしてログインした場合と同じ機能・同じ表示になる。管理画面とログイン情報の取得は管理者のまま）
  if (result.userType === "admin") {
    const path = c.req.path;
    if (!path.startsWith("/api/admin") && !path.startsWith("/api/auth")) {
      const memberId = await resolveEffectiveMemberId(db, result.userId, "admin");
      if (memberId) {
        c.set("userId", memberId);
        c.set("userType", "member");
      } else {
        // メンバー登録のない「メンバートラフィックライトレポート」タイプの管理者は、メンバー向けの機能（なかま・プロフィールなど）を使えない
        const admin = await db.select({ role: schema.admins.role }).from(schema.admins).where(eq(schema.admins.id, result.userId)).get();
        if (admin?.role === "stats") {
          return c.json({ error: { code: "forbidden", message: "この管理者の権限では、この操作はできません。" } }, 403);
        }
      }
    }
  }
  await next();
});

/** 管理者専用ミドルウェア（authMiddleware の後に使う） */
export const adminMiddleware = createMiddleware<{
  Bindings: Env;
  Variables: Variables;
}>(async (c, next) => {
  const userType = c.get("userType");
  // サポートチームの権限を持つメンバーは、許された機能のAPIだけ使える
  if (userType === "member") {
    const db = createDb(c.env.DB);
    // 管理者でもある人（同じメールアドレスの管理者がいる人）は、サポートチームの設定にかかわらず、管理者として扱う（管理者の権限が優先される）
    const linkedAdmin = await findLinkedFullAdmin(db, c.get("userId"));
    if (linkedAdmin) {
      c.set("userId", linkedAdmin.id);
      c.set("userType", "admin");
      c.set("adminRole", linkedAdmin.role);
      await next();
      return;
    }
    const access = await getMemberAccess(db, c.get("userId"));
    if (!isAllowedForMember(access, c.req.method, c.req.path)) {
      return c.json({ error: { code: "forbidden", message: "この操作を行う権限がありません" } }, 403);
    }
    c.set("adminRole", "support");
    await next();
    return;
  }
  if (userType !== "admin") {
    return c.json(
      { error: { code: "forbidden", message: "管理者権限が必要です" } },
      403
    );
  }
  // 管理者のタイプを確認する。「メンバートラフィックライトレポート」タイプは、決められたAPIしか使えない
  const db = createDb(c.env.DB);
  const admin = await db.select({ role: schema.admins.role }).from(schema.admins).where(eq(schema.admins.id, c.get("userId"))).get();
  if (!admin) {
    return c.json({ error: { code: "forbidden", message: "管理者権限が必要です" } }, 403);
  }
  c.set("adminRole", admin.role);
  if (admin.role === "stats" && !isAllowedForStatsAdmin(c.req.method, c.req.path)) {
    return c.json({ error: { code: "forbidden", message: "この管理者の権限では、この操作はできません。" } }, 403);
  }
  await next();
});
