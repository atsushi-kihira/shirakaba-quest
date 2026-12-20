// =============================================================
// メンバールート
// GET  /api/members          → 一覧（プライバシーフィルタリング付き）
// GET  /api/members/:id      → 詳細
// PATCH /api/members/me      → 自分のプロフィール編集
// =============================================================
import { Hono } from "hono";
import { eq, and, or, like, sum, desc, ne } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { getMemberSeasonPoints } from "../services/season-ranking.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { newId } from "../services/auth.ts";
import { scanCard } from "../services/ocr.ts";
import { resolveEffectiveMemberId } from "../services/resolve-member.ts";
import { saveCardImage, saveAvatarImage, getCardImageDataUrl } from "../services/card-image.ts";
import { checkAndAwardBadges } from "../services/badge.ts";
import { getActiveSeasonPoints } from "../services/season-points.ts";
import { VALID_THEMES } from "../services/theme.ts";
import { isCalendarDesign } from "@shared/calendar-design";
import { loadBigCategoryMap } from "../services/big-categories.ts";
import { loadSupportTeamsByMember } from "../services/support-teams.ts";
import { buildProfilePatch, type ProfileBody } from "../services/member-profile.ts";
import { prefecturePatch, sweepPendingPrefectures } from "../services/prefecture.ts";
import type { Env, Variables } from "../types.ts";
import type { Skill } from "@shared/types";

export const memberRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// ---- GET /api/members/:id/avatar (公開 — 認証不要) ----
// authMiddleware より前に登録することで <img> タグからも取得可能にする
memberRoutes.get("/:id/avatar", async (c) => {
  const db = createDb(c.env.DB);
  const targetId = c.req.param("id");

  const member = await db
    .select({ avatarImageKey: schema.members.avatarImageKey })
    .from(schema.members)
    .where(eq(schema.members.id, targetId))
    .get();

  if (!member?.avatarImageKey) {
    return c.json({ error: { code: "not_found", message: "アバター画像が設定されていません" } }, 404);
  }

  const obj = await c.env.R2.get(member.avatarImageKey);
  if (!obj) return c.json({ error: { code: "not_found", message: "画像が見つかりません" } }, 404);

  const contentType = obj.httpMetadata?.contentType ?? "image/jpeg";
  const buf = await obj.arrayBuffer();
  return new Response(buf, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=60",
    },
  });
});

memberRoutes.use("*", authMiddleware);

