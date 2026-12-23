// =============================================================
// 1to1の日時が「二人の空き時間から決まった」「再調整に戻った」ときの処理
// 日時の確定（会議URLの発行・予約の作成）と、相手へのお知らせ（メール・プッシュ通知）。
// =============================================================
import { and, eq, isNull } from "drizzle-orm";
import { schema } from "../db/index.ts";
import type { Db } from "../db/index.ts";
import type { Env } from "../types.ts";
import { MailService } from "./mailer.ts";
import { getFrontendUrl } from "./frontendUrl.ts";
import { createConferenceForOneOnOneSession } from "./oneOnOneConference.ts";
import { oneOnOneTitle } from "./oneOnOneTitle.ts";

type SessionRow = typeof schema.oneOnOneSessions.$inferSelect;

export type FixScheduleResult =
  | { ok: true; conferenceUrl: string | null }
  | { ok: false; status: 400 | 404 | 409; code: string; message: string };

function dateLabel(iso: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso));
}

/** 日時がまだ決まっていない1to1に、日時を入れて確定する。会議は申込者の連携アカウントで作る */
export async function fixOneOnOneSchedule(
  db: Db,
  env: Env,
  session: SessionRow,
  opts: { startAtUtc: string; endAtUtc: string; conferenceType: "zoom" | "google_meet" | "manual"; conferenceUrl?: string | null }
): Promise<FixScheduleResult> {
  const members = await Promise.all(
    [session.requesterId, session.responderId].map((id) =>
      db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members).where(eq(schema.members.id, id)).get())
  );
  const [requester, responder] = members;
  if (!requester || !responder) return { ok: false, status: 404, code: "not_found", message: "メンバー情報が見つかりません" };

  const now = Math.floor(Date.now() / 1000);
  // 二人が同時に決めても予約が2件できないよう、先に「日時が未定のときだけ」日時を書き込む
  const claimed = await db.update(schema.oneOnOneSessions)
    .set({
      scheduledFor: Math.floor(new Date(opts.startAtUtc).getTime() / 1000),
      arrangementMethod: "common_slots",
      selectedCandidateSlotId: null,
      selectedComment: null,
      manualConferenceUrl: null,
      status: "accepted",
      respondedAt: session.respondedAt ?? now,
    })
    .where(and(eq(schema.oneOnOneSessions.id, session.id), isNull(schema.oneOnOneSessions.scheduledFor)))
    .returning({ id: schema.oneOnOneSessions.id });
  if (claimed.length === 0) {
    return { ok: false, status: 409, code: "already_scheduled", message: "すでに日時が決まっています。画面を開き直して、ご確認ください。" };
  }

  let conferenceUrl: string | null = null;
  let conferenceUrlStatus: "unresolved" | "none" | null;
  try {
    const result = await createConferenceForOneOnOneSession({
      db, env, sessionId: session.id,
      requesterId: session.requesterId, requesterName: requester.name, requesterEmail: requester.email,
      responderId: session.responderId, responderName: responder.name, responderEmail: responder.email,
      conferenceType: opts.conferenceType,
      conferenceUrl: opts.conferenceUrl,
      title: oneOnOneTitle(session.customTitle, requester.name, responder.name),
      description: session.customNote ?? "",
      startAtUtc: opts.startAtUtc,
      endAtUtc: opts.endAtUtc,
    });
    conferenceUrl = result.conferenceUrl;
    conferenceUrlStatus = result.conferenceUrlStatus;
  } catch (err) {
    // 会議URLの発行に失敗しても、日時の確定は成立させる（あとから手入力できる）
    console.error("[oneonone] 会議URL発行失敗", err);
    conferenceUrlStatus = "unresolved";
  }
  await db.update(schema.oneOnOneSessions).set({ conferenceUrlStatus }).where(eq(schema.oneOnOneSessions.id, session.id));
  await db.update(schema.connections)
    .set({ oneOnOneAcceptedAt: now })
    .where(and(eq(schema.connections.fromMemberId, session.requesterId), eq(schema.connections.toMemberId, session.responderId)));

  return { ok: true, conferenceUrl };
}

/** お知らせの送り先・差出人・共通の差し込み値をそろえて送る。送れなくても、元の操作は成功させる */
async function notify(
  db: Db,
  env: Env,
  emailKey: "oneonone_schedule_fixed" | "oneonone_schedule_reopened",
  args: { sessionId: string; actorId: string; recipientId: string; vars: Record<string, string>; pushBody: (actorName: string) => string; skipEmail?: boolean }
): Promise<void> {
  try {
    const [actor, recipient] = await Promise.all(
      [args.actorId, args.recipientId].map((id) =>
        db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members).where(eq(schema.members.id, id)).get())
    );
    if (!actor || !recipient?.email) return;
    const design = await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get();
    const path = `/oneonone/${args.sessionId}`;
    await new MailService(db, env).send(emailKey, recipient.email, {
      appTitle: design?.appTitle ?? "白樺クエスト",
      recipientName: recipient.name,
      actorName: actor.name,
      detailUrl: `${getFrontendUrl(env)}${path}`,
      ...args.vars,
    }, { skipEmailSend: args.skipEmail, push: { body: args.pushBody(actor.name), url: path } });
  } catch (err) {
    console.error(`[oneonone] ${emailKey} の送信に失敗`, err);
  }
}

export async function notifyScheduleFixed(db: Db, env: Env, args: {
  sessionId: string; actorId: string; recipientId: string;
  startAtUtc: string; conferenceUrl: string | null; note?: string | null; skipEmail?: boolean;
}): Promise<void> {
  const label = dateLabel(args.startAtUtc);
  await notify(db, env, "oneonone_schedule_fixed", {
    ...args,
    vars: {
      dateLabel: label,
      conferenceBlock: args.conferenceUrl ? `🔗 会議URL: ${args.conferenceUrl}\n\n` : "",
      noteBlock: args.note ? `💬 メッセージ：${args.note}\n\n` : "",
    },
    pushBody: (actorName) => `${actorName}さんとの1to1：${label}`,
  });
}

export async function notifyScheduleReopened(db: Db, env: Env, args: {
  sessionId: string; actorId: string; recipientId: string; previousStartAtUtc: string;
}): Promise<void> {
  const label = dateLabel(args.previousStartAtUtc);
  await notify(db, env, "oneonone_schedule_reopened", {
    ...args,
    vars: { previousDateLabel: label },
    pushBody: (actorName) => `${actorName}さんが日程を再調整しています（${label}は取り消し）`,
  });
}
