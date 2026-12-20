// =============================================================
// ホームのカレンダー：週表示（時間軸つき）
//   ミーティング日程調整のときの「自分のカレンダー」と同じように、縦が時間、横が曜日の表で表示する。
//   ・アプリの予定（1to1・ミーティング・定例会）は、種類ごとの色の枠（タップで詳細へ）
//   ・重ねたGoogleカレンダーの予定は、斜線の枠（終日の予定は、表の上に並べる）
//   ・同じ時間に重なる予定は、横に並べて表示する
// =============================================================
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { fmtTime } from "@/lib/date";
import { useDefaultMeetingDuration } from "@/hooks/use-default-meeting-duration";
import { addDays, dayStartSec, parseKey, weekdayOf, type DayKey } from "@/lib/calendar-grid";
import { layoutLanes, segmentInDay } from "@/lib/calendar-layout";
import type { CalendarEvent } from "@shared/types";
import type { CalendarDesign } from "@shared/calendar-design";
import { KIND_INFO, WEEKDAY_LABELS, eventColor, isMaybe, isMuted, isParticipating, isReference, type GoogleEvent } from "./_home-calendar-shared";

const CELL_HEIGHT_PX = 44; // 1時間あたりの高さ
const TIME_COL_PX = 36;
const DEFAULT_FIRST_HOUR = 7;
const DEFAULT_LAST_HOUR = 23; // 23:00まで（表の下端）

type Item =
  | { type: "app"; key: string; startMin: number; endMin: number; ev: CalendarEvent }
  | { type: "google"; key: string; startMin: number; endMin: number; ev: GoogleEvent };

/** 週表示で選んでいる時間の枠（日付・開始の分（0時から）・長さ（分）） */
export type CalendarSlot = { key: DayKey; min: number; durationMin: number };

type Props = {
  /** カレンダーの見た目（週表示の時間の表は、list 以外の5種類） */
  design: Exclude<CalendarDesign, "list">;
  days: DayKey[];
  tz: string;
  today: DayKey;
  selected: DayKey;
  onPick: (key: DayKey) => void;
  appByDay: Map<DayKey, CalendarEvent[]>;
  /** 重ねるGoogleカレンダーの予定（重ねないときは null） */
  google: GoogleEvent[] | null;
  /** Googleカレンダーの予定をクリックしたとき（詳細を開く） */
  onGoogleClick?: (g: GoogleEvent) => void;
  /** Googleカレンダーの予定をドラッグして離したとき。deltaSec ぶん（秒）、時間を動かす */
  onGoogleMove?: (g: GoogleEvent, deltaSec: number) => void;
  /** Googleカレンダーの予定の下の端をドラッグして、長さを変えたとき。新しい終わりの時刻（UNIX秒） */
  onGoogleResize?: (g: GoogleEvent, newEndSec: number) => void;
  /** 空いている時間の枠を選んで「＋追加」を押したとき（日付と、0時からの分、長さ（分）） */
  onAddAt?: (day: DayKey, minutes: number, durationMin: number) => void;
  /** いま選んでいる時間の枠。画面の上の「予定を追加」ボタンも、この時間を使う */
  slot: CalendarSlot | null;
  onSlotChange: (slot: CalendarSlot | null) => void;
  holidayOf: (key: DayKey) => string | null;
  dayColor: (key: DayKey) => string;
};

