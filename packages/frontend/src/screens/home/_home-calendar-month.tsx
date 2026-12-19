// =============================================================
// ホームのカレンダー：月表示（見た目は6種類。マイページではなく、カレンダーの「⚙️ カレンダーの設定」で選ぶ）
//   standard … 日付の下に予定の名前（今までの見た目）
//   dots     … 日付を大きく、予定は色つきの点
//   notebook … 罫線の手帳。予定はラベル
//   heat     … 予定の数で色が濃くなる
//   sticker  … 予定の絵文字をシールのように
//   list     … 小さなカレンダー＋日付ごとの予定のリスト
// どの見た目でも、日付を押すと、その日が選ばれる（選んだ日の予定は、カレンダーの下／横に出る）。
// =============================================================
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { fmtTime } from "@/lib/date";
import { parseKey, weekdayOf, type DayKey } from "@/lib/calendar-grid";
import type { CalendarEvent } from "@shared/types";
import type { CalendarDesign } from "@shared/calendar-design";
import {
  KIND_INFO, WEEKDAY_LABELS, eventColor, isMaybe, isMuted, isParticipating, isReference, statusBadge, type GoogleEvent,
} from "./_home-calendar-shared";

type Props = {
  design: CalendarDesign;
  days: DayKey[];
  /** 表示している月（それ以外の日は、うすく表示する） */
  anchorM: number;
  today: DayKey;
  selected: DayKey;
  onPick: (key: DayKey) => void;
  eventsByDay: Map<DayKey, CalendarEvent[]>;
  /** 重ねて表示するGoogleカレンダーの予定（重ねないときは空） */
  googleByDay: Map<DayKey, GoogleEvent[]>;
  tz: string;
  holidayOf: (key: DayKey) => string | null;
  dayColor: (key: DayKey, dimmed?: boolean) => string;
  onGoogleClick: (g: GoogleEvent) => void;
  onAdd: (key: DayKey) => void;
};

/** 予定の参加の状態を表す色（○＝緑、△＝金、それ以外は予定の色） */
function ringColor(ev: CalendarEvent): string {
  if (isParticipating(ev)) return "var(--color-success)";
  if (isMaybe(ev)) return "var(--color-accent)";
  if (isReference(ev)) return "var(--color-ink-400)";
  return "var(--color-ink-400)";
}

