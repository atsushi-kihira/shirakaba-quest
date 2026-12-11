// =============================================================
// 「ビジター招待候補」のステータスの色分け（色の決め方）
//   未着手=グレー / 打診中=青 / 登録案内=黄 / 登録済=緑 / 参加=ローズ / 保留=紫 / 取りやめ=濃いグレー
//   色はテーマの色（--color-*）から作るので、テーマを変えても自然になじむ。
// =============================================================
import type { CSSProperties } from "react";
import type { VisitorCandidateStatus } from "@shared/visitor-candidates";

const BASE_COLOR: Record<VisitorCandidateStatus, string> = {
  not_started: "var(--color-ink-500)",
  approached: "var(--color-saturday)",
  guided: "var(--color-accent)",
  registered: "var(--color-success)",
  attended: "var(--color-brand)",
  on_hold: "color-mix(in srgb, var(--color-saturday) 50%, var(--color-brand) 50%)",
  cancelled: "var(--color-ink-700)",
};

/** 色つきの小さな札（淡い背景＋濃い文字＋ふち）の見た目。色は CSS の色（var(--color-...) など） */
export function colorTint(c: string): CSSProperties {
  return {
    background: `color-mix(in srgb, ${c} 16%, transparent)`,
    color: `color-mix(in srgb, ${c} 75%, black)`,
    border: `1px solid color-mix(in srgb, ${c} 40%, transparent)`,
  };
}

/** 選ばれているときの、べた塗りの見た目 */
export function colorSolid(c: string): CSSProperties {
  return { background: c, color: "white", border: `1px solid ${c}` };
}

export function visitorStatusTint(status: VisitorCandidateStatus): CSSProperties {
  return colorTint(BASE_COLOR[status]);
}

export function visitorStatusSolid(status: VisitorCandidateStatus): CSSProperties {
  return colorSolid(BASE_COLOR[status]);
}
