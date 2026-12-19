// =============================================================
// 自分のGoogleカレンダーの予定を作る・直す画面の、くわしい項目の入力部品
//   ・通知（ポップアップ・メール、何分・何時間・何日・何週間前、最大5件）
//   ・ゲスト（メールで招待する人と、ゲストができること）
//   ・予定の色
//   ・くり返し
// =============================================================
import { useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import {
  EVENT_COLORS, MAX_ATTENDEES, MAX_REMINDERS, WEEKDAY_CODES, isEmailLike,
  type EventAttendee, type EventReminderMethod,
} from "@shared/google-calendar-event";
import {
  UNIT_LABEL, inputClass, inputStyle, labelStyle, newRowId, weekdayCodeOf,
  type RecurrenceForm, type RecurrencePreset, type ReminderRow, type ReminderUnit,
} from "./_event-form-model";

/** 折りたためる区切り（開いたままにする・閉じておくは、呼び出し側で決める） */
export function Section({ icon, title, hint, defaultOpen, children }: { icon: string; title: string; hint?: string; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details open={defaultOpen} className="rounded-2xl border" style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-100)" }}>
      <summary className="cursor-pointer select-none px-3.5 py-2.5 text-sm font-medium flex items-center gap-2" style={{ color: "var(--color-ink-800)" }}>
        <span aria-hidden>{icon}</span>
        <span>{title}</span>
        {hint && <span className="ml-auto text-[11px] font-normal truncate" style={{ color: "var(--color-ink-500)" }}>{hint}</span>}
      </summary>
      <div className="px-3.5 pb-3.5 pt-1 space-y-3">{children}</div>
    </details>
  );
}