// ---- GET /api/members ----
memberRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const rawUserId = c.get("userId");
  const userType  = c.get("userType");

  // 管理者の場合は対応するメンバーIDを取得（なければ rawUserId をフォールバックで使用）
  const viewerId = (await resolveEffectiveMemberId(db, rawUserId, userType)) ?? rawUserId;

  // アクティブなメンバーを全件取得
  const allMembers = await db
    .select()
    .from(schema.members)
    .where(eq(schema.members.status, "active"))
    .all();

  // 自分との Connection を取得
  const myConnections = await db
    .select()
    .from(schema.connections)
    .where(eq(schema.connections.fromMemberId, viewerId))
    .all();

  const connectionMap = new Map(myConnections.map((c) => [c.toMemberId, c]));

  // 自分の完了済み1to1（相手ごとの直近実施日・回数）
  const myCompletedSessions = await db
    .select({
      requesterId: schema.oneOnOneSessions.requesterId,
      responderId: schema.oneOnOneSessions.responderId,
      completedAt: schema.oneOnOneSessions.completedAt,
    })
    .from(schema.oneOnOneSessions)
    .where(
      and(
        eq(schema.oneOnOneSessions.status, "completed"),
        or(
          eq(schema.oneOnOneSessions.requesterId, viewerId),
          eq(schema.oneOnOneSessions.responderId, viewerId)
        )
      )
    )
    .all();

  const oneOnOneStatsMap = new Map<string, { count: number; lastAt: number | null }>();
  for (const s of myCompletedSessions) {
    const partnerId = s.requesterId === viewerId ? s.responderId : s.requesterId;
    const stat = oneOnOneStatsMap.get(partnerId) ?? { count: 0, lastAt: null };
    stat.count += 1;
    if (s.completedAt != null && (stat.lastAt === null || s.completedAt > stat.lastAt)) {
      stat.lastAt = s.completedAt;
    }
    oneOnOneStatsMap.set(partnerId, stat);
  }

  // 外部人脈の登録件数（非公開を除く）・詳細公開件数
  const allContactRows = await db
    .select({ ownerMemberId: schema.externalContacts.ownerMemberId, visibility: schema.externalContacts.visibility })
    .from(schema.externalContacts)
    .where(ne(schema.externalContacts.visibility, "private"))
    .all();

  const contactStatsMap = new Map<string, { total: number; detail: number }>();
  for (const row of allContactRows) {
    const stat = contactStatsMap.get(row.ownerMemberId) ?? { total: 0, detail: 0 };
    stat.total += 1;
    if (row.visibility === "full") stat.detail += 1;
    contactStatsMap.set(row.ownerMemberId, stat);
  }

  // 所属しているサポートチーム（役割。リーダーかどうかも）
  const supportTeamsMap = await loadSupportTeamsByMember(db);
  const bigCategoryMap = await loadBigCategoryMap(db);

  const result = allMembers.map((member) => {
    const isSelf = member.id === viewerId;
    const conn = connectionMap.get(member.id);
    // 自分自身のレコードには "self" を返すことで、フロントで確実に識別できるようにする
    const connStatus: "none" | "digital" | "real" | "self" = isSelf
      ? "self"
      : ((conn?.status ?? "none") as "none" | "digital" | "real");
    const isUnlocked = isSelf || connStatus === "digital" || connStatus === "real";

    return {
      id: member.id,
      name: member.name,
      furigana: member.furigana,
      romaji: member.romaji,
      emoji: member.emoji,
      bgColor: member.bgColor,
      category: member.category,
      businessDescription: member.businessDescription,
      skills: parseJson<Skill[]>(member.skills, []),
      connectionStatus: connStatus,
      hasCardImage: isUnlocked ? !!member.cardImageKey : false,
      avatarImageKey: member.avatarImageKey ?? null,
      // 個人情報は1to1後のみ
      company:      isUnlocked ? member.company      : null,
      role:         isUnlocked ? member.role         : null,
      phone:        isUnlocked ? member.phone        : null,
      address:      isUnlocked ? member.address      : null,
      email:        isUnlocked ? member.email        : null,
      qrCodeUrl:    isUnlocked ? member.qrCodeUrl    : null,
      facebookUrl:  isUnlocked ? member.facebookUrl  : null,
      linkedinUrl:  isUnlocked ? member.linkedinUrl  : null,
      instagramUrl: isUnlocked ? member.instagramUrl : null,
      customFields: isUnlocked ? parseJson(member.customFields, {}) : null,
      characterKey: member.characterKey ?? null,
      businessCommunityJoinedDate: member.businessCommunityJoinedDate ?? null,
      // 所在地（都道府県）と、アカウント登録日時。なかま一覧の並べ替え・グループ分けに使う
      prefecture: member.prefecture ?? null,
      registeredAt: member.createdAt,
      oneOnOneCount: oneOnOneStatsMap.get(member.id)?.count ?? 0,
      lastOneOnOneAt: oneOnOneStatsMap.get(member.id)?.lastAt ?? null,
      externalContactCount: contactStatsMap.get(member.id)?.total ?? 0,
      externalContactDetailCount: contactStatsMap.get(member.id)?.detail ?? 0,
      supportTeams: supportTeamsMap.get(member.id) ?? [],
      bigCategory: (member.bigCategoryId && bigCategoryMap.get(member.bigCategoryId)) || null,
    };
  });

  return c.json({ data: result });
});