export function MonthGrid(p: Props) {
  const { design, days, anchorM, today, selected, onPick, eventsByDay, googleByDay, tz, holidayOf, dayColor } = p;

  function info(key: DayKey) {
    const { m, d } = parseKey(key);
    const evs = eventsByDay.get(key) ?? [];
    const gEvs = googleByDay.get(key) ?? [];
    const holiday = holidayOf(key);
    return {
      d, m, evs, gEvs, holiday,
      inMonth: m === anchorM,
      isSel: key === selected,
      isToday: key === today,
      total: evs.length + gEvs.length,
      label: `${m}月${d}日${holiday ? `（${holiday}）` : ""}、予定${evs.length + gEvs.length}件`,
    };
  }

  const weekdayHeader = (
    <div className="grid grid-cols-7 mb-1">
      {WEEKDAY_LABELS.map((w, i) => (
        <div key={w} className="text-center text-[11px] font-medium py-1"
          style={{
            color: i === 0 ? "var(--color-brand)" : i === 6 ? "var(--color-saturday)" : "var(--color-ink-500)",
            ...(design === "notebook" ? { fontFamily: "var(--font-klee)" } : {}),
          }}>
          {w}
        </div>
      ))}
    </div>
  );

  // ===== スタンダード（今までの見た目） =====
  if (design === "standard") {
    return (
      <>
        {weekdayHeader}
        <div className="grid grid-cols-7 gap-px" role="grid">
          {days.map((key) => {
            const c = info(key);
            const { evs, gEvs, inMonth, holiday, isSel, isToday } = c;
            const total = c.total;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onPick(key)}
                title={holiday ?? undefined}
                aria-label={c.label}
                aria-pressed={isSel}
                className="flex flex-col items-center rounded-xl py-1 min-h-[4.4rem] sm:min-h-[5.6rem] transition"
                style={{
                  background: isSel ? "rgba(181,56,75,0.10)" : holiday || weekdayOf(key) === 0 ? "rgba(181,56,75,0.03)" : "transparent",
                  outline: isSel ? "2px solid var(--color-brand)" : "none",
                  outlineOffset: "-2px",
                }}
              >
                <span
                  className="text-xs font-medium w-6 h-6 flex items-center justify-center rounded-full"
                  style={isToday ? { background: "var(--color-accent)", color: "white" } : { color: dayColor(key, !inMonth) }}
                >
                  {c.d}
                </span>
                {holiday && inMonth && (
                  <span className="hidden sm:block text-[9px] leading-tight px-0.5 truncate max-w-full" style={{ color: "var(--color-brand)" }}>{holiday}</span>
                )}
                {/* 予定は、アイコンとタイトルの一部を、小さい文字で表示する（スマホは2件、広い画面は3件まで）。Googleカレンダーの予定は、そのあとに続ける */}
                <span className="flex flex-col gap-px mt-0.5 w-full min-w-0 px-0.5">
                  {evs.slice(0, 3).map((ev, i) => (
                    <span
                      key={ev.key}
                      className={`${i === 2 ? "hidden sm:flex" : "flex"} items-center gap-px min-w-0 text-[9px] leading-tight text-left rounded-sm`}
                      style={{
                        opacity: isMuted(ev) ? 0.4 : inMonth ? 1 : 0.55,
                        color: ev.titleColor ?? "var(--color-ink-700)",
                        fontWeight: ev.titleColor || isParticipating(ev) ? 700 : undefined,
                        // ○（参加する予定）は緑の背景、△は金色の背景、無回答の参考の表示は点線の枠だけ
                        ...(isParticipating(ev)
                          ? { background: "rgba(90,140,92,0.18)", boxShadow: "inset 2px 0 0 var(--color-success)", paddingLeft: "2px" }
                          : isMaybe(ev) ? { background: "rgba(212,160,59,0.22)", boxShadow: "inset 2px 0 0 var(--color-accent)", paddingLeft: "2px" }
                          : isReference(ev) ? { outline: "1px dashed var(--color-paper-300)", outlineOffset: "-1px", paddingLeft: "1px" } : {}),
                      }}
                    >
                      <span className="shrink-0 text-[10px] leading-none">{ev.typeEmoji ?? KIND_INFO[ev.kind].icon}</span>
                      <span className="truncate">{ev.title}</span>
                    </span>
                  ))}
                  {gEvs.slice(0, Math.max(0, 3 - evs.length)).map((g, i) => (
                    <span
                      key={`g-${g.id}`}
                      className={`${evs.length + i >= 2 ? "hidden sm:flex" : "flex"} items-center gap-0.5 min-w-0 text-[9px] leading-tight text-left`}
                      style={{ opacity: inMonth ? 1 : 0.55, color: "var(--color-ink-500)" }}
                    >
                      <span className="shrink-0 inline-block w-1.5 h-1.5 rounded-sm" style={{ background: "var(--color-saturday)", opacity: 0.55 }} />
                      <span className="truncate">{g.title}</span>
                    </span>
                  ))}
                  {total > 2 && <span className="text-[9px] leading-tight sm:hidden" style={{ color: "var(--color-ink-500)" }}>他{total - 2}件</span>}
                  {total > 3 && <span className="text-[9px] leading-tight hidden sm:block" style={{ color: "var(--color-ink-500)" }}>他{total - 3}件</span>}
                </span>
              </button>
            );
          })}
        </div>
      </>
    );
  }

  // ===== ドット（すっきり） =====
  if (design === "dots") {
    return (
      <>
        {weekdayHeader}
        <div className="grid grid-cols-7" role="grid">
          {days.map((key) => {
            const c = info(key);
            const dots = [
              ...c.evs.map((ev) => ({ k: ev.key, color: eventColor(ev), hollow: isReference(ev), faint: isMuted(ev) })),
              ...c.gEvs.map((g) => ({ k: `g-${g.id}`, color: "var(--color-saturday)", hollow: false, faint: false })),
            ];
            return (
              <button key={key} type="button" onClick={() => onPick(key)} title={c.holiday ?? undefined} aria-label={c.label} aria-pressed={c.isSel}
                className="flex flex-col items-center justify-center gap-1 min-h-[3.6rem] sm:min-h-[4.4rem]">
                <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-sm transition"
                  style={c.isSel
                    ? { background: "var(--color-brand)", color: "white", fontWeight: 700 }
                    : c.isToday
                    ? { boxShadow: "inset 0 0 0 2px var(--color-accent)", color: dayColor(key), fontWeight: 700 }
                    : { color: dayColor(key, !c.inMonth), fontWeight: 500 }}>
                  {c.d}
                </span>
                <span className="h-2 flex items-center justify-center gap-[3px]" style={{ opacity: c.inMonth ? 1 : 0.5 }}>
                  {dots.slice(0, 3).map((dot) => (
                    <span key={dot.k} className="inline-block w-1.5 h-1.5 rounded-full"
                      style={{
                        background: dot.hollow ? "transparent" : dot.color,
                        boxShadow: dot.hollow ? `inset 0 0 0 1.5px ${dot.color}` : undefined,
                        opacity: dot.faint ? 0.35 : 1,
                      }} />
                  ))}
                  {dots.length > 3 && <span className="text-[9px] leading-none" style={{ color: "var(--color-ink-500)" }}>+{dots.length - 3}</span>}
                </span>
              </button>
            );
          })}
        </div>
      </>
    );
  }

  // ===== 手帳（ノート風） =====
  if (design === "notebook") {
    return (
      <>
        {weekdayHeader}
        <div className="grid grid-cols-7" role="grid" style={{ borderTop: "1px solid var(--color-paper-300)", borderLeft: "1px solid var(--color-paper-300)" }}>
          {days.map((key) => {
            const c = info(key);
            const shown: { k: string; title: string; color: string; cls: string }[] = [
              ...c.evs.map((ev) => ({
                k: ev.key, title: ev.title, color: eventColor(ev),
                cls: isMuted(ev) ? "muted" : isMaybe(ev) ? "maybe" : isReference(ev) ? "ref" : "yes",
              })),
              ...c.gEvs.map((g) => ({ k: `g-${g.id}`, title: g.title, color: "var(--color-saturday)", cls: "google" })),
            ];
            return (
              <button key={key} type="button" onClick={() => onPick(key)} title={c.holiday ?? undefined} aria-label={c.label} aria-pressed={c.isSel}
                className="flex flex-col items-stretch gap-px px-0.5 pt-0.5 pb-1 min-h-[4.6rem] sm:min-h-[5.6rem] text-left min-w-0"
                style={{
                  borderRight: "1px solid var(--color-paper-300)",
                  borderBottom: "1px solid var(--color-paper-300)",
                  backgroundColor: c.isSel ? "color-mix(in srgb, var(--color-accent) 18%, transparent)" : undefined,
                  boxShadow: c.isSel ? "inset 0 0 0 2px var(--color-accent)" : undefined,
                  opacity: c.inMonth ? 1 : 0.55,
                }}>
                <span className="self-start w-6 h-5 flex items-center justify-center text-xs font-semibold"
                  style={{
                    fontFamily: "var(--font-klee)",
                    color: c.isToday ? "var(--color-brand)" : dayColor(key),
                    ...(c.isToday ? { border: "2px solid var(--color-brand)", borderRadius: "55% 45% 50% 50% / 50% 55% 45% 50%", transform: "rotate(-4deg)" } : {}),
                  }}>
                  {c.d}
                </span>
                {c.holiday && c.inMonth && (
                  <span className="hidden sm:block text-[9px] leading-tight truncate" style={{ color: "var(--color-brand)", fontFamily: "var(--font-klee)" }}>{c.holiday}</span>
                )}
                {shown.slice(0, 3).map((s, i) => (
                  <span key={s.k}
                    className={`${i === 2 ? "hidden sm:block" : "block"} text-[9px] leading-tight truncate pl-1 pr-0.5`}
                    style={{
                      fontFamily: "var(--font-klee)",
                      color: "var(--color-ink-800)",
                      borderLeft: `4px solid ${s.color}`,
                      borderRadius: "1px 3px 3px 1px",
                      background: s.cls === "ref" ? "transparent" : `color-mix(in srgb, ${s.color} ${s.cls === "google" ? 14 : 26}%, var(--color-paper-50))`,
                      ...(s.cls === "maybe" ? { backgroundImage: "repeating-linear-gradient(135deg, rgba(255,255,255,0.55) 0 3px, transparent 3px 6px)" } : {}),
                      ...(s.cls === "ref" ? { borderTop: "1px dashed var(--color-ink-400)", borderRight: "1px dashed var(--color-ink-400)", borderBottom: "1px dashed var(--color-ink-400)" } : {}),
                      ...(s.cls === "muted" ? { opacity: 0.4, textDecoration: "line-through" } : {}),
                    }}>
                    {s.title}
                  </span>
                ))}
                {c.total > 2 && <span className="text-[9px] leading-tight sm:hidden" style={{ color: "var(--color-ink-500)", fontFamily: "var(--font-klee)" }}>他{c.total - 2}件</span>}
                {c.total > 3 && <span className="text-[9px] leading-tight hidden sm:block" style={{ color: "var(--color-ink-500)", fontFamily: "var(--font-klee)" }}>他{c.total - 3}件</span>}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[10px]" style={{ color: "var(--color-ink-500)", fontFamily: "var(--font-klee)" }}>
          しま模様＝たぶん参加&emsp;点線の枠＝未回答&emsp;取り消し線＝欠席
        </p>
      </>
    );
  }

  // ===== ヒートマップ =====
  if (design === "heat") {
    const bg = ["var(--color-paper-50)", "color-mix(in srgb, var(--color-brand) 14%, var(--color-paper-50))", "color-mix(in srgb, var(--color-brand) 40%, var(--color-paper-50))", "var(--color-brand)"];
    return (
      <>
        {weekdayHeader}
        <div className="grid grid-cols-7 gap-1" role="grid">
          {days.map((key) => {
            const c = info(key);
            const level = Math.min(3, c.total);
            const strong = level === 3;
            return (
              <button key={key} type="button" onClick={() => onPick(key)} title={c.holiday ?? undefined} aria-label={c.label} aria-pressed={c.isSel}
                className="flex flex-col items-center justify-center rounded-xl min-h-[3.6rem] sm:min-h-[4.4rem] transition"
                style={{
                  background: bg[level],
                  boxShadow: level === 0 ? "inset 0 0 0 1px var(--color-paper-300)" : undefined,
                  outline: c.isSel ? "3px solid var(--color-ink-900)" : c.isToday ? "3px solid var(--color-accent)" : "none",
                  outlineOffset: "1px",
                  opacity: c.inMonth ? 1 : 0.5,
                }}>
                <span className="text-sm font-bold leading-tight" style={{ color: strong ? "white" : dayColor(key) }}>{c.d}</span>
                <span className="text-[10px] leading-tight min-h-[0.75rem]" style={{ color: strong ? "white" : "var(--color-ink-600)" }}>{c.total > 0 ? `${c.total}件` : ""}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1 mt-2 text-[11px]" style={{ color: "var(--color-ink-600)" }}>
          予定&emsp;少ない
          {bg.map((b, i) => <span key={i} className="inline-block w-5 h-3 rounded" style={{ background: b, boxShadow: "inset 0 0 0 1px var(--color-paper-300)" }} />)}
          多い（3件以上）
        </div>
      </>
    );
  }

  // ===== シール帳 =====
  if (design === "sticker") {
    return (
      <>
        {weekdayHeader}
        <div className="grid grid-cols-7 gap-[3px]" role="grid">
          {days.map((key) => {
            const c = info(key);
            const stickers = [
              ...c.evs.map((ev) => ({ k: ev.key, emoji: ev.typeEmoji ?? KIND_INFO[ev.kind].icon, ring: ringColor(ev), muted: isMuted(ev), dashed: isReference(ev) })),
              ...c.gEvs.map((g) => ({ k: `g-${g.id}`, emoji: "📌", ring: "var(--color-saturday)", muted: false, dashed: false })),
            ];
            return (
              <button key={key} type="button" onClick={() => onPick(key)} title={c.holiday ?? undefined} aria-label={c.label} aria-pressed={c.isSel}
                className="flex flex-col items-center gap-px rounded-2xl px-0.5 py-1 min-h-[4.4rem] sm:min-h-[5.4rem] transition"
                style={{
                  background: c.isToday ? "color-mix(in srgb, var(--color-accent) 18%, var(--color-paper-50))" : "color-mix(in srgb, var(--color-paper-50) 82%, transparent)",
                  border: c.isSel ? "2px solid var(--color-brand)" : c.isToday ? "2px solid var(--color-accent)" : "1.5px dashed var(--color-paper-300)",
                  boxShadow: c.isSel ? "0 2px 8px color-mix(in srgb, var(--color-brand) 25%, transparent)" : undefined,
                  opacity: c.inMonth ? 1 : 0.5,
                }}>
                <span className="self-start ml-1 text-[10px] font-bold leading-tight" style={{ color: c.isToday || c.holiday || weekdayOf(key) === 0 || weekdayOf(key) === 6 ? dayColor(key) : "var(--color-ink-600)" }}>
                  {c.d}{c.isToday && <span style={{ color: "var(--color-accent)" }}>★</span>}
                </span>
                <span className="flex flex-wrap justify-center">
                  {stickers.slice(0, 2).map((s, i) => (
                    <span key={s.k} className="w-[22px] h-[22px] sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[13px] sm:text-[15px] leading-none"
                      style={{
                        background: "var(--color-paper-50)",
                        boxShadow: `0 1px 2px rgba(58,46,38,0.28), inset 0 0 0 2px ${s.ring}`,
                        transform: i % 2 === 0 ? "rotate(-9deg)" : "rotate(7deg) translateY(1px)",
                        filter: s.muted ? "grayscale(1)" : undefined,
                        opacity: s.muted ? 0.5 : 1,
                        ...(s.dashed ? { boxShadow: `0 1px 2px rgba(58,46,38,0.28), inset 0 0 0 2px var(--color-paper-50), inset 0 0 0 3px ${s.ring}` } : {}),
                      }}>
                      {s.emoji}
                    </span>
                  ))}
                </span>
                {stickers.length > 2 && <span className="text-[9px] leading-none" style={{ color: "var(--color-ink-500)" }}>+{stickers.length - 2}</span>}
                {c.holiday && c.inMonth && stickers.length <= 2 && <span className="hidden sm:block text-[9px] leading-tight truncate max-w-full" style={{ color: "var(--color-brand)" }}>{c.holiday}</span>}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[10px]" style={{ color: "var(--color-ink-500)" }}>緑の縁＝参加&emsp;金の縁＝たぶん&emsp;グレーの縁＝未回答&emsp;白黒＝欠席</p>
      </>
    );
  }

  // ===== リスト（小さなカレンダー＋日付ごとの予定） =====
  const inView = days.filter((k) => parseKey(k).m === anchorM);
  // 今月は今日から先、ほかの月は月のはじめから。選んでいる日は、予定がなくても、必ず出す（ここから予定を追加できる）
  const start = inView.includes(today) ? today : inView[0];
  const agendaDays = inView.filter((k) => k === selected || (k >= start && ((eventsByDay.get(k)?.length ?? 0) + (googleByDay.get(k)?.length ?? 0)) > 0));
  const agendaProps: AgendaProps = { selected, today, onPick, eventsByDay, googleByDay, tz, holidayOf, dayColor, onGoogleClick: p.onGoogleClick, onAdd: p.onAdd };
  return (
    <>
      {weekdayHeader}
      <div className="grid grid-cols-7" role="grid">
        {days.map((key) => {
          const c = info(key);
          return (
            <button key={key} type="button" onClick={() => onPick(key)} title={c.holiday ?? undefined} aria-label={c.label} aria-pressed={c.isSel}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[2.6rem] sm:min-h-[3rem]">
              <span className="w-7 h-7 rounded-full flex items-center justify-center text-xs transition"
                style={c.isSel
                  ? { background: "var(--color-brand)", color: "white", fontWeight: 700 }
                  : c.isToday
                  ? { boxShadow: "inset 0 0 0 2px var(--color-accent)", color: dayColor(key), fontWeight: 700 }
                  : { color: dayColor(key, !c.inMonth) }}>
                {c.d}
              </span>
              <span className="w-3.5 h-[3px] rounded-full" style={{ background: c.total > 0 ? "var(--color-brand)" : "transparent", opacity: c.inMonth ? 0.75 : 0.35 }} />
            </button>
          );
        })}
      </div>

      <div className="mt-3 pt-3 space-y-2" style={{ borderTop: "1px dashed var(--color-paper-300)" }}>
        <p className="text-xs font-semibold" style={{ color: "var(--color-ink-700)" }}>これからの予定（日付ごと）</p>
        {agendaDays.length === 0 && (
          <p className="text-xs py-2" style={{ color: "var(--color-ink-500)" }}>これからの予定はありません。</p>
        )}
        {agendaDays.map((key) => (
          <AgendaDay key={key} dayKey={key} {...agendaProps} />
        ))}
      </div>
    </>
  );
}

/** リスト表示の、予定1件の行（タップで詳細へ） */
export function AgendaEventRow({ ev, tz }: { ev: CalendarEvent; tz: string }) {
  const badge = statusBadge(ev);
  const bar = isParticipating(ev) ? "var(--color-success)" : isMaybe(ev) ? "var(--color-accent)" : eventColor(ev);
  return (
    <Link to={ev.linkPath}
      className="flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition active:opacity-80"
      style={{
        background: "var(--color-paper-50)",
        borderLeft: `4px solid ${bar}`,
        opacity: isMuted(ev) ? 0.55 : 1,
        ...(isReference(ev) ? { outline: "1px dashed var(--color-paper-300)", outlineOffset: "-1px" } : {}),
      }}>
      <span className="shrink-0 tabular-nums w-10" style={{ color: "var(--color-ink-600)" }}>{fmtTime(ev.startsAt, tz)}</span>
      <span className="shrink-0 text-sm">{ev.typeEmoji ?? KIND_INFO[ev.kind].icon}</span>
      <span className="flex-1 min-w-0 truncate font-medium" style={{ color: ev.titleColor ?? "var(--color-ink-800)" }}>{ev.title}</span>
      {badge && <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: badge.bg, color: badge.color }}>{badge.text}</span>}
    </Link>
  );
}

/** リスト表示の、Googleカレンダーの予定1件の行（タップで詳細） */
export function AgendaGoogleRow({ g, tz, onClick }: { g: GoogleEvent; tz: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`${g.title}の詳細を開く`}
      className="w-full flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs text-left transition active:opacity-80"
      style={{ background: "var(--color-paper-50)", borderLeft: "4px solid var(--color-saturday)" }}>
      <span className="shrink-0 tabular-nums w-10" style={{ color: "var(--color-ink-600)" }}>{g.allDay ? "終日" : fmtTime(g.startsAt, tz)}</span>
      <span className="shrink-0 text-sm">📌</span>
      <span className="flex-1 min-w-0 truncate" style={{ color: "var(--color-ink-700)" }}>{g.title}</span>
      <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: "color-mix(in srgb, var(--color-saturday) 14%, transparent)", color: "var(--color-saturday)" }}>Google</span>
    </button>
  );
}

type AgendaProps = Pick<Props, "selected" | "today" | "onPick" | "eventsByDay" | "googleByDay" | "tz" | "holidayOf" | "dayColor" | "onGoogleClick" | "onAdd">;

/** リスト表示の、1日ぶん（日付・その日の予定の行。予定がなければ「予定を追加」） */
function AgendaDay({ dayKey: key, selected, today, onPick, eventsByDay, googleByDay, tz, holidayOf, dayColor, onGoogleClick, onAdd }: AgendaProps & { dayKey: DayKey }) {
  const { m, d } = parseKey(key);
  const holiday = holidayOf(key);
  const isSel = key === selected;
  const rows = [
    ...(eventsByDay.get(key) ?? []).map((ev) => ({ sort: ev.startsAt, ev, g: null as GoogleEvent | null })),
    ...(googleByDay.get(key) ?? []).map((g) => ({ sort: g.allDay ? -1 : g.startsAt, ev: null as CalendarEvent | null, g })),
  ].sort((a, b) => a.sort - b.sort);
  return (
    <div className="flex gap-2.5 rounded-2xl p-2"
      style={{ background: isSel ? "var(--color-paper-50)" : "var(--color-paper-100)", border: `2px solid ${isSel ? "var(--color-brand)" : "transparent"}` }}>
      <button type="button" onClick={() => onPick(key)} aria-label={`${m}月${d}日を選ぶ`} className="shrink-0 w-11 text-center self-start">
        <span className="block text-xl leading-tight font-semibold" style={{ fontFamily: "var(--font-klee)", color: dayColor(key) }}>{d}</span>
        <span className="block text-[11px]" style={{ color: dayColor(key) }}>{WEEKDAY_LABELS[weekdayOf(key)]}</span>
        {key === today && <span className="block text-[9px] mt-0.5 px-1 rounded-full text-white" style={{ background: "var(--color-accent)" }}>今日</span>}
      </button>
      <div className="flex-1 min-w-0 space-y-1">
        {holiday && <p className="text-[10px]" style={{ color: "var(--color-brand)" }}>🎌 {holiday}</p>}
        {rows.map((r) => r.ev
          ? <AgendaEventRow key={r.ev.key} ev={r.ev} tz={tz} />
          : <AgendaGoogleRow key={`g-${r.g!.id}`} g={r.g!} tz={tz} onClick={() => onGoogleClick(r.g!)} />)}
        {rows.length === 0 && (
          <div className="flex items-center gap-2 py-1.5 text-xs" style={{ color: "var(--color-ink-500)" }}>
            予定なし
            <button type="button" onClick={() => onAdd(key)}
              className="inline-flex items-center gap-0.5 px-2.5 py-0.5 rounded-full text-[11px]"
              style={{ border: "1px dashed var(--color-ink-400)", color: "var(--color-ink-600)" }}>
              <Plus size={11} />予定を追加
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** リスト表示の週：1週間ぶんの日を、日ごとの行に並べる（時間の表ではない） */
export function WeekAgenda(p: AgendaProps & { days: DayKey[] }) {
  return (
    <div className="space-y-1.5">
      {p.days.map((key) => <AgendaDay key={key} dayKey={key} {...p} />)}
    </div>
  );
}