// ---------------------------------------------------------------
// 通知
// ---------------------------------------------------------------
export function ReminderEditor({ useDefault, setUseDefault, rows, setRows }: {
  useDefault: boolean; setUseDefault: (v: boolean) => void; rows: ReminderRow[]; setRows: (rows: ReminderRow[]) => void;
}) {
  const patch = (id: string, p: Partial<ReminderRow>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...p } : r)));
  return (
    <div className="space-y-2">
      <label className="flex items-start gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-800)" }}>
        <input type="radio" name="reminder-mode" checked={useDefault} onChange={() => setUseDefault(true)} className="mt-1" />
        <span>Googleカレンダーの標準の通知を使う<span className="block text-[11px]" style={{ color: "var(--color-ink-500)" }}>Googleカレンダーの設定で決めている通知が、そのまま届きます。</span></span>
      </label>
      <label className="flex items-start gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-800)" }}>
        <input type="radio" name="reminder-mode" checked={!useDefault} onChange={() => { setUseDefault(false); if (rows.length === 0) setRows([{ id: newRowId(), method: "popup", value: 10, unit: "minutes" }]); }} className="mt-1" />
        <span>この予定だけの通知を決める</span>
      </label>

      {!useDefault && (
        <div className="pl-6 space-y-2">
          {rows.length === 0 && <p className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>通知はありません。</p>}
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-1.5">
              <select aria-label="通知の方法" value={r.method} onChange={(e) => patch(r.id, { method: e.target.value as EventReminderMethod })}
                className="px-2 py-2 rounded-xl text-sm outline-none border" style={inputStyle}>
                <option value="popup">通知（ポップアップ）</option>
                <option value="email">メール</option>
              </select>
              <input aria-label="通知の時間" type="number" min={0} step={1} value={Number.isFinite(r.value) ? r.value : ""}
                onChange={(e) => patch(r.id, { value: e.target.value === "" ? NaN : Number(e.target.value) })}
                className="w-16 px-2 py-2 rounded-xl text-sm outline-none border tabular-nums" style={inputStyle} />
              <select aria-label="通知の単位" value={r.unit} onChange={(e) => patch(r.id, { unit: e.target.value as ReminderUnit })}
                className="px-2 py-2 rounded-xl text-sm outline-none border" style={inputStyle}>
                {(Object.keys(UNIT_LABEL) as ReminderUnit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
              </select>
              <span className="text-sm" style={{ color: "var(--color-ink-600)" }}>前</span>
              <button type="button" onClick={() => setRows(rows.filter((x) => x.id !== r.id))} aria-label="この通知を削除"
                className="p-1.5 rounded-lg" style={{ color: "var(--color-ink-500)" }}>
                <X size={16} />
              </button>
            </div>
          ))}
          {rows.length < MAX_REMINDERS && (
            <button type="button" onClick={() => setRows([...rows, { id: newRowId(), method: "popup", value: 30, unit: "minutes" }])}
              className="text-sm font-medium flex items-center gap-1" style={{ color: "var(--color-brand)" }}>
              <Plus size={14} /> 通知を追加
            </button>
          )}
          <p className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>通知は、{MAX_REMINDERS}件まで、予定の4週間前まで設定できます。0分前は、予定が始まる時刻です。</p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------
// ゲスト
// ---------------------------------------------------------------
const RESPONSE_LABEL: Record<NonNullable<EventAttendee["responseStatus"]>, string> = {
  accepted: "参加", declined: "不参加", tentative: "未定", needsAction: "未回答",
};

export function GuestEditor({ attendees, setAttendees, canEdit }: { attendees: EventAttendee[]; setAttendees: (a: EventAttendee[]) => void; canEdit: boolean }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  function add() {
    const parts = text.split(/[\s,;、]+/).map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (parts.length === 0) return;
    const bad = parts.find((p) => !isEmailLike(p));
    if (bad) { setError(`「${bad}」は、メールアドレスの形ではありません`); return; }
    const have = new Set(attendees.map((a) => a.email.toLowerCase()));
    const added = parts.filter((p, i) => !have.has(p) && parts.indexOf(p) === i).map((email) => ({ email, responseStatus: "needsAction" as const }));
    if (attendees.length + added.length > MAX_ATTENDEES) { setError(`ゲストは、${MAX_ATTENDEES}人までです`); return; }
    setAttendees([...attendees, ...added]);
    setText("");
    setError("");
  }

  return (
    <div className="space-y-2">
      {attendees.length > 0 && (
        <ul className="space-y-1">
          {attendees.map((a) => (
            <li key={a.email} className="flex items-center gap-2 text-sm rounded-xl px-2.5 py-1.5" style={{ background: "var(--color-paper-50)", border: "1px solid var(--color-paper-300)" }}>
              <span className="min-w-0 truncate" style={{ color: "var(--color-ink-800)" }}>{a.displayName ? `${a.displayName}（${a.email}）` : a.email}</span>
              <span className="ml-auto shrink-0 text-[11px]" style={{ color: "var(--color-ink-500)" }}>
                {a.organizer ? "主催者" : a.self ? "あなた" : a.responseStatus ? RESPONSE_LABEL[a.responseStatus] : ""}
              </span>
              {canEdit && !a.organizer && !a.self && (
                <button type="button" onClick={() => setAttendees(attendees.filter((x) => x.email !== a.email))} aria-label={`${a.email}をゲストから外す`}
                  className="p-1 rounded-lg shrink-0" style={{ color: "var(--color-ink-500)" }}>
                  <X size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit ? (
        <>
          <div className="flex gap-2">
            <input type="email" inputMode="email" value={text} onChange={(e) => { setText(e.target.value); setError(""); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
              placeholder="招待する人のメールアドレス" aria-label="ゲストのメールアドレス" className={inputClass} style={inputStyle} />
            <button type="button" onClick={add} className="shrink-0 px-3 rounded-xl text-sm font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-800)" }}>追加</button>
          </div>
          <p className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>複数の人は、「,」や空白でつなげて、まとめて入れられます。</p>
        </>
      ) : (
        <p className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>この予定は、ほかの人が主催しているため、ここではゲストを変えられません。</p>
      )}
      {error && <p role="alert" className="text-xs" style={{ color: "var(--color-brand)" }}>{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------
// 予定の色
// ---------------------------------------------------------------
export function ColorPicker({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  return (
    <div role="radiogroup" aria-label="予定の色" className="flex flex-wrap items-center gap-2">
      <button type="button" role="radio" aria-checked={value === null} onClick={() => onChange(null)}
        className="px-2.5 py-1 rounded-full text-xs font-medium border"
        style={{ borderColor: value === null ? "var(--color-brand)" : "var(--color-paper-300)", background: value === null ? "rgba(181,56,75,0.08)" : "var(--color-paper-50)", color: "var(--color-ink-700)" }}>
        カレンダーの色
      </button>
      {EVENT_COLORS.map((c) => (
        <button key={c.id} type="button" role="radio" aria-checked={value === c.id} aria-label={c.name} title={c.name} onClick={() => onChange(c.id)}
          className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs"
          style={{ background: c.hex, outline: value === c.id ? "2px solid var(--color-ink-900)" : "none", outlineOffset: "2px" }}>
          {value === c.id ? "✓" : ""}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------
// くり返し
// ---------------------------------------------------------------
const WEEKDAY_JA = ["日", "月", "火", "水", "木", "金", "土"];

export function RecurrenceEditor({ form, setForm, startDate }: { form: RecurrenceForm; setForm: (f: RecurrenceForm) => void; startDate: string }) {
  const [, m, d] = startDate.split("-").map(Number);
  const dow = WEEKDAY_JA[WEEKDAY_CODES.indexOf(weekdayCodeOf(startDate))];
  const nth = Math.ceil((d || 1) / 7);
  const set = (p: Partial<RecurrenceForm>) => setForm({ ...form, ...p });
  const unitLabel = form.preset === "daily" ? "日" : form.preset === "weekly" ? "週間" : form.preset === "yearly" ? "年" : "か月";

  return (
    <div className="space-y-2">
      <select aria-label="くり返し" value={form.preset}
        onChange={(e) => {
          const preset = e.target.value as RecurrencePreset;
          set({ preset, byDay: preset === "weekly" && form.byDay.length === 0 ? [weekdayCodeOf(startDate)] : form.byDay });
        }}
        className={inputClass} style={inputStyle}>
        <option value="none">くり返さない</option>
        <option value="daily">毎日</option>
        <option value="weekdays">平日（月〜金）</option>
        <option value="weekly">毎週（曜日を選ぶ）</option>
        <option value="monthly-date">毎月（{d || ""}日）</option>
        <option value="monthly-nth">毎月（第{nth > 4 ? "最終" : nth}{dow}曜日）</option>
        <option value="yearly">毎年（{m || ""}月{d || ""}日）</option>
      </select>

      {form.preset !== "none" && (
        <div className="space-y-2 pl-1">
          {form.preset !== "weekdays" && (
            <div className="flex items-center gap-1.5 text-sm" style={{ color: "var(--color-ink-700)" }}>
              <input aria-label="くり返しの間隔" type="number" min={1} max={99} value={Number.isFinite(form.interval) ? form.interval : ""}
                onChange={(e) => set({ interval: e.target.value === "" ? NaN : Number(e.target.value) })}
                className="w-16 px-2 py-2 rounded-xl text-sm outline-none border tabular-nums" style={inputStyle} />
              <span>{unitLabel}ごと</span>
            </div>
          )}
          {form.preset === "weekly" && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="くり返す曜日">
              {WEEKDAY_CODES.map((c, i) => {
                const on = form.byDay.includes(c);
                return (
                  <button key={c} type="button" aria-pressed={on}
                    onClick={() => set({ byDay: on ? form.byDay.filter((x) => x !== c) : [...form.byDay, c] })}
                    className="w-8 h-8 rounded-full text-xs font-medium"
                    style={{ background: on ? "var(--color-brand)" : "var(--color-paper-200)", color: on ? "white" : "var(--color-ink-700)" }}>
                    {WEEKDAY_JA[i]}
                  </button>
                );
              })}
            </div>
          )}
          <div className="space-y-1.5 text-sm" style={{ color: "var(--color-ink-700)" }}>
            <span className="text-xs font-medium" style={labelStyle}>終わり</span>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="radio" name="rec-end" checked={form.endMode === "never"} onChange={() => set({ endMode: "never" })} /> ずっとくり返す
            </label>
            <label className="flex items-center gap-2 cursor-pointer flex-wrap">
              <input type="radio" name="rec-end" checked={form.endMode === "until"} onChange={() => set({ endMode: "until", until: form.until || startDate })} /> この日まで
              <input type="date" aria-label="くり返しの終わりの日" value={form.until} disabled={form.endMode !== "until"} onChange={(e) => set({ until: e.target.value })}
                className="px-2 py-1.5 rounded-xl text-sm outline-none border disabled:opacity-50" style={inputStyle} />
            </label>
            <label className="flex items-center gap-2 cursor-pointer flex-wrap">
              <input type="radio" name="rec-end" checked={form.endMode === "count"} onChange={() => set({ endMode: "count" })} /> 回数で決める
              <input type="number" aria-label="くり返しの回数" min={1} max={999} value={Number.isFinite(form.count) ? form.count : ""} disabled={form.endMode !== "count"}
                onChange={(e) => set({ count: e.target.value === "" ? NaN : Number(e.target.value) })}
                className="w-20 px-2 py-1.5 rounded-xl text-sm outline-none border tabular-nums disabled:opacity-50" style={inputStyle} />
              <span>回</span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
