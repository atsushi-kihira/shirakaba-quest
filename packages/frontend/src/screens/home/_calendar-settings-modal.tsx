// =============================================================
// ホームのカレンダー：「⚙️ カレンダーの設定」の画面
//   カレンダーの見た目（6種類）を選ぶ。選んだ瞬間に、後ろのカレンダーが切り替わる。
//   選んだ見た目は、その人のアカウントに保存される（デザインテーマ＝配色とは別の設定）。
// =============================================================
import { useEffect } from "react";
import { Check, X } from "lucide-react";
import {
  CALENDAR_DESIGNS, CALENDAR_DESIGN_DESCRIPTION, CALENDAR_DESIGN_LABEL, type CalendarDesign,
} from "@shared/calendar-design";

type Props = {
  design: CalendarDesign;
  onChoose: (d: CalendarDesign) => void;
  onClose: () => void;
  error: string;
  saved: boolean;
};

const LINE = "var(--color-paper-300)";
const RED = "var(--color-brand)";
const GREEN = "var(--color-success)";
const GOLD = "var(--color-accent)";
const PALETTE = [RED, GREEN, GOLD];

/** 見た目の見本（小さな絵）。色はテーマに合わせて変わる */
function DesignThumb({ id }: { id: CalendarDesign }) {
  const cells: { x: number; y: number; k: number }[] = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 7; x++) cells.push({ x: 3 + x * 11.5, y: 4 + y * 17, k: (x * 3 + y * 5) % 4 });
  const heat = ["var(--color-paper-50)", "color-mix(in srgb, var(--color-brand) 14%, var(--color-paper-50))", "color-mix(in srgb, var(--color-brand) 40%, var(--color-paper-50))", "var(--color-brand)"];
  return (
    <svg viewBox="0 0 84 56" aria-hidden="true" className="w-full h-auto rounded-lg" style={{ background: "var(--color-paper-100)" }}>
      {id === "list" ? (
        <>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <circle key={i} cx={8 + i * 11.3} cy={6} r={2.2} fill={i === 3 ? RED : LINE} />)}
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <rect x={4} y={15 + i * 13} width={76} height={10.5} rx={3} fill="var(--color-paper-50)" stroke={LINE} strokeWidth={0.6} />
              <rect x={4} y={15 + i * 13} width={2.4} height={10.5} fill={PALETTE[(i + 1) % 3]} />
              <rect x={11} y={18.5 + i * 13} width={[38, 28, 46][i]} height={3} rx={1.5} fill={LINE} />
            </g>
          ))}
        </>
      ) : (
        cells.map(({ x, y, k }) => {
          const c = PALETTE[k % 3];
          const cx = x + 5;
          const cy = y + 7.5;
          if (id === "standard") return (
            <g key={`${x}-${y}`}>
              <rect x={x} y={y} width={10} height={15} rx={2} fill="var(--color-paper-50)" stroke={LINE} strokeWidth={0.6} />
              {k > 0 && <rect x={x + 1} y={y + 8} width={8} height={2.6} rx={0.6} fill={c} opacity={0.75} />}
            </g>
          );
          if (id === "dots") return (
            <g key={`${x}-${y}`}>
              <circle cx={cx} cy={cy - 2} r={1.2} fill={LINE} />
              {k > 0 && <circle cx={cx} cy={cy + 4} r={1.6} fill={c} />}
            </g>
          );
          if (id === "notebook") return (
            <g key={`${x}-${y}`}>
              <rect x={x} y={y} width={10} height={15} fill="var(--color-paper-50)" stroke={LINE} strokeWidth={0.6} />
              {k > 0 && <><rect x={x + 1} y={y + 6} width={8} height={3} fill={c} opacity={0.55} /><rect x={x + 1} y={y + 6} width={1.6} height={3} fill={c} /></>}
            </g>
          );
          if (id === "heat") return <rect key={`${x}-${y}`} x={x} y={y} width={10} height={15} rx={3} fill={heat[k]} stroke={LINE} strokeWidth={0.5} />;
          return (
            <g key={`${x}-${y}`}>
              <rect x={x} y={y} width={10} height={15} rx={3} fill="var(--color-paper-50)" stroke={LINE} strokeWidth={0.6} strokeDasharray="1.5 1" />
              {k > 0 && <circle cx={cx} cy={cy + 2} r={3.4} fill="var(--color-paper-50)" stroke={k === 2 ? GOLD : GREEN} strokeWidth={1.2} />}
            </g>
          );
        })
      )}
    </svg>
  );
}

export function CalendarSettingsModal({ design, onChoose, onClose, error, saved }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4" style={{ background: "rgba(0,0,0,0.25)" }} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="カレンダーの設定"
        className="card-paper p-4 sm:p-5 w-full max-w-lg rounded-3xl max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 mb-1">
          <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>⚙️ カレンダーの設定</h2>
          <button type="button" onClick={onClose} aria-label="閉じる" className="p-1 rounded-lg shrink-0" style={{ color: "var(--color-ink-500)" }}><X size={18} /></button>
        </div>
        <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
          カレンダーの見た目を選べます。選ぶとすぐ、後ろのカレンダーが変わります。
        </p>

        <div role="radiogroup" aria-label="カレンダーの見た目" className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {CALENDAR_DESIGNS.map((d) => {
            const on = d === design;
            return (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChoose(d)}
                className="relative text-left rounded-2xl p-2 flex flex-col gap-1.5 transition active:opacity-80"
                style={{
                  background: on ? "color-mix(in srgb, var(--color-brand) 7%, var(--color-paper-50))" : "var(--color-paper-50)",
                  border: `2px solid ${on ? "var(--color-brand)" : "var(--color-paper-300)"}`,
                }}
              >
                <DesignThumb id={d} />
                <span className="text-xs font-semibold leading-tight" style={{ color: "var(--color-ink-900)" }}>{CALENDAR_DESIGN_LABEL[d]}</span>
                <span className="text-[10px] leading-snug" style={{ color: "var(--color-ink-600)" }}>{CALENDAR_DESIGN_DESCRIPTION[d]}</span>
                {on && (
                  <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center text-white" style={{ background: "var(--color-brand)" }}>
                    <Check size={12} />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <p className="mt-3 text-[11px] rounded-xl px-3 py-2" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-600)" }} aria-live="polite">
          {saved && <b style={{ color: "var(--color-success-dk)" }}>✓ 保存しました。 </b>}
          選んだ見た目は、あなたのアカウントに保存され、どの端末でも同じ見た目で開きます。デザインテーマ（配色）の設定とは別に選べます。
        </p>
        {error && (
          <p role="alert" className="mt-2 text-xs px-3 py-2 rounded-xl" style={{ background: "color-mix(in srgb, var(--color-brand) 8%, transparent)", color: "var(--color-brand)" }}>{error}</p>
        )}
      </div>
    </div>
  );
}