// ---- GET /api/members/:id ----
memberRoutes.get("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const viewerId = c.get("userId");
  const targetId = c.req.param("id");

  const member = await db
    .select()
    .from(schema.members)
    .where(and(eq(schema.members.id, targetId), eq(schema.members.status, "active")))
    .get();

  if (!member) {
    return c.json(
      { error: { code: "not_found", message: "メンバーが見つかりません" } },
      404
    );
  }

  // 自分との Connection を確認
  let connStatus: "none" | "digital" | "real" | "self" = "none";
  if (viewerId === targetId) {
    connStatus = "self";
  } else {
    const conn = await db
      .select({ status: schema.connections.status })
      .from(schema.connections)
      .where(
        and(
          eq(schema.connections.fromMemberId, viewerId),
          eq(schema.connections.toMemberId, targetId)
        )
      )
      .get();
    connStatus = (conn?.status as "none" | "digital" | "real") ?? "none";
  }

  const isUnlocked = connStatus !== "none";

  // 外部人脈の登録件数（非公開を除く）・詳細公開件数
  const targetContactRows = await db
    .select({ visibility: schema.externalContacts.visibility })
    .from(schema.externalContacts)
    .where(and(eq(schema.externalContacts.ownerMemberId, targetId), ne(schema.externalContacts.visibility, "private")))
    .all();
  const externalContactCount = targetContactRows.length;
  const externalContactDetailCount = targetContactRows.filter((r) => r.visibility === "full").length;

  return c.json({
    data: {
      id: member.id,
      name: member.name,
      furigana: member.furigana,
      romaji: member.romaji,
      emoji: member.emoji,
      bgColor: member.bgColor,
      category: member.category,
      businessDescription: member.businessDescription,
      skills: parseJson<Skill[]>(member.skills, []),
      connectionStatus: connStatus,
      hasCardImage: isUnlocked ? !!member.cardImageKey : false,
      avatarImageKey: member.avatarImageKey ?? null,
      company:      isUnlocked ? member.company      : null,
      role:         isUnlocked ? member.role         : null,
      phone:        isUnlocked ? member.phone        : null,
      address:      isUnlocked ? member.address      : null,
      email:        isUnlocked ? member.email        : null,
      qrCodeUrl:    isUnlocked ? member.qrCodeUrl    : null,
      facebookUrl:  isUnlocked ? member.facebookUrl  : null,
      linkedinUrl:  isUnlocked ? member.linkedinUrl  : null,
      instagramUrl: isUnlocked ? member.instagramUrl : null,
      customFields: isUnlocked ? parseJson(member.customFields, {}) : null,
      characterKey: member.characterKey ?? null,
      businessCommunityJoinedDate: member.businessCommunityJoinedDate ?? null,
      prefecture: member.prefecture ?? null,
      externalContactCount,
      externalContactDetailCount,
      supportTeams: (await loadSupportTeamsByMember(db, [member.id])).get(member.id) ?? [],
      bigCategory: (member.bigCategoryId && (await loadBigCategoryMap(db)).get(member.bigCategoryId)) || null,
    },
  });
});

// ---- PATCH /api/members/me ----
memberRoutes.patch("/me", async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.get("userId");
  const userType = c.get("userType");

  if (userType !== "member") {
    return c.json({ error: { code: "forbidden", message: "メンバーのみ利用可能です" } }, 403);
  }

  const body = await c.req.json<ProfileBody>().catch(() => ({} as ProfileBody));
  const built = buildProfilePatch(body, Math.floor(Date.now() / 1000));
  if (!built.ok) return c.json({ error: { code: "invalid_input", message: built.message } }, 400);

  const current = await db.select({ company: schema.members.company, address: schema.members.address, prefectureStatus: schema.members.prefectureStatus })
    .from(schema.members).where(eq(schema.members.id, userId)).get();
  const prefPatch = prefecturePatch(body, current ?? null);
  await db.update(schema.members).set({ ...built.patch, ...prefPatch }).where(eq(schema.members.id, userId));
  if (prefPatch?.prefectureStatus === "pending") {
    c.executionCtx.waitUntil(sweepPendingPrefectures(db, c.env, new URL(c.req.url).origin, 0));
  }

  return c.json({ ok: true });
});

// ---- PATCH /api/members/me/theme ----
// 自分のアカウント表示にのみ適用される個人用カラーテーマを設定する（null で解除しアプリ全体のテーマに戻す）
memberRoutes.patch("/me/theme", async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.get("userId");
  const userType = c.get("userType");

  if (userType !== "member") {
    return c.json({ error: { code: "forbidden", message: "メンバーのみ利用可能です" } }, 403);
  }

  const body = await c.req.json<{ theme?: string | null }>().catch(() => ({ theme: undefined }));
  if (body.theme !== null && body.theme !== undefined && !VALID_THEMES.includes(body.theme as (typeof VALID_THEMES)[number])) {
    return c.json({ error: { code: "invalid_theme", message: "不正なテーマが指定されました" } }, 400);
  }

  await db
    .update(schema.members)
    .set({ personalTheme: body.theme ?? null, updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(schema.members.id, userId));

  return c.json({ ok: true, data: { personalTheme: body.theme ?? null } });
});

// ---- PATCH /api/members/me/calendar-design ----
// ホームのカレンダーの見た目（6種類）を、自分の設定として保存する（null でスタンダードに戻す）
memberRoutes.patch("/me/calendar-design", async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.get("userId");
  const userType = c.get("userType");

  if (userType !== "member") {
    return c.json({ error: { code: "forbidden", message: "メンバーのみ利用可能です" } }, 403);
  }

  const body = await c.req.json<{ design?: string | null }>().catch(() => ({ design: undefined }));
  if (body.design !== null && !isCalendarDesign(body.design)) {
    return c.json({ error: { code: "invalid_design", message: "カレンダーの見た目を選び直してください" } }, 400);
  }

  await db
    .update(schema.members)
    .set({ calendarDesign: body.design, updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(schema.members.id, userId));

  return c.json({ ok: true, data: { calendarDesign: body.design } });
});

