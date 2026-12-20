// =============================================================
// 「日程が決まっている」ときの、日付・開始時刻の入力に添える「カレンダーから選ぶ」
//   自分のGoogleカレンダーの予定を見ながら、空いている時間をクリックして、日付と開始時刻を入れられる（候補日の入力と同じ画面）。
//   選べるのは1つだけ。選び直すと、前の選択は置き換わる。Googleと連携していないときは、「連携する →」を出して、その場で連携できるようにする。
// =============================================================
import { useState } from "react";
import { CalendarDays, Pencil } from "lucide-react";
import { MeetingCandidatePicker } from "./_meeting-candidate-picker";
import { IntegrationConnectLink } from "@/components/integration-connect-link";
import { addMinutesToTime } from "@/lib/meeting-time";

export function SingleSlotCalendarPicker({ connected, date, time, duration, onPick }: {
  connected: boolean;
  date: string;
  time: string;
  /** 所要時間（分）。クリックした開始時刻から、この長さの枠が選ばれる */
  duration: number;
  onPick: (date: string, time: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!connected) {
    return (
      <p className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>
        <CalendarDays size={11} className="inline -mt-0.5 mr-0.5" />
        自分のカレンダーを見ながら選べます
        <IntegrationConnectLink
          need="google"
          reason="Googleカレンダーと連携すると、自分の予定を見ながら、空いている時間をクリックして日時を選べます。"
          onConnected={() => setOpen(true)}
        />
      </p>
    );
  }
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full"
        style={{ background: open ? "var(--color-brand)" : "var(--color-paper-200)", color: open ? "white" : "var(--color-ink-600)" }}>
        {open ? <Pencil size={11} /> : <CalendarDays size={11} />}
        {open ? "カレンダーを閉じる" : "自分のカレンダーを見ながら選ぶ"}
      </button>
      {open && (
        <div className="mt-2 rounded-2xl p-2.5" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
          <p className="text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>
            自分の予定を見ながら、開始したい時刻をクリックしてください（上で選んだ所要時間の枠が確保されます）。選び直すと、日時が入れ替わります。
          </p>
          <MeetingCandidatePicker
            duration={duration}
            candidates={date && time ? [{ date, time, endTime: addMinutesToTime(time, duration) }] : []}
            onAdd={(d, start) => onPick(d, start)}
            onRemove={() => { /* 日時は1つだけなので、外さずに、選び直してもらう */ }}
            maxReached={false}
          />
        </div>
      )}
    </div>
  );
}
