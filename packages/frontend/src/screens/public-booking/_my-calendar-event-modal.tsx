// =============================================================
// ログイン中のメンバーが「自分のGoogleカレンダーの予定」を、その場で作成・編集・削除するためのモーダル
// （公開予約ページ・ホームのカレンダー・日程調整の画面で共通）
//   Googleカレンダーの予定入力と同じ項目を入力できる：
//   タイトル・終日・日時・くり返し・場所・Google Meet・通知・ゲスト・色・公開設定・予定の状態・メモ
// =============================================================
import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { X, Loader2, CalendarClock, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { MyEvent } from "@/components/unified-calendar-grid";
import type { EventAttendee, EventTransparency, EventVisibility } from "@shared/google-calendar-event";
import { ColorPicker, GuestEditor, ReminderEditor, RecurrenceEditor, Section } from "./_event-form-sections";
import {
  DEFAULT_RECURRENCE, inputClass, inputStyle, labelClass, labelStyle,
  recurrenceToSpec, reminderToRow, rowToReminder, validateRecurrence, validateReminderRows,
  type RecurrenceForm, type ReminderRow,
} from "./_event-form-model";

export type MyCalendarOption = { id: string; summary: string; accountId?: string; accountEmail?: string };

/** 選択肢の値。複数のGoogleアカウントで同じカレンダーIDが重ならないよう、アカウントも含める */
const optionKey = (accountId: string | undefined, calendarId: string) => `${accountId ?? ""}::${calendarId}`;

function toLocalDateInput(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}

function toLocalTimeInput(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(d);
}

function roundToNextHour(d: Date): Date {
  const rounded = new Date(d);
  rounded.setMinutes(0, 0, 0);
  rounded.setHours(rounded.getHours() + 1);
  return rounded;
}

// 終日予定のUTC文字列（"YYYY-MM-DDT00:00:00.000Z"）から日付部分だけを取り出す。
// 終日予定はタイムゾーンを持たない日付そのものなので、JST変換を経由せず直接切り出す。
function toUtcDateStr(iso: string): string {
  return iso.slice(0, 10);
}

function shiftDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

type Props = {
  calendars: MyCalendarOption[];
  initial?: MyEvent | null;
  defaultStart?: Date;
  /** true のとき、defaultStart を切り上げずに、そのままの時刻で開く（カレンダーで選んだ時間を、そのまま入れるとき） */
  exactStart?: boolean;
  /** 新しい予定の長さ（分）。省略すると60分 */
  defaultDurationMin?: number;
  onClose: () => void;
  onSaved: () => void;
};

/** 編集のとき、変えていない項目はGoogleに送らないために、「今の設定」を比べやすい形にする */
type ExtrasSnapshot = {
  colorId: string | null;
  visibility: EventVisibility;
  transparency: EventTransparency;
  remDefault: boolean;
  reminders: { method: string; minutes: number }[];
  attendees: string[];
  guestsCanModify: boolean;
  guestsCanInviteOthers: boolean;
  guestsCanSeeOtherGuests: boolean;
};

export function MyEventModal({ calendars, initial, defaultStart, exactStart, defaultDurationMin, onClose, onSaved }: Props) {
  const isEdit = !!initial;
  const initialAllDay = initial?.allDay ?? false;
  const [allDay, setAllDay] = useState(initialAllDay);
  const [calendarKey, setCalendarKey] = useState(
    initial ? optionKey(initial.accountId, initial.calendarId) : (calendars[0] ? optionKey(calendars[0].accountId, calendars[0].id) : "")
  );
  const [selectedAccountId, selectedCalendarId] = calendarKey.split("::") as [string, string];
  const calendarId = selectedCalendarId ?? "";
  const accountId = selectedAccountId || undefined;
  const [summary, setSummary] = useState(initial?.summary ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");

  const initialStart = initial ? new Date(initial.startUtc) : (exactStart && defaultStart ? defaultStart : roundToNextHour(defaultStart ?? new Date()));
  const initialEnd = initial ? new Date(initial.endUtc) : new Date(initialStart.getTime() + (defaultDurationMin ?? 60) * 60_000);

  // 終日予定はGoogle側で終了日が「翌日」扱い（排他的）のため、画面上は最終日（1日前）を表示・編集し、
  // 保存時に翌日へ戻して送信する。時間指定の予定は従来通りJST変換した日付・時刻を使う。
  const [startDate, setStartDate] = useState(initialAllDay && initial ? toUtcDateStr(initial.startUtc) : toLocalDateInput(initialStart));
  const [startTime, setStartTime] = useState(initialAllDay ? "09:00" : toLocalTimeInput(initialStart));
  const [endDate, setEndDate] = useState(initialAllDay && initial ? shiftDateStr(toUtcDateStr(initial.endUtc), -1) : toLocalDateInput(initialEnd));
  const [endTime, setEndTime] = useState(initialAllDay ? "10:00" : toLocalTimeInput(initialEnd));

  // ---- くわしい項目 ----
  const iRem = initial?.reminders ?? { useDefault: true, overrides: [] };
  const [remDefault, setRemDefault] = useState(iRem.useDefault);
  const [remRows, setRemRows] = useState<ReminderRow[]>(() => iRem.overrides.map(reminderToRow));
  const [attendees, setAttendees] = useState<EventAttendee[]>(initial?.attendees ?? []);
  const [notifyGuests, setNotifyGuests] = useState(true);
  const [guestsCanModify, setGuestsCanModify] = useState(initial?.guestsCanModify ?? false);
  const [guestsCanInviteOthers, setGuestsCanInviteOthers] = useState(initial?.guestsCanInviteOthers ?? true);
  const [guestsCanSeeOtherGuests, setGuestsCanSeeOtherGuests] = useState(initial?.guestsCanSeeOtherGuests ?? true);
  const [colorId, setColorId] = useState<string | null>(initial?.colorId ?? null);
  const [visibility, setVisibility] = useState<EventVisibility>(initial?.visibility ?? "default");
  const [transparency, setTransparency] = useState<EventTransparency>(initial?.transparency ?? "opaque");
  const [recurrence, setRecurrence] = useState<RecurrenceForm>(DEFAULT_RECURRENCE);
  const [withMeet, setWithMeet] = useState(false);
  const [error, setError] = useState("");

  const isRecurringInstance = !!initial?.recurringEventId;
  // 主催者でない予定は、ゲストの変更をGoogleに断られることがあるため、画面でも変えられないようにする
  const canEditGuests = initial?.isOrganizer !== false;

  const snapshot = (): ExtrasSnapshot => ({
    colorId, visibility, transparency, remDefault,
    reminders: remDefault ? [] : remRows.map(rowToReminder),
    attendees: attendees.map((a) => a.email).sort(),
    guestsCanModify, guestsCanInviteOthers, guestsCanSeeOtherGuests,
  });
  const initialSnapshot = useRef<ExtrasSnapshot>(snapshot());

  const save = useMutation({
    mutationFn: () => {
      const trimmed = { summary: summary.trim(), location: location.trim(), description: description.trim() };
      const when = allDay
        ? { allDay: true, startDate, endDate: shiftDateStr(endDate, 1) }
        : {
            startUtc: new Date(`${startDate}T${startTime}:00+09:00`).toISOString(),
            endUtc: new Date(`${endDate}T${endTime}:00+09:00`).toISOString(),
          };
      const now = snapshot();
      const was = initialSnapshot.current;
      const guestPerms = { guestsCanModify, guestsCanInviteOthers, guestsCanSeeOtherGuests };
      const reminders = { useDefault: remDefault, overrides: remDefault ? [] : remRows.map(rowToReminder) };

      if (!isEdit) {
        const spec = recurrenceToSpec(recurrence);
        return api.post("/scheduler/me/calendar-events", {
          accountId, calendarId, ...trimmed, ...when,
          reminders,
          ...(colorId ? { colorId } : {}),
          visibility, transparency,
          ...(attendees.length > 0 ? { attendees, ...guestPerms, sendUpdates: notifyGuests ? "all" : "none" } : {}),
          ...(spec ? { recurrence: spec } : {}),
          ...(withMeet ? { withMeet: true } : {}),
        });
      }
      // 編集：変えた項目だけを送る（変えていない項目を、Google側でそのまま残すため）
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      const guestsChanged = !same(now.attendees, was.attendees);
      const permsChanged = now.guestsCanModify !== was.guestsCanModify || now.guestsCanInviteOthers !== was.guestsCanInviteOthers || now.guestsCanSeeOtherGuests !== was.guestsCanSeeOtherGuests;
      return api.patch(`/scheduler/me/calendar-events/${initial!.id}`, {
        accountId, calendarId, ...trimmed, ...when,
        ...(allDay !== initialAllDay ? { convertAllDay: true } : {}),
        ...(!same(now.remDefault, was.remDefault) || !same(now.reminders, was.reminders) ? { reminders } : {}),
        ...(now.colorId !== was.colorId ? { colorId: now.colorId } : {}),
        ...(now.visibility !== was.visibility ? { visibility } : {}),
        ...(now.transparency !== was.transparency ? { transparency } : {}),
        ...(guestsChanged ? { attendees } : {}),
        ...(permsChanged ? guestPerms : {}),
        ...(guestsChanged || permsChanged ? { sendUpdates: notifyGuests ? "all" : "none" } : {}),
        ...(withMeet ? { addMeet: true } : {}),
      });
    },
    onSuccess: onSaved,
    onError: (e) => setError(e instanceof ApiError ? e.message : "保存に失敗しました"),
  });

  const remove = useMutation({
    mutationFn: () =>
      api.delete(`/scheduler/me/calendar-events/${initial!.id}?calendarId=${encodeURIComponent(initial!.calendarId)}${initial!.accountId ? `&accountId=${encodeURIComponent(initial!.accountId)}` : ""}`),
    onSuccess: onSaved,
    onError: (e) => setError(e instanceof ApiError ? e.message : "削除に失敗しました"),
  });

  function handleSave() {
    setError("");
    if (!summary.trim()) { setError("タイトルを入力してください"); return; }
    if (!calendarId) { setError("カレンダーを選択してください"); return; }
    if (allDay) {
      if (endDate < startDate) { setError("終了日は開始日以降にしてください"); return; }
    } else {
      const startMs = new Date(`${startDate}T${startTime}:00+09:00`).getTime();
      const endMs = new Date(`${endDate}T${endTime}:00+09:00`).getTime();
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) { setError("日付と時刻を入力してください"); return; }
      if (endMs <= startMs) { setError("終了日時は開始日時より後にしてください"); return; }
    }
    const remError = remDefault ? null : validateReminderRows(remRows);
    if (remError) { setError(remError); return; }
    if (!isEdit) {
      const recError = validateRecurrence(recurrence, startDate);
      if (recError) { setError(recError); return; }
    }
    save.mutate();
  }

  function toggleAllDay(on: boolean) {
    setAllDay(on);
    // 終日の予定を時間指定に変えるとき、時刻が入っていないと困るので、9時〜10時を入れておく
    if (!on && initialAllDay) { setStartTime("09:00"); setEndTime("10:00"); }
  }

  const busy = save.isPending || remove.isPending;
  const hasMeet = !!initial?.meetUrl;
  const remSummary = remDefault ? "標準の通知" : remRows.length === 0 ? "なし" : `${remRows.length}件`;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={onClose}>
      <div className="card-paper p-5 w-full max-w-lg rounded-3xl max-h-[92dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label={isEdit ? "自分の予定を編集" : "自分の予定を追加"}>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-base font-semibold flex items-center gap-1.5" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            <CalendarClock size={18} />
            {isEdit ? "自分の予定を編集" : "自分の予定を追加"}
          </h2>
          <button onClick={onClose} className="p-1 rounded-lg" style={{ color: "var(--color-ink-400)" }} aria-label="閉じる">
            <X size={18} />
          </button>
        </div>
        <p className="text-xs mb-4" style={{ color: "var(--color-ink-500)" }}>
          あなた自身のGoogleカレンダーの予定です。ここでの変更はそのままGoogleカレンダーに反映されます。
        </p>
        {isRecurringInstance && (
          <p className="text-xs mb-3 px-3 py-2 rounded-xl" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
            🔁 これは、くり返しの予定の「この1回分」です。ここでの変更は、この回だけに反映されます。
          </p>
        )}

        <div className="space-y-3">
          {calendars.length > 1 && (
            <div>
              <label className={labelClass} style={labelStyle}>カレンダー</label>
              <select
                value={calendarKey}
                onChange={(e) => setCalendarKey(e.target.value)}
                disabled={isEdit}
                className={`${inputClass} disabled:opacity-60`}
                style={inputStyle}
              >
                {calendars.map((cal) => (
                  <option key={optionKey(cal.accountId, cal.id)} value={optionKey(cal.accountId, cal.id)}>
                    {cal.summary}{cal.accountEmail && new Set(calendars.map((x) => x.accountId)).size > 1 ? `（${cal.accountEmail}）` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className={labelClass} style={labelStyle}>タイトル</label>
            <input type="text" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="例: 社内定例" className={inputClass} style={inputStyle} />
          </div>

          <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-800)" }}>
            <input type="checkbox" checked={allDay} onChange={(e) => toggleAllDay(e.target.checked)} />
            終日（時刻を決めない予定）
          </label>

          <div>
            <label className={labelClass} style={labelStyle}>開始{allDay && "日"}</label>
            <div className={allDay ? "" : "grid grid-cols-2 gap-2"}>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} style={inputStyle} />
              {!allDay && <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputClass} style={inputStyle} />}
            </div>
          </div>

          <div>
            <label className={labelClass} style={labelStyle}>終了{allDay && "日"}</label>
            <div className={allDay ? "" : "grid grid-cols-2 gap-2"}>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} style={inputStyle} />
              {!allDay && <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={inputClass} style={inputStyle} />}
            </div>
          </div>

          {!isEdit && (
            <div>
              <label className={labelClass} style={labelStyle}>🔁 くり返し</label>
              <RecurrenceEditor form={recurrence} setForm={setRecurrence} startDate={startDate} />
            </div>
          )}

          <div>
            <label className={labelClass} style={labelStyle}>場所（任意）</label>
            <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="例: 会議室A" className={inputClass} style={inputStyle} />
          </div>

          {/* ビデオ会議（Google Meet） */}
          <div>
            <label className={labelClass} style={labelStyle}>📹 ビデオ会議</label>
            {hasMeet ? (
              <p className="text-sm break-all" style={{ color: "var(--color-ink-700)" }}>
                <a href={initial!.meetUrl!} target="_blank" rel="noreferrer" className="underline" style={{ color: "var(--color-brand)" }}>{initial!.meetUrl}</a>
              </p>
            ) : (
              <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-800)" }}>
                <input type="checkbox" checked={withMeet} onChange={(e) => setWithMeet(e.target.checked)} />
                Google Meet のビデオ会議のURLを発行する
              </label>
            )}
          </div>

          <Section icon="🔔" title="通知" hint={remSummary} defaultOpen>
            <ReminderEditor useDefault={remDefault} setUseDefault={setRemDefault} rows={remRows} setRows={setRemRows} />
          </Section>

          <Section icon="👥" title="ゲスト" hint={attendees.length > 0 ? `${attendees.length}人` : "なし"} defaultOpen={attendees.length > 0}>
            <GuestEditor attendees={attendees} setAttendees={setAttendees} canEdit={canEditGuests} />
            {canEditGuests && (
              <>
                <label className="flex items-start gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-800)" }}>
                  <input type="checkbox" checked={notifyGuests} onChange={(e) => setNotifyGuests(e.target.checked)} className="mt-1" />
                  <span>ゲストに、Googleからメールでお知らせする<span className="block text-[11px]" style={{ color: "var(--color-ink-500)" }}>招待や、日時の変更が、ゲストのメールに届きます。</span></span>
                </label>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium" style={labelStyle}>ゲストができること</p>
                  {([
                    ["予定を変更する", guestsCanModify, setGuestsCanModify],
                    ["ほかの人を招待する", guestsCanInviteOthers, setGuestsCanInviteOthers],
                    ["ゲストの一覧を見る", guestsCanSeeOtherGuests, setGuestsCanSeeOtherGuests],
                  ] as const).map(([label, value, setter]) => (
                    <label key={label} className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-800)" }}>
                      <input type="checkbox" checked={value} onChange={(e) => setter(e.target.checked)} />
                      {label}
                    </label>
                  ))}
                </div>
              </>
            )}
          </Section>

          <Section icon="🎨" title="色・公開設定・予定の状態" hint={colorId || visibility !== "default" || transparency !== "opaque" ? "変更あり" : undefined}>
            <div>
              <label className={labelClass} style={labelStyle}>予定の色</label>
              <ColorPicker value={colorId} onChange={setColorId} />
            </div>
            <div>
              <label className={labelClass} style={labelStyle}>公開設定</label>
              <select value={visibility} onChange={(e) => setVisibility(e.target.value as EventVisibility)} className={inputClass} style={inputStyle}>
                <option value="default">カレンダーの標準の設定</option>
                <option value="public">公開（カレンダーを見られる人に、内容も見える）</option>
                <option value="private">非公開（自分だけに、内容が見える）</option>
              </select>
            </div>
            <div>
              <label className={labelClass} style={labelStyle}>予定の状態</label>
              <div className="space-y-1.5">
                <label className="flex items-start gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-800)" }}>
                  <input type="radio" name="transparency" checked={transparency === "opaque"} onChange={() => setTransparency("opaque")} className="mt-1" />
                  <span>予定あり<span className="block text-[11px]" style={{ color: "var(--color-ink-500)" }}>この時間は埋まっているものとして扱います。</span></span>
                </label>
                <label className="flex items-start gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-800)" }}>
                  <input type="radio" name="transparency" checked={transparency === "transparent"} onChange={() => setTransparency("transparent")} className="mt-1" />
                  <span>予定なし<span className="block text-[11px]" style={{ color: "var(--color-ink-500)" }}>予定は表示しますが、この時間は空きとして扱います（1to1の予約などを受け付けられます）。</span></span>
                </label>
              </div>
            </div>
          </Section>

          <div>
            <label className={labelClass} style={labelStyle}>メモ（任意）</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="補足事項があれば入力"
              className={`${inputClass} resize-none`} style={inputStyle} />
          </div>

          {error && (
            <p role="alert" className="text-sm text-center px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
              {error}
            </p>
          )}

          <div className="flex gap-2">
            {isEdit && (
              <button
                onClick={() => { setError(""); if (confirm("この予定を削除しますか？")) remove.mutate(); }}
                disabled={busy}
                className="p-3 rounded-2xl disabled:opacity-50"
                style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}
                aria-label="削除"
              >
                {remove.isPending ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
              </button>
            )}
            <button
              onClick={handleSave}
              disabled={busy}
              className="flex-1 py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ background: "var(--color-brand)" }}
            >
              {save.isPending ? <Loader2 size={16} className="animate-spin" /> : <CalendarClock size={16} />}
              保存する
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