// ---- POST /api/members/me/card-image ----
// ---- POST /api/members/me/avatar ----
// 自分のアバター画像をR2に保存する
memberRoutes.post("/me/avatar", async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.get("userId");
  const userType = c.get("userType");

  if (userType !== "member") {
    return c.json({ error: { code: "forbidden", message: "メンバーのみ利用可能です" } }, 403);
  }

  const body = await c.req.json<{ imageBase64?: string }>();
  if (!body.imageBase64) {
    return c.json({ error: { code: "bad_request", message: "画像データが必要です" } }, 400);
  }

  const key = await saveAvatarImage(c.env.R2, userId, body.imageBase64);

  await db
    .update(schema.members)
    .set({ avatarImageKey: key, updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(schema.members.id, userId));

  return c.json({ ok: true });
});

// ---- DELETE /api/members/me/avatar ----
memberRoutes.delete("/me/avatar", async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.get("userId");

  await db
    .update(schema.members)
    .set({ avatarImageKey: null, updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(schema.members.id, userId));

  return c.json({ ok: true });
});

// 自分のカード画像（表面）をR2に保存する
memberRoutes.post("/me/card-image", async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.get("userId");
  const userType = c.get("userType");

  if (userType !== "member") {
    return c.json({ error: { code: "forbidden", message: "メンバーのみ利用可能です" } }, 403);
  }

  const body = await c.req.json<{ imageBase64?: string }>();
  if (!body.imageBase64) {
    return c.json({ error: { code: "bad_request", message: "画像データが必要です" } }, 400);
  }

  const key = await saveCardImage(c.env.R2, userId, body.imageBase64);

  await db
    .update(schema.members)
    .set({ cardImageKey: key, updatedAt: Math.floor(Date.now() / 1000) })
    .where(eq(schema.members.id, userId));

  return c.json({ ok: true });
});

// ---- GET /api/members/:id/card-image ----
// カード画像（表面）をdata URLで返す（自分 or 1to1済みのみ）
memberRoutes.get("/:id/card-image", async (c) => {
  const db = createDb(c.env.DB);
  const rawUserId = c.get("userId");
  const userType = c.get("userType");
  const targetId = c.req.param("id");

  const viewerId = (await resolveEffectiveMemberId(db, rawUserId, userType)) ?? rawUserId;

  let isUnlocked = viewerId === targetId;
  if (!isUnlocked) {
    const conn = await db
      .select({ status: schema.connections.status })
      .from(schema.connections)
      .where(and(eq(schema.connections.fromMemberId, viewerId), eq(schema.connections.toMemberId, targetId)))
      .get();
    isUnlocked = conn?.status === "digital" || conn?.status === "real";
  }

  if (!isUnlocked) {
    return c.json({ error: { code: "forbidden", message: "1to1完了後に閲覧できます" } }, 403);
  }

  const member = await db
    .select({ cardImageKey: schema.members.cardImageKey })
    .from(schema.members)
    .where(eq(schema.members.id, targetId))
    .get();

  if (!member?.cardImageKey) {
    return c.json({ error: { code: "not_found", message: "カード画像がありません" } }, 404);
  }

  const dataUrl = await getCardImageDataUrl(c.env.R2, member.cardImageKey);
  if (!dataUrl) {
    return c.json({ error: { code: "not_found", message: "カード画像がありません" } }, 404);
  }

  return c.json({ data: { imageDataUrl: dataUrl } });
});

