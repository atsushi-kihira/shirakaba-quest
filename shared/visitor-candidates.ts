// =============================================================
// 「ビジター招待候補」（外部人脈のうち、定例会にビジターとして招待したい人）の共通定義
//   ステータスの種類・表示名・「終了」かどうかの判定を、フロントとバックで共有する。
// =============================================================

/** 未着手 / 打診中 / 登録案内 / 登録済 / 参加 / 保留 / 取りやめ */
export type VisitorCandidateStatus = "not_started" | "approached" | "guided" | "registered" | "attended" | "on_hold" | "cancelled";

/** 画面に並べる順（進みぐあいの順 → 終了したもの） */
export const VISITOR_STATUSES: VisitorCandidateStatus[] = ["not_started", "approached", "guided", "registered", "attended", "on_hold", "cancelled"];

export const VISITOR_STATUS_LABEL: Record<VisitorCandidateStatus, string> = {
  not_started: "未着手",
  approached: "打診中",
  guided: "登録案内",
  registered: "登録済",
  attended: "参加",
  on_hold: "保留",
  cancelled: "取りやめ",
};

/** 参加・保留・取りやめになったら、いったん追いかけなくてよい（「終了」として、ふだんの一覧から外す） */
export function isVisitorStatusEnded(status: VisitorCandidateStatus): boolean {
  return status === "attended" || status === "on_hold" || status === "cancelled";
}

export function isVisitorStatus(v: unknown): v is VisitorCandidateStatus {
  return typeof v === "string" && (VISITOR_STATUSES as string[]).includes(v);
}

/** ビジター招待候補（登録した本人だけが見られる） */
export type VisitorCandidate = {
  id: string;
  contactId: string;
  contactName: string;
  contactCompany: string;
  contactSpecialty: string;
  /** 招待予定の定例会の日（"YYYY-MM-DD"）。まだ決まっていなければ null */
  inviteDate: string | null;
  /** ビジター登録予定日（"YYYY-MM-DD"）。まだ決まっていなければ null */
  registerDate: string | null;
  status: VisitorCandidateStatus;
  note: string;
  /** 参加・保留・取りやめのどれか */
  ended: boolean;
  updatedAt: number;
};
