// =============================================================
// 1to1の予定カードで使う型と判定
// =============================================================

export type ExternalBooking = {
  id: string;
  guestName: string;
  guestCompany: string | null;
  startAtUtc: string;
  endAtUtc: string;
  status: string;
  conferenceUrl: string | null;
  guestMemberId: string | null;
  oneOnOneSessionId: string | null;
  isExternalGuest: boolean;
  externalContactId: string | null;
  guestFollowupDismissedAt: string | null;
  guestFollowupOutcome: "not_held" | "no_add" | null;
  createdAt: string;
  /** その方との関係性 */
  relationships?: string[];
  /** 結びつく外部人脈。contactVia が chosen のものは、本人が結びつけた（外せる） */
  contactId?: string | null;
  contactVia?: "registered" | "chosen" | "email" | null;
  /** 結びついている外部人脈に登録してある関係性 */
  contactRelationships?: string[];
};

/** まだ決着していない（完了・実施せず・キャンセルのいずれでもない）外部ゲストとの1to1 */
export function isOpenExternalBooking(b: ExternalBooking): boolean {
  return b.status === "confirmed" && !b.externalContactId && !b.guestFollowupDismissedAt;
}

/** ホームの「もうすぐの予定」で出すときの見出し（×で確認済みにする） */
export type CardNotice = { title: string; onRead: () => void };