// ---- POST /api/members/:id/real-card ----
// 相手のリアルカード（物理名刺）を受け取ったことを記録する
memberRoutes.post("/:id/real-card", async (c) => {
  const db = createDb(c.env.DB);
  const myId = c.get("userId");
  const userType = c.get("userType");
  const targetId = c.req.param("id");

  if (userType !== "member") {
    return c.json({ error: { code: "forbidden", message: "メンバーのみ利用可能です" } }, 403);
  }

  if (myId === targetId) {
    return c.json({ error: { code: "self_request", message: "自分自身のカードは記録できません" } }, 400);
  }

  // 相手が存在するか確認
  const target = await db
    .select({ id: schema.members.id, name: schema.members.name })
    .from(schema.members)
    .where(and(eq(schema.members.id, targetId), eq(schema.members.status, "active")))
    .get();

  if (!target) {
    return c.json({ error: { code: "not_found", message: "メンバーが見つかりません" } }, 404);
  }

  const now = Math.floor(Date.now() / 1000);

  // Connection 取得（なければ作成）
  let conn = await db
    .select()
    .from(schema.connections)
    .where(and(eq(schema.connections.fromMemberId, myId), eq(schema.connections.toMemberId, targetId)))
    .get();

  if (!conn) {
    const newConnId = newId();
    await db.insert(schema.connections).values({
      id: newConnId,
      fromMemberId: myId,
      toMemberId: targetId,
      status: "none",
    });
    conn = await db
      .select()
      .from(schema.connections)
      .where(and(eq(schema.connections.fromMemberId, myId), eq(schema.connections.toMemberId, targetId)))
      .get();
  }

  if (!conn) {
    return c.json({ error: { code: "internal_error", message: "接続記録の作成に失敗しました" } }, 500);
  }

  // すでに real カード取得済み
  if (conn.status === "real") {
    return c.json({ data: { alreadyRecorded: true, message: "すでにリアルカードを受け取り済みです" } });
  }

  // Connection を real に更新
  await db
    .update(schema.connections)
    .set({ status: "real", realCardReceivedAt: now })
    .where(and(eq(schema.connections.fromMemberId, myId), eq(schema.connections.toMemberId, targetId)));

  const seasonPts = await getActiveSeasonPoints(db);
  await db.insert(schema.pointTransactions).values({
    id: newId(),
    memberId: myId,
    delta: seasonPts.realCard,
    reason: "real_card_exchanged",
    relatedId: targetId,
    createdAt: now,
  });

  // バッジ判定
  await checkAndAwardBadges(db, myId, schema);

  console.log(`[REAL CARD] ${myId} received real card from ${targetId}`);
  return c.json({ data: { alreadyRecorded: false, message: `${target.name}さんのリアルカードを受け取りました！ +1pt` } });
});

// ---- GET /api/members/:id/connection-status ----
// 自分と特定メンバーの接続状態を返す（QR受け取り確認ページ用）
memberRoutes.get("/:id/connection-status", async (c) => {
  const db = createDb(c.env.DB);
  const myId = c.get("userId");
  const targetId = c.req.param("id");

  if (myId === targetId) {
    return c.json({ data: { status: "self" } });
  }

  // 相手の基本情報
  const target = await db
    .select({
      id: schema.members.id,
      name: schema.members.name,
      emoji: schema.members.emoji,
      bgColor: schema.members.bgColor,
      category: schema.members.category,
      businessDescription: schema.members.businessDescription,
    })
    .from(schema.members)
    .where(and(eq(schema.members.id, targetId), eq(schema.members.status, "active")))
    .get();

  if (!target) {
    return c.json({ error: { code: "not_found", message: "メンバーが見つかりません" } }, 404);
  }

  const conn = await db
    .select()
    .from(schema.connections)
    .where(and(eq(schema.connections.fromMemberId, myId), eq(schema.connections.toMemberId, targetId)))
    .get();

  return c.json({
    data: {
      member: target,
      status: (conn?.status ?? "none") as "none" | "digital" | "real",
    },
  });
});

