// 「私の羅針盤」の画面で共通に使う型・関数・ボタンの見た目
import type { CompassPersonRef } from "@shared/compass";

export type CompassTab = "summary" | "network" | "business" | "team" | "growth";

/** 地図や図の丸の中に入れる短い名前（姓） */
export const shortName = (name: string): string => (name.trim().split(/[\s\u3000]+/)[0] ?? "").slice(0, 4);

/** その人のページへのリンク。行き先の「戻る」で、この画面に戻れるようにする */
export function personLink(ref: CompassPersonRef, tab: CompassTab): { to: string; state: unknown } {
  const path = `/compass?tab=${tab}`;
  return ref.kind === "member"
    ? { to: `/members/${ref.id}`, state: { from: { path, label: "私の羅針盤に戻る" } } }
    : { to: `/members/contacts/${ref.id}`, state: { from: { path, label: "私の羅針盤" } } };
}

export const smallButton = "inline-block text-xs font-bold rounded-2xl border px-3 py-2 disabled:opacity-50";
export const smallButtonStyle = { borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-800)" } as const;
export const primaryStyle = { borderColor: "var(--color-brand)", background: "var(--color-brand)", color: "white" } as const;
