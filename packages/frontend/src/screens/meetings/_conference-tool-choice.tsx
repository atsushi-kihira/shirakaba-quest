// =============================================================
// 1to1の日時を決めるときの「会議ツール」の選択
// =============================================================
import type { ConferenceChoice } from "@/lib/oneonone-slot";

export function ConferenceToolChoice({ value, onChange, url, onUrlChange, google, zoom, onConnect }: {
  value: ConferenceChoice;
  onChange: (value: ConferenceChoice) => void;
  url: string;
  onUrlChange: (url: string) => void;
  google: boolean;
  zoom: boolean;
  /** 未連携のツールを選んだときに連携をご案内する。指定がなければ、使えないツールは出さない */
  onConnect?: (tool: "google" | "zoom") => void;
}) {
  const options: { key: ConferenceChoice; label: string; show: boolean; connect?: "google" | "zoom" }[] = [
    { key: "google_meet", label: "📅 Google Meet", show: google || !!onConnect, connect: google ? undefined : "google" },
    { key: "zoom", label: "🎥 Zoom", show: zoom || !!onConnect, connect: zoom ? undefined : "zoom" },
    { key: "manual", label: "✏️ 会議URLを手入力する", show: true },
    { key: "none", label: "💬 会議URLなし（対面、または別途連絡）", show: true },
  ];
  return (
    <fieldset>
      <legend className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-600)" }}>会議ツール</legend>
      <div className="space-y-1.5">
        {options.filter((o) => o.show).map((o) => (
          <label key={o.key} className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: o.connect ? "var(--color-ink-500)" : "var(--color-ink-700)" }}>
            <input type="radio" name="conference-choice" checked={value === o.key} onChange={() => (o.connect ? onConnect?.(o.connect) : onChange(o.key))} />
            {o.label}{o.connect && "（未連携・選ぶと連携できます）"}
          </label>
        ))}
      </div>
      {value === "manual" && (
        <input
          type="text"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          placeholder="https://zoom.us/j/..."
          aria-label="会議URL"
          className="w-full mt-2 px-3 py-2.5 rounded-xl text-sm outline-none border"
          style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
        />
      )}
    </fieldset>
  );
}