// ---- POST /api/members/scan-for-match ----
// カード画像をOCRし、システム内メンバーと照合して候補を返す
memberRoutes.post("/scan-for-match", async (c) => {
  const myId = c.get("userId");
  const userType = c.get("userType");
  const db = createDb(c.env.DB);

  if (userType !== "member") {
    return c.json({ error: { code: "forbidden", message: "メンバーのみ利用可能です" } }, 403);
  }

  const body = await c.req.json<{ imageBase64: string; side?: "front" | "back" }>();
  if (!body.imageBase64) {
    return c.json({ error: { code: "bad_request", message: "画像データが必要です" } }, 400);
  }

  const isDev = c.env.ENVIRONMENT === "development";

  // OCR でカード情報を抽出
  let ocrResult;
  try {
    ocrResult = await scanCard({
      imageBase64: body.imageBase64,
      side: body.side ?? "front",
      visionApiKey: c.env.GOOGLE_VISION_API_KEY ?? "",
      anthropicApiKey: c.env.ANTHROPIC_API_KEY ?? "",
      isDev,
    });
  } catch {
    return c.json({ error: { code: "ocr_failed", message: "カードの読み取りに失敗しました。もう一度試してください。" } }, 500);
  }

  // アクティブなメンバー一覧を取得（自分を除く）
  const members = await db
    .select({
      id: schema.members.id,
      name: schema.members.name,
      furigana: schema.members.furigana,
      email: schema.members.email,
      company: schema.members.company,
      emoji: schema.members.emoji,
      bgColor: schema.members.bgColor,
      category: schema.members.category,
      businessDescription: schema.members.businessDescription,
    })
    .from(schema.members)
    .where(and(eq(schema.members.status, "active")))
    .all();

  const selfIdx = members.findIndex((m) => m.id === myId);
  if (selfIdx !== -1) members.splice(selfIdx, 1);

  // 照合スコアリング
  type Candidate = { id: string; name: string; furigana: string; emoji: string; bgColor: string; category: string; businessDescription: string; score: number };
  const candidates: Candidate[] = [];

  for (const m of members) {
    let score = 0;

    // 名前一致（最重要）
    if (ocrResult.memberName) {
      const ocrName = ocrResult.memberName.replace(/\s/g, "");
      const memberName = m.name.replace(/\s/g, "");
      if (memberName === ocrName) score += 100;
      else if (memberName.includes(ocrName) || ocrName.includes(memberName)) score += 50;
    }

    // メールアドレス一致
    if (ocrResult.email && m.email) {
      if (m.email.toLowerCase() === ocrResult.email.toLowerCase()) score += 80;
    }

    // 会社名一致
    if (ocrResult.company && m.company) {
      if (m.company.includes(ocrResult.company) || ocrResult.company.includes(m.company)) score += 30;
    }

    if (score > 0) {
      candidates.push({
        id: m.id,
        name: m.name,
        furigana: m.furigana,
        emoji: m.emoji,
        bgColor: m.bgColor,
        category: m.category,
        businessDescription: m.businessDescription,
        score,
      });
    }
  }

  // スコア順にソート、上位5件
  candidates.sort((a, b) => b.score - a.score);
  const top5 = candidates.slice(0, 5);

  // 既存 connection 状態も付加
  const myConnections = await db
    .select({ toMemberId: schema.connections.toMemberId, status: schema.connections.status })
    .from(schema.connections)
    .where(eq(schema.connections.fromMemberId, myId))
    .all();
  const connMap = new Map(myConnections.map((c) => [c.toMemberId, c.status]));

  return c.json({
    data: {
      ocr: {
        memberName: ocrResult.memberName ?? null,
        company: ocrResult.company ?? null,
        email: ocrResult.email ?? null,
        role: ocrResult.role ?? null,
      },
      candidates: top5.map((c) => ({
        id: c.id,
        name: c.name,
        furigana: c.furigana,
        emoji: c.emoji,
        bgColor: c.bgColor,
        category: c.category,
        businessDescription: c.businessDescription,
        connectionStatus: (connMap.get(c.id) ?? "none") as "none" | "digital" | "real",
        score: c.score,
      })),
      // スコア0でも候補リストに出せるよう全メンバーも別途返す
      allMembers: members.map((m) => ({
        id: m.id,
        name: m.name,
        furigana: m.furigana,
        emoji: m.emoji,
        bgColor: m.bgColor,
        category: m.category,
        connectionStatus: (connMap.get(m.id) ?? "none") as "none" | "digital" | "real",
      })),
    },
  });
});