/** 見た目ごとの、予定の枠の飾り。色・線・角の丸みだけを変える（位置や大きさ、ドラッグの動きは、どの見た目でも同じ） */
function appBlockStyle(design: Props["design"], ev: CalendarEvent): { style: CSSProperties; light: boolean } {
  const color = eventColor(ev);
  const maybe = isMaybe(ev);
  const reference = isReference(ev);
  const paper = "var(--color-paper-50, white)";
  if (design === "dots") {
    return {
      light: true,
      style: {
        background: maybe ? `color-mix(in srgb, ${color} 16%, ${paper})` : paper,
        color: "var(--color-ink-800)", borderLeft: `4px solid ${color}`, borderRadius: "8px",
        boxShadow: reference ? undefined : "0 1px 3px rgba(58,46,38,0.18)",
        ...(reference ? { outline: "1.5px dashed var(--color-ink-400)", outlineOffset: "-1.5px" } : {}),
      },
    };
  }
  if (design === "notebook") {
    return {
      light: true,
      style: {
        fontFamily: "var(--font-klee)", color: "var(--color-ink-800)",
        background: reference ? "transparent" : `color-mix(in srgb, ${color} 24%, ${paper})`,
        ...(maybe ? { backgroundImage: "repeating-linear-gradient(135deg, rgba(255,255,255,0.6) 0 3px, transparent 3px 6px)" } : {}),
        border: reference ? "1.5px dashed var(--color-ink-400)" : undefined,
        borderLeft: `5px solid ${color}`, borderRadius: "2px 6px 6px 2px",
        boxShadow: reference ? undefined : "1px 2px 3px rgba(58,46,38,0.18)",
      },
    };
  }
  if (design === "sticker") {
    const ring = isParticipating(ev) ? "var(--color-success)" : maybe ? "var(--color-accent)" : "var(--color-ink-400)";
    return {
      light: true,
      style: {
        background: paper, color: "var(--color-ink-800)", borderRadius: "12px",
        border: `2px ${maybe || reference ? "dashed" : "solid"} ${ring}`, boxShadow: "0 1px 3px rgba(58,46,38,0.25)",
      },
    };
  }
  // standard / heat：○は塗りつぶし、△はうすい色＋実線の枠、無回答で日程が確定しているだけの参考の表示は、もっとうすい色＋点線の枠
  return {
    light: reference || maybe,
    style: maybe
      ? { background: `color-mix(in srgb, ${color} 32%, ${paper})`, border: `1.5px solid ${color}`, color: "var(--color-ink-800)" }
      : reference
      ? { background: `color-mix(in srgb, ${color} 12%, ${paper})`, border: `1.5px dashed ${color}`, color: "var(--color-ink-800)" }
      : { background: color },
  };
}

/** Googleカレンダーの予定の枠の見た目（斜線の枠が基本） */
function googleBlockStyle(design: Props["design"]): CSSProperties {
  const paper = "var(--color-paper-50, white)";
  if (design === "dots") return { background: paper, border: "none", borderLeft: "4px solid var(--color-saturday)", borderRadius: "8px", boxShadow: "0 1px 3px rgba(58,46,38,0.18)" };
  if (design === "notebook") return { background: googleTint(0.14), border: "none", borderLeft: "5px solid var(--color-saturday)", borderRadius: "2px 6px 6px 2px", fontFamily: "var(--font-klee)" };
  if (design === "sticker") return { background: paper, border: "2px solid var(--color-saturday)", borderRadius: "12px" };
  return {
    background: `repeating-linear-gradient(45deg, ${googleTint(0.10)}, ${googleTint(0.10)} 4px, ${googleTint(0.18)} 4px, ${googleTint(0.18)} 8px)`,
    border: `1px solid ${googleTint(0.4)}`,
  };
}

/** その日の予定の数に応じた、ヒートマップの色（0〜3件以上） */
const HEAT_BG = [
  "var(--color-paper-50)",
  "color-mix(in srgb, var(--color-brand) 14%, var(--color-paper-50))",
  "color-mix(in srgb, var(--color-brand) 40%, var(--color-paper-50))",
  "var(--color-brand)",
];

