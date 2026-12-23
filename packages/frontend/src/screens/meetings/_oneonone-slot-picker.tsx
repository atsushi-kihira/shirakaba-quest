// =============================================================
// 1to1の「二人の空いている時間を探す」
// 検索の条件（曜日・時間帯・期間・件数・自由記述）はミーティングの「AIで候補日を探す」と同じ。
// 見つかった日時の一覧から、1つを選ぶ。
// =============================================================
import { useState } from "react";
import { DurationSelect } from "@/components/duration-select";
import { useTimezone } from "@/hooks/use-timezone";
import { fmtDateTime, fmtTime } from "@/lib/date";
import { AiSlotSearchPanel } from "./_ai-slot-search-panel";
import type { SuggestedSlot } from "./_meeting-candidate-picker";

export function OneOnOneSlotPicker({ partnerId, partnerName, duration, onDurationChange, selected, onSelect }: {
  partnerId: string;
  partnerName: string;
  duration: number;
  onDurationChange: (minutes: number) => void;
  selected: SuggestedSlot | null;
  onSelect: (slot: SuggestedSlot | null) => void;
}) {
  const tz = useTimezone();
  const [slots, setSlots] = useState<SuggestedSlot[]>([]);
  // 所要時間を変えたら、前の結果は長さが合わなくなるので出さない
  const shown = slots
    .filter((s) => new Date(s.endUtc).getTime() - new Date(s.startUtc).getTime() === duration * 60_000)
    .sort((a, b) => a.startUtc.localeCompare(b.startUtc));

  return (
    <div className="space-y-3">
      <DurationSelect value={duration} onChange={(v) => { onSelect(null); onDurationChange(v); }} label="所要時間" />
      <AiSlotSearchPanel
        scope="selected"
        inviteeIds={[partnerId]}
        durationMinutes={duration}
        oneOnOne={{ partnerId, partnerName }}
        onResults={(found) => { setSlots(found); onSelect(null); }}
      />
      {shown.length > 0 && (
        <div className="space-y-1.5" role="radiogroup" aria-label="1to1の日時">
          {shown.map((s) => {
            const checked = selected?.startUtc === s.startUtc;
            return (
              <button
                key={s.startUtc}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => onSelect(s)}
                className="w-full text-left rounded-2xl px-3.5 py-2.5 transition"
                style={{
                  background: checked ? "rgba(90,140,92,0.12)" : "var(--color-paper-50)",
                  border: checked ? "1.5px solid var(--color-success)" : "1.5px solid var(--color-paper-300)",
                }}
              >
                <span className="block text-sm font-semibold" style={{ color: "var(--color-ink-800)" }}>
                  {checked ? "✅ " : ""}
                  {fmtDateTime(Math.floor(new Date(s.startUtc).getTime() / 1000), tz)}〜{fmtTime(Math.floor(new Date(s.endUtc).getTime() / 1000), tz)}
                </span>
                {s.reason && <span className="block text-[11px] mt-0.5" style={{ color: "var(--color-ink-500)" }}>{s.reason}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