// ---- POST /api/members/:id/import-card ----
// システム外でもらったカード画像をもとに1to1記録を登録する
// connection.status = "digital"、+1pt付与（重複不可）
memberRoutes.post("/:id/import-card", async (c) => {
  const db = createDb(c.env.DB);
  const myId = c.get("userId");
  const userType = c.get("userType");
  const targetId = c.req.param("id");

  if (userType !== "member") {
    return c.json({ error: { code: "forbidden", message: "メンバーのみ利用可能です" } }, 403);
  }
  if (myId === targetId) {
    return c.json({ error: { code: "self_request", message: "自分自身のカードは登録できません" } }, 400);
  }

  // 相手が存在するか確認
  const target = await db
    .select({ id: schema.members.id, name: schema.members.name })
    .from(schema.members)
    .where(and(eq(schema.members.id, targetId), eq(schema.members.status, "active")))
    .get();

  if (!target) {
    return c.json({ error: { code: "not_found", message: "メンバーが見つかりません" } }, 404);
  }

  const now = Math.floor(Date.now() / 1000);

  // Connection 取得（なければ作成）
  let conn = await db
    .select()
    .from(schema.connections)
    .where(and(eq(schema.connections.fromMemberId, myId), eq(schema.connections.toMemberId, targetId)))
    .get();

  if (!conn) {
    await db.insert(schema.connections).values({
      id: newId(),
      fromMemberId: myId,
      toMemberId: targetId,
      status: "none",
    });
    conn = await db
      .select()
      .from(schema.connections)
      .where(and(eq(schema.connections.fromMemberId, myId), eq(schema.connections.toMemberId, targetId)))
      .get();
  }

  // すでにリアルカード登録済みの場合は重複登録しない
  if (conn?.status === "real") {
    return c.json({
      data: {
        alreadyRecorded: true,
        message: `${target.name}さんとはすでにリアルカード登録済みです`,
      },
    });
  }

  const isAlreadyDigital = conn?.status === "digital";

  const seasonPtsImport = await getActiveSeasonPoints(db);

  // Connection をリアルカード取得済みに更新（1to1完了 + リアルカード取得を同時に記録）
  await db
    .update(schema.connections)
    .set({
      status: "real",
      oneOnOneCompletedAt: isAlreadyDigital ? (conn!.oneOnOneCompletedAt ?? now) : now,
      realCardReceivedAt: now,
    })
    .where(and(eq(schema.connections.fromMemberId, myId), eq(schema.connections.toMemberId, targetId)));

  let totalDelta = seasonPtsImport.realCard;

  if (!isAlreadyDigital) {
    // 1to1ポイントをまだ付与していない場合のみ付与
    await db.insert(schema.pointTransactions).values({
      id: newId(),
      memberId: myId,
      delta: seasonPtsImport.oneOnOne,
      reason: "one_on_one_completed",
      relatedId: targetId,
      createdAt: now,
    });
    totalDelta += seasonPtsImport.oneOnOne;
  }

  // リアルカード取得ポイント付与
  await db.insert(schema.pointTransactions).values({
    id: newId(),
    memberId: myId,
    delta: seasonPtsImport.realCard,
    reason: "real_card_exchanged",
    relatedId: targetId,
    createdAt: now,
  });

  await checkAndAwardBadges(db, myId, schema);

  console.log(`[IMPORT CARD] ${myId} registered real card + 1to1 with ${targetId} via card image`);
  return c.json({
    data: {
      alreadyRecorded: false,
      message: isAlreadyDigital
        ? `${target.name}さんのリアルカードを受け取りました！ +${seasonPtsImport.realCard}pt`
        : `${target.name}さんとの1to1完了 + リアルカード受け取りを記録しました！ +${totalDelta}pt`,
    },
  });
});