/** ヒートマップ：平日の9〜18時で、予定のない1時間以上の時間（空き時間） */
function freeBands(items: { startMin: number; endMin: number }[]): [number, number][] {
  const busy = items.map((i) => [i.startMin, i.endMin] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let cur = 9 * 60;
  for (const [s, e] of busy) {
    if (s > cur) out.push([cur, Math.min(s, 18 * 60)]);
    cur = Math.max(cur, e);
    if (cur >= 18 * 60) break;
  }
  if (cur < 18 * 60) out.push([cur, 18 * 60]);
  return out.filter(([a, b]) => b - a >= 60);
}

/** ドラッグで動かせる時間の単位（分） */
const SNAP_MIN = 15;

/** 枠の長さを変える・新しく作るドラッグの最中の、仮の範囲（分）。離したときに確定する */
type LiveRange =
  | { kind: "create"; key: DayKey; start: number; end: number; anchor: number; startY: number; moved: boolean }
  | { kind: "slot-top" | "slot-bottom"; key: DayKey; start: number; end: number }
  | { kind: "google-bottom"; key: DayKey; itemKey: string; g: GoogleEvent; start: number; end: number };

/** いまドラッグしている予定の状態 */
type DragState = { key: string; g: GoogleEvent; startX: number; startY: number; dx: number; dy: number; moved: boolean; colW: number };

export function WeekTimeGrid({ design, days, tz, today, selected, onPick, appByDay, google, onGoogleClick, onGoogleMove, onGoogleResize, onAddAt, slot, onSlotChange: setSlot, holidayOf, dayColor }: Props) {
  const colsRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [live, setLive] = useState<LiveRange | null>(null);
  // 空きの枠をドラッグして作ったあとに続けて起きる「クリック」で、別の枠を作り直さないための目印
  const suppressClick = useRef(false);
  // 枠の長さは、マイページのカレンダー/会議ツール設定の「所要時間」（デフォルトの会議時間）
  const { duration: slotDuration } = useDefaultMeetingDuration();
  const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

  /** ドラッグの移動量を、「何日・何分」動かすかに直す（15分きざみ。日の幅に合わせて、日をまたげる） */
  function snapOf(d: DragState): { dayDelta: number; minDelta: number } {
    const dayDelta = d.colW > 0 ? Math.round(d.dx / d.colW) : 0;
    const minDelta = Math.round(((d.dy / CELL_HEIGHT_PX) * 60) / SNAP_MIN) * SNAP_MIN;
    return { dayDelta, minDelta };
  }

  function endDrag(commit: boolean) {
    const d = drag;
    setDrag(null);
    if (!d || !commit) return;
    if (!d.moved) { onGoogleClick?.(d.g); return; }
    const { dayDelta, minDelta } = snapOf(d);
    onGoogleMove?.(d.g, dayDelta * 86400 + minDelta * 60);
  }

  // 枠が出ているときは、Escキーでも消せる
  useEffect(() => {
    if (!slot) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSlot(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [slot, setSlot]);

  // 日ごとに、時間のある予定を「その日の分（0〜1440）」にして並べる
  const perDay = useMemo(() => {
    return days.map((key) => {
      const dayStart = dayStartSec(key, tz);
      const dayEnd = dayStartSec(addDays(key, 1), tz);
      const items: Item[] = [];
      for (const ev of appByDay.get(key) ?? []) {
        const seg = segmentInDay(ev.startsAt, ev.endsAt, dayStart, dayEnd);
        if (seg) items.push({ type: "app", key: ev.key, ...seg, ev });
      }
      const allDay: GoogleEvent[] = [];
      for (const g of google ?? []) {
        if (g.allDay) {
          if (g.startDate && g.endDate && g.startDate <= key && key < g.endDate) allDay.push(g);
          continue;
        }
        const seg = segmentInDay(g.startsAt, g.endsAt, dayStart, dayEnd);
        if (seg) items.push({ type: "google", key: `g-${g.id}-${key}`, ...seg, ev: g });
      }
      return { key, items: layoutLanes(items), allDay };
    });
  }, [days, tz, appByDay, google]);

  // 表の上端・下端の時刻：ふだんは 7:00〜23:00。その外にも予定があるときは、広げて全部見えるようにする
  const { firstHour, lastHour } = useMemo(() => {
    let first = DEFAULT_FIRST_HOUR;
    let last = DEFAULT_LAST_HOUR;
    for (const d of perDay) {
      for (const it of d.items) {
        first = Math.min(first, Math.floor(it.startMin / 60));
        last = Math.max(last, Math.ceil(it.endMin / 60));
      }
    }
    return { firstHour: Math.max(0, first), lastHour: Math.min(24, last) };
  }, [perDay]);

  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const gridHeight = hours.length * CELL_HEIGHT_PX;
  const minToPx = (min: number) => ((min - firstHour * 60) / 60) * CELL_HEIGHT_PX;
  /** マウスの縦の位置を、その日の分（15分きざみ。0〜1440）にする */
  const minAt = (col: Element, clientY: number, mode: "floor" | "round" = "round"): number => {
    const y = clientY - col.getBoundingClientRect().top;
    const raw = ((y / CELL_HEIGHT_PX) * 60 + firstHour * 60) / SNAP_MIN;
    return Math.min(24 * 60, Math.max(0, (mode === "floor" ? Math.floor(raw) : Math.round(raw)) * SNAP_MIN));
  };
  /** 枠の上下の端のドラッグを始める・続ける・終える（枠・Googleの予定で共通） */
  const colOf = (el: Element) => el.closest("[data-daycol]") as HTMLElement;

  const hasAllDay = perDay.some((d) => d.allDay.length > 0);

  // いまの時刻（その人のタイムゾーンで、今日の0時からの分）
  const nowMin = Math.round((Math.floor(Date.now() / 1000) - dayStartSec(today, tz)) / 60);

  // 開いたとき・週を変えたときに、予定の始まる時刻（今週に今日があれば、いまの時刻）のあたりが見えるようにスクロールする
  const scrollRef = useRef<HTMLDivElement>(null);
  const weekKey = days[0];
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let targetMin = 8 * 60;
    const starts = perDay.flatMap((d) => d.items.map((it) => it.startMin));
    if (days.includes(today)) {
      targetMin = Math.max(firstHour * 60, nowMin - 60);
    } else if (starts.length > 0) {
      targetMin = Math.min(...starts) - 30;
    }
    el.scrollTop = Math.max(0, minToPx(targetMin));
    // 週を変えたときだけ動かす（予定の読み込みで、見ている位置が動かないように）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekKey]);

  const tiled = design === "heat" || design === "sticker";
  const hourLine = design === "notebook" ? "var(--color-paper-300)" : design === "dots" ? "color-mix(in srgb, var(--color-paper-300) 45%, transparent)" : "var(--color-paper-200)";

  return (
    <div className="overflow-x-auto select-none" style={design === "notebook" ? { fontFamily: "var(--font-klee)" } : undefined}>
      <div className="min-w-[480px]">
        {/* ヘッダー行（曜日・日付・祝日名）。ヒートマップ・シール帳は、日ごとの小さな札にする */}
        <div className="flex" style={{ marginLeft: `${TIME_COL_PX}px`, gap: tiled ? "3px" : 0, marginBottom: tiled ? "4px" : 0 }}>
          {days.map((key, i) => {
            const { d } = parseKey(key);
            const holiday = holidayOf(key);
            const isToday = key === today;
            const isSel = key === selected;
            const count = perDay[i].items.length + perDay[i].allDay.length;
            const level = Math.min(3, count);
            const strong = design === "heat" && level === 3;
            const dc = strong ? "white" : dayColor(key);
            const btnStyle: CSSProperties = design === "heat"
              ? { background: HEAT_BG[level], boxShadow: level === 0 ? "inset 0 0 0 1px var(--color-paper-300)" : undefined, outline: isSel ? "3px solid var(--color-ink-900)" : isToday ? "3px solid var(--color-accent)" : "none", outlineOffset: "1px" }
              : design === "sticker"
              ? {
                  background: isToday ? "color-mix(in srgb, var(--color-accent) 18%, var(--color-paper-50))" : isSel ? "var(--color-paper-50)" : "color-mix(in srgb, var(--color-paper-50) 85%, transparent)",
                  border: isSel ? "2px solid var(--color-brand)" : isToday ? "2px solid var(--color-accent)" : "1.5px dashed var(--color-paper-300)",
                }
              : { borderLeft: "1px solid var(--color-paper-300)", background: isSel ? (design === "notebook" ? "color-mix(in srgb, var(--color-accent) 18%, transparent)" : "rgba(181,56,75,0.10)") : "transparent" };
            const numStyle: CSSProperties = design === "dots"
              ? (isSel ? { background: "var(--color-brand)", color: "white", fontWeight: 700 } : isToday ? { boxShadow: "inset 0 0 0 2px var(--color-accent)", color: dc, fontWeight: 700 } : { color: dc, fontWeight: 500 })
              : design === "notebook"
              ? (isToday ? { color: "var(--color-brand)", border: "2px solid var(--color-brand)", borderRadius: "55% 45% 50% 50% / 50% 55% 45% 50%", transform: "rotate(-4deg)" } : { color: dc })
              : design === "heat" || design === "sticker"
              ? { color: dc }
              : (isToday ? { background: "var(--color-accent)", color: "white" } : { color: dc });
            const circle = design === "heat" || design === "sticker" ? "" : design === "dots" ? "w-8 h-8 rounded-full" : "w-7 h-7 rounded-full";
            return (
              <button
                key={key}
                type="button"
                onClick={() => onPick(key)}
                aria-pressed={isSel}
                aria-label={`${parseKey(key).m}月${d}日${holiday ? `（${holiday}）` : ""}を選ぶ`}
                className={`flex-1 min-w-0 text-center py-1 ${design === "heat" ? "rounded-xl" : design === "sticker" ? "rounded-2xl" : "rounded-t-xl"}`}
                style={btnStyle}
              >
                <div className="text-[11px]" style={{ color: dc }}>{WEEKDAY_LABELS[weekdayOf(key)]}</div>
                <div
                  className={`text-sm font-semibold mt-0.5 flex items-center justify-center mx-auto ${circle}`}
                  style={numStyle}
                >
                  {d}{design === "sticker" && isToday && <span className="text-[10px]" style={{ color: "var(--color-accent)" }}>★</span>}
                </div>
                {design === "heat" ? (
                  <div className="text-[10px] leading-tight h-3" style={{ color: strong ? "white" : "var(--color-ink-600)" }}>{count > 0 ? `${count}件` : ""}</div>
                ) : (
                  <div className="text-[9px] leading-tight truncate px-0.5 h-3" style={{ color: "var(--color-brand)" }} title={holiday ?? undefined}>
                    {holiday ?? ""}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* 終日の予定（Googleカレンダー） */}
        {hasAllDay && (
          <div className="flex mb-1" style={{ marginLeft: `${TIME_COL_PX}px` }}>
            {perDay.map((d) => (
              <div key={d.key} className="flex-1 min-w-0 px-0.5 space-y-px" style={{ borderLeft: "1px solid var(--color-paper-300)" }}>
                {d.allDay.slice(0, 2).map((g) => (
                  <button key={g.id} type="button" title={g.title} onClick={() => onGoogleClick?.(g)}
                    className="block w-full text-left rounded px-1 text-[9px] leading-tight truncate"
                    style={{ background: googleTint(0.16), border: `1px solid ${googleTint(0.4)}`, color: "var(--color-ink-600)", cursor: onGoogleClick ? "pointer" : "default" }}>
                    {g.title}
                  </button>
                ))}
                {d.allDay.length > 2 && <div className="text-[9px] px-1" style={{ color: "var(--color-ink-500)" }}>他{d.allDay.length - 2}件</div>}
              </div>
            ))}
          </div>
        )}

        {/* 時間軸＋予定（縦に長いので、枠の中でスクロールする） */}
        <div ref={scrollRef} className="overflow-y-auto rounded-b-xl" style={{ maxHeight: "26rem" }}>
          <div ref={colsRef} className="flex relative" style={{ height: `${gridHeight}px` }}>
            <div className="shrink-0" style={{ width: `${TIME_COL_PX}px` }}>
              {hours.map((h) => (
                <div key={h} className="text-right pr-1 text-[10px] leading-none tabular-nums"
                  style={{ height: `${CELL_HEIGHT_PX}px`, paddingTop: "2px", color: "var(--color-ink-400)" }}>
                  {h}:00
                </div>
              ))}
            </div>

            {perDay.map((d) => {
              const holiday = holidayOf(d.key);
              const dow = weekdayOf(d.key);
              const isSel = d.key === selected;
              return (
                <div
                  key={d.key}
                  data-daycol
                  className="flex-1 min-w-0 relative cursor-pointer"
                  // 空いている時間を、マウスでドラッグして（上下に引っぱって）、好きな長さの枠を作れる
                  onPointerDown={(e) => {
                    if (!onAddAt || e.button !== 0 || e.pointerType !== "mouse") return;
                    if ((e.target as HTMLElement).closest("a,button,[role=button],[data-handle]")) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const a = minAt(e.currentTarget, e.clientY, "floor");
                    setLive({ kind: "create", key: d.key, start: a, end: a + SNAP_MIN, anchor: a, startY: e.clientY, moved: false });
                  }}
                  onPointerMove={(e) => {
                    if (live?.kind !== "create" || live.key !== d.key) return;
                    const cur = minAt(e.currentTarget, e.clientY, "round");
                    let start = cur >= live.anchor ? live.anchor : cur;
                    let end = cur >= live.anchor ? Math.max(live.anchor + SNAP_MIN, cur) : live.anchor + SNAP_MIN;
                    if (end > 24 * 60) { end = 24 * 60; start = Math.min(start, end - SNAP_MIN); }
                    setLive({ ...live, start, end, moved: live.moved || Math.abs(e.clientY - live.startY) > 4 });
                  }}
                  onPointerUp={() => {
                    if (live?.kind !== "create" || live.key !== d.key) return;
                    const done = live;
                    setLive(null);
                    if (!done.moved) return; // ただのクリックは、下の onClick が扱う
                    onPick(d.key);
                    setSlot({ key: d.key, min: done.start, durationMin: done.end - done.start });
                    suppressClick.current = true;
                    setTimeout(() => { suppressClick.current = false; }, 0);
                  }}
                  onPointerCancel={() => setLive(null)}
                  onClick={(e) => {
                    if (suppressClick.current) return;
                    onPick(d.key);
                    if (!onAddAt) return;
                    // 押した位置を、30分きざみの時刻にして、「＋追加」の印を出す（長さは、デフォルトの会議時間）
                    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                    const min = Math.min(24 * 60 - 30, Math.max(0, Math.floor(((y / CELL_HEIGHT_PX) * 60 + firstHour * 60) / 30) * 30));
                    setSlot({ key: d.key, min, durationMin: Math.max(SNAP_MIN, Math.min(slotDuration, 24 * 60 - min)) });
                  }}
                  style={{
                    borderLeft: design === "dots" ? "1px solid color-mix(in srgb, var(--color-paper-300) 45%, transparent)" : "1px solid var(--color-paper-300)",
                    background: isSel ? (design === "notebook" ? "color-mix(in srgb, var(--color-accent) 12%, transparent)" : "rgba(181,56,75,0.07)") : holiday || dow === 0 ? "rgba(181,56,75,0.03)" : dow === 6 ? "rgba(63,111,166,0.03)" : "transparent",
                  }}
                >
                  {hours.map((h) => (
                    <div key={h} className="absolute w-full pointer-events-none"
                      style={{ top: `${(h - firstHour) * CELL_HEIGHT_PX}px`, height: `${CELL_HEIGHT_PX}px`, borderTop: `1px ${design === "sticker" ? "dotted" : "solid"} ${hourLine}` }} />
                  ))}

                  {/* ヒートマップ：平日の9〜18時で、予定のない1時間以上の時間を、うすい緑で「空き」と示す */}
                  {design === "heat" && dow >= 1 && dow <= 5 && !holiday && freeBands(d.items).map(([a, b]) => (
                    <div key={`free-${a}`} className="absolute pointer-events-none rounded-md text-[9px] leading-tight px-1 overflow-hidden"
                      style={{ left: "2px", right: "2px", top: `${minToPx(a) + 1}px`, height: `${minToPx(b) - minToPx(a) - 2}px`, zIndex: 0, background: "color-mix(in srgb, var(--color-success) 11%, transparent)", color: "var(--color-success-dk)" }}>
                      空き
                    </div>
                  ))}

                  {/* 選んだ時間の枠：「＋ 9:30」を押すと、その日時で予定を追加できる。右上の「×」で消す・上下の端をドラッグして長さを変える */}
                  {onAddAt && (() => {
                    const dragging = live && live.key === d.key && (live.kind !== "create" || live.moved) ? live : null;
                    const range = dragging
                      ? { start: dragging.start, end: dragging.end }
                      : slot && slot.key === d.key ? { start: slot.min, end: slot.min + slot.durationMin } : null;
                    if (!range) return null;
                    const preview = dragging?.kind === "create"; // 作っている最中は、押せる部品は出さない
                    const dur = range.end - range.start;
                    const h = Math.max(20, (dur / 60) * CELL_HEIGHT_PX);
                    const handleStyle = (edge: "top" | "bottom"): CSSProperties => ({ position: "absolute", left: 0, right: 0, [edge]: 0, height: "8px", cursor: "ns-resize", touchAction: "none", zIndex: 2 });
                    const grip = (edge: "top" | "bottom"): CSSProperties => ({ position: "absolute", left: "50%", [edge]: "1px", width: "18px", height: "3px", marginLeft: "-9px", borderRadius: "2px", background: "var(--color-brand)", opacity: 0.7 });
                    const startHandle = (kind: "slot-top" | "slot-bottom") => (e: ReactPointerEvent<HTMLDivElement>) => {
                      if (e.button !== 0 || !slot) return;
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setLive({ kind, key: d.key, start: slot.min, end: slot.min + slot.durationMin });
                    };
                    const moveHandle = (e: ReactPointerEvent<HTMLDivElement>) => {
                      if (live?.kind !== "slot-top" && live?.kind !== "slot-bottom") return;
                      const cur = minAt(colOf(e.currentTarget), e.clientY, "round");
                      setLive(live.kind === "slot-bottom" ? { ...live, end: Math.max(live.start + SNAP_MIN, cur) } : { ...live, start: Math.min(live.end - SNAP_MIN, cur) });
                    };
                    const endHandle = (e: ReactPointerEvent<HTMLDivElement>) => {
                      e.stopPropagation();
                      if (live?.kind !== "slot-top" && live?.kind !== "slot-bottom") return;
                      const done = live;
                      setLive(null);
                      setSlot({ key: d.key, min: done.start, durationMin: done.end - done.start });
                    };
                    return (
                      <div
                        data-slot
                        onClick={(e) => e.stopPropagation()}
                        className="absolute left-px right-px rounded text-[10px] font-medium leading-tight tabular-nums text-left"
                        style={{
                          top: `${minToPx(range.start)}px`, height: `${h}px`, zIndex: 7,
                          background: "rgba(181,56,75,0.12)", border: "1.5px dashed var(--color-brand)", color: "var(--color-brand)",
                          boxShadow: dragging ? "0 2px 8px rgba(181,56,75,0.3)" : undefined,
                        }}>
                        <button type="button"
                          disabled={preview}
                          onClick={(e) => { e.stopPropagation(); onAddAt(d.key, range.start, dur); }}
                          aria-label={`${parseKey(d.key).m}月${parseKey(d.key).d}日 ${hm(range.start)}から${hm(range.end)}までの枠に予定を追加`}
                          title="この日時に予定を追加"
                          className="absolute inset-0 px-0.5 pr-5 text-left overflow-hidden rounded"
                          style={{ cursor: preview ? "ns-resize" : "pointer" }}>
                          <span className="block truncate">＋ {hm(range.start)}</span>
                          {h >= 34 && <span className="block truncate font-normal opacity-80">〜{hm(range.end)}</span>}
                        </button>
                        {!preview && (
                          <>
                            <button type="button"
                              data-handle
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => { e.stopPropagation(); setSlot(null); }}
                              aria-label="この時間の枠を消す"
                              title="この枠を消す"
                              className="absolute flex items-center justify-center rounded-full"
                              style={{ top: "1px", right: "1px", width: "18px", height: "18px", zIndex: 3, background: "var(--color-brand)", color: "white" }}>
                              <X size={12} strokeWidth={3} />
                            </button>
                            <div data-handle title="ドラッグして、始まりの時刻を変える" style={handleStyle("top")}
                              onPointerDown={startHandle("slot-top")} onPointerMove={moveHandle} onPointerUp={endHandle} onPointerCancel={() => setLive(null)} onClick={(e) => e.stopPropagation()}>
                              <span style={grip("top")} />
                            </div>
                            <div data-handle title="ドラッグして、終わりの時刻を変える" style={handleStyle("bottom")}
                              onPointerDown={startHandle("slot-bottom")} onPointerMove={moveHandle} onPointerUp={endHandle} onPointerCancel={() => setLive(null)} onClick={(e) => e.stopPropagation()}>
                              <span style={grip("bottom")} />
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* いまの時刻 */}
                  {d.key === today && nowMin >= firstHour * 60 && nowMin <= lastHour * 60 && (
                    <div className="absolute w-full pointer-events-none" style={{ top: `${minToPx(nowMin)}px`, borderTop: "2px solid var(--color-brand)", zIndex: 6 }} />
                  )}

                  {d.items.map((it) => {
                    const top = minToPx(it.startMin);
                    // Googleの予定の下の端をドラッグしている間は、仮の終わりの時刻で表示する
                    const resizing = live?.kind === "google-bottom" && live.itemKey === it.key ? live : null;
                    const shownEnd = resizing ? resizing.end : it.endMin;
                    const height = Math.max(((shownEnd - it.startMin) / 60) * CELL_HEIGHT_PX, 16);
                    const widthPct = 100 / it.lanes;
                    const pos = { top: `${top}px`, height: `${height}px`, left: `calc(${it.lane * widthPct}% + 1px)`, width: `calc(${widthPct}% - 2px)` };
                    if (it.type === "google") {
                      const g = it.ev;
                      const dragging = drag?.key === it.key ? drag : null;
                      const snapped = dragging?.moved ? snapOf(dragging) : null;
                      return (
                        <div key={it.key} role="button" tabIndex={0}
                          title={`${g.title}（Googleカレンダー）${onGoogleMove ? " クリックで詳細・ドラッグで時間を変更" : ""}`}
                          aria-label={`${g.title}の詳細を開く`}
                          className="absolute rounded overflow-hidden"
                          // 予定のドラッグはパソコン（マウス）だけ。スマホのタップは「詳細を開く」
                          onPointerDown={(e) => {
                            if (e.button !== 0 || e.pointerType !== "mouse") return;
                            e.stopPropagation();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            // 1日ぶんの横幅は、ドラッグを始めたときに測っておく
                            const colW = ((colsRef.current?.getBoundingClientRect().width ?? 0) - TIME_COL_PX) / days.length;
                            setDrag({ key: it.key, g, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, moved: false, colW });
                          }}
                          onPointerMove={(e) => {
                            if (!dragging) return;
                            const dx = e.clientX - dragging.startX;
                            const dy = e.clientY - dragging.startY;
                            setDrag({ ...dragging, dx, dy, moved: dragging.moved || Math.abs(dx) > 4 || Math.abs(dy) > 4 });
                          }}
                          onPointerUp={(e) => { e.stopPropagation(); if (dragging) endDrag(true); }}
                          onPointerCancel={() => endDrag(false)}
                          onClick={(e) => {
                            e.stopPropagation();
                            // マウス以外（タップ・キーボード）のクリックは、ここで詳細を開く
                            if (!dragging && (e.nativeEvent as PointerEvent).pointerType !== "mouse") onGoogleClick?.(g);
                          }}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onGoogleClick?.(g); } }}
                          style={{
                            ...pos,
                            ...googleBlockStyle(design),
                            cursor: onGoogleMove ? (dragging?.moved ? "grabbing" : "grab") : "pointer",
                            zIndex: dragging ? 20 : 4,
                            touchAction: "manipulation",
                            ...(snapped ? {
                              transform: `translate(${snapped.dayDelta * (dragging?.colW ?? 0)}px, ${(snapped.minDelta / 60) * CELL_HEIGHT_PX}px)`,
                              opacity: 0.85, boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
                            } : {}),
                          }}>
                          <span className="block px-0.5 text-[9px] leading-tight truncate" style={{ color: "var(--color-ink-700)" }}>{g.title}</span>
                          {resizing && (
                            <span className="block px-0.5 text-[9px] leading-tight tabular-nums" style={{ color: "var(--color-ink-700)" }}>〜{hm(resizing.end)}</span>
                          )}
                          {/* 下の端をドラッグすると、終わりの時刻を変えられる（その日のうちに終わる予定だけ） */}
                          {onGoogleResize && g.endsAt <= dayStartSec(addDays(d.key, 1), tz) && (
                            <div data-handle title="ドラッグして、終わりの時刻を変える"
                              onPointerDown={(e) => {
                                if (e.button !== 0) return;
                                e.stopPropagation();
                                e.currentTarget.setPointerCapture(e.pointerId);
                                setLive({ kind: "google-bottom", key: d.key, itemKey: it.key, g, start: it.startMin, end: it.endMin });
                              }}
                              onPointerMove={(e) => {
                                if (live?.kind !== "google-bottom" || live.itemKey !== it.key) return;
                                const cur = minAt(colOf(e.currentTarget), e.clientY, "round");
                                setLive({ ...live, end: Math.max(live.start + SNAP_MIN, cur) });
                              }}
                              onPointerUp={(e) => {
                                e.stopPropagation();
                                if (live?.kind !== "google-bottom" || live.itemKey !== it.key) return;
                                const done = live;
                                setLive(null);
                                if (done.end !== it.endMin) onGoogleResize(g, dayStartSec(d.key, tz) + done.end * 60);
                              }}
                              onPointerCancel={() => setLive(null)}
                              onClick={(e) => e.stopPropagation()}
                              style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "7px", cursor: "ns-resize", touchAction: "none" }}>
                              <span style={{ position: "absolute", left: "50%", bottom: "1px", width: "14px", height: "2px", marginLeft: "-7px", borderRadius: "1px", background: "var(--color-ink-500)", opacity: 0.6 }} />
                            </div>
                          )}
                          {snapped && (
                            <span className="block px-0.5 text-[9px] leading-tight tabular-nums" style={{ color: "var(--color-ink-700)" }}>
                              {fmtTime(g.startsAt + snapped.dayDelta * 86400 + snapped.minDelta * 60, tz)}〜
                            </span>
                          )}
                        </div>
                      );
                    }
                    const ev = it.ev;
                    const { style: blockStyle, light } = appBlockStyle(design, ev);
                    return (
                      <Link
                        key={it.key}
                        to={ev.linkPath}
                        title={`${ev.title}（${fmtTime(ev.startsAt, tz)}〜${fmtTime(ev.endsAt, tz)}）`}
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute overflow-hidden px-0.5 rounded ${light ? "" : "text-white"}`}
                        style={{
                          ...pos,
                          opacity: isMuted(ev) ? 0.45 : 1,
                          zIndex: 5,
                          ...blockStyle,
                        }}
                      >
                        {/* 幅がせまいとき（予定が重なっているとき）は、タイトルを折り返して、読める範囲を増やす */}
                        <span className={`block text-[10px] leading-tight ${it.lanes > 1 ? "break-all" : "truncate"}`}>{ev.typeEmoji ?? KIND_INFO[ev.kind].icon} {ev.title}</span>
                        {height >= 34 && it.lanes === 1 && (
                          <span className="block text-[9px] leading-tight tabular-nums opacity-90 truncate">
                            {fmtTime(ev.startsAt, tz)}〜{fmtTime(ev.endsAt, tz)}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Googleカレンダーの予定の色（土曜の青を、うすくして使う） */
function googleTint(alpha: number): string {
  return `color-mix(in srgb, var(--color-saturday) ${Math.round(alpha * 100)}%, transparent)`;
}