// ---- GET /api/members/:id/history ----
// 公開活動履歴（ポイント合計 + 最近の活動）
memberRoutes.get("/:id/history", async (c) => {
  const db = createDb(c.env.DB);
  const { sum, desc } = await import("drizzle-orm");
  const targetId = c.req.param("id");
  // 管理画面の「特定の履歴を削除」UIなど、20件超の全件が必要な場面向けに limit を指定可能にする
  const limit = Math.min(Math.max(Number(c.req.query("limit")) || 20, 1), 1000);

  const [totalRow, txs] = await Promise.all([
    db.select({ total: sum(schema.pointTransactions.delta) })
      .from(schema.pointTransactions)
      .where(eq(schema.pointTransactions.memberId, targetId))
      .get() as Promise<{ total: number | null } | undefined>,
    db.select({
      id: schema.pointTransactions.id,
      delta: schema.pointTransactions.delta,
      reason: schema.pointTransactions.reason,
      relatedId: schema.pointTransactions.relatedId,
      createdAt: schema.pointTransactions.createdAt,
    })
      .from(schema.pointTransactions)
      .where(eq(schema.pointTransactions.memberId, targetId))
      .orderBy(desc(schema.pointTransactions.createdAt))
      .limit(limit)
      .all(),
  ]);

  const REASON_LABEL: Record<string, string> = {
    one_on_one_completed:    "🤝 1to1完了",
    visitor_one_on_one_completed: "🤝 ビジターとの1to1",
    one_on_one_team_bonus:   "🤝 1to1チームボーナス",
    real_card_exchanged:     "🃏 リアルカード受け取り",
    quest_normal_solved:     "⚔️ お題クリア",
    quest_hard_solved:       "🔥 難題クリア",
    welcome_quest_bonus:     "🎉 歓迎クエストボーナス",
    visitor_invite_resolved: "🙌 ゲスト招待達成",
    event_participation:     "🎯 イベント参加",
    meeting_attendance:      "📅 ミーティング出席",
    admin_reset:             "🔄 ポイントリセット",
    admin_adjust:            "✏️ 管理者調整",
  };

  // クエスト名を解決
  const questIds = txs
    .filter((t) => t.reason === "quest_normal_solved" || t.reason === "quest_hard_solved")
    .map((t) => t.relatedId).filter((id): id is string => !!id);
  const quests = questIds.length > 0
    ? await db.select({ id: schema.quests.id, title: schema.quests.title, emoji: schema.quests.emoji })
        .from(schema.quests).all()
    : [];
  const questMap = new Map(quests.map((q) => [q.id, q]));

  // 1on1 パートナーを解決
  const sessionIds = txs
    .filter((t) => t.reason === "one_on_one_completed")
    .map((t) => t.relatedId).filter((id): id is string => !!id);
  const sessions = sessionIds.length > 0
    ? await db.select({ id: schema.oneOnOneSessions.id, requesterId: schema.oneOnOneSessions.requesterId, responderId: schema.oneOnOneSessions.responderId })
        .from(schema.oneOnOneSessions).all()
    : [];
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));

  // リアルカード相手を解決
  const realCardMemberIds = txs
    .filter((t) => t.reason === "real_card_exchanged")
    .map((t) => t.relatedId).filter((id): id is string => !!id);

  // イベントキャンペーン名を解決
  const eventCampaignIds = txs
    .filter((t) => t.reason === "event_participation")
    .map((t) => t.relatedId).filter((id): id is string => !!id);
  const eventCampaigns = eventCampaignIds.length > 0
    ? await db.select({ id: schema.eventCampaigns.id, title: schema.eventCampaigns.title })
        .from(schema.eventCampaigns).all()
    : [];
  const eventCampaignMap = new Map(eventCampaigns.map((e) => [e.id, e]));

  // ミーティング名を解決
  const meetingIds = txs
    .filter((t) => t.reason === "meeting_attendance")
    .map((t) => t.relatedId).filter((id): id is string => !!id);
  const attendedMeetings = meetingIds.length > 0
    ? await db.select({ id: schema.meetings.id, title: schema.meetings.title })
        .from(schema.meetings).all()
    : [];
  const meetingMap = new Map(attendedMeetings.map((m) => [m.id, m]));

  // 関連メンバー名を解決（1on1 パートナー + リアルカード相手）
  const partnerMemberIds = new Set<string>();
  for (const tx of txs) {
    if (tx.reason === "one_on_one_completed" && tx.relatedId) {
      const s = sessionMap.get(tx.relatedId);
      if (s) partnerMemberIds.add(s.requesterId === targetId ? s.responderId : s.requesterId);
    }
  }
  for (const id of realCardMemberIds) partnerMemberIds.add(id);

  const relatedMembers = partnerMemberIds.size > 0
    ? await db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji })
        .from(schema.members).all()
    : [];
  const memberMap = new Map(relatedMembers.map((m) => [m.id, m]));

  const sessionToMember = new Map<string, typeof relatedMembers[number]>();
  for (const tx of txs) {
    if (tx.reason === "one_on_one_completed" && tx.relatedId) {
      const s = sessionMap.get(tx.relatedId);
      if (s) {
        const partnerId = s.requesterId === targetId ? s.responderId : s.requesterId;
        const m = memberMap.get(partnerId);
        if (m) sessionToMember.set(tx.relatedId, m);
      }
    }
  }

  // 表示の主役は「現在のシーズンポイント」。累計ポイント（totalPoints）は、指定されたときに見られるよう併せて返す
  const season = await getMemberSeasonPoints(db, targetId);

  return c.json({
    data: {
      totalPoints: Number(totalRow?.total ?? 0),
      seasonPoints: season.points,
      seasonName: season.seasonName,
      history: txs.map((t) => {
        const label = REASON_LABEL[t.reason] ?? t.reason;
        const quest = questMap.get(t.relatedId ?? "");
        const member = t.reason === "one_on_one_completed"
          ? sessionToMember.get(t.relatedId ?? "")
          : memberMap.get(t.relatedId ?? "");
        const eventCampaign = eventCampaignMap.get(t.relatedId ?? "");
        const attendedMeeting = meetingMap.get(t.relatedId ?? "");
        const detail = quest
          ? `${quest.emoji} ${quest.title}`
          : member
          ? `${member.emoji} ${member.name}`
          : eventCampaign
          ? eventCampaign.title
          : attendedMeeting
          ? attendedMeeting.title
          : t.reason === "admin_adjust" && t.relatedId
          ? t.relatedId // 管理者調整のメモ（自由記述）をそのまま表示する
          : undefined;
        return { id: t.id, delta: t.delta, label, detail, createdAt: t.createdAt };
      }),
    },
  });
});

// ---- ユーティリティ ----
function parseJson<T>(str: string | null | undefined, fallback: T): T {
  if (!str) return fallback;
  try {
    return JSON.parse(str) as T;
  } catch {
    return fallback;
  }
}
