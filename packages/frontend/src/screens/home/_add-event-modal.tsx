// =============================================================
// ホームのカレンダーから「予定を追加」するときの、種類の選択
//   日時を決めてから（カレンダーで日付や時間の枠を選んでいれば、その日時が入った状態で開く）、何の予定を作るかを選ぶ。
//   ・自分のGoogleカレンダー … この日時で、そのまま予定を入れる
//   ・1to1・ミーティング・定例会・お繋ぎ … 日程はまだ決まっていないので、この日時は「候補の1つ」として、作成画面に入れておく
// =============================================================
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useIntegrationGuide } from "@/hooks/use-integration-guide";
import { X } from "lucide-react";
import { useSettings } from "@/hooks/use-settings";
import { useAuthStore, isApprovedMember } from "@/stores/auth-store";
import { prefillLabel, prefillQuery, type PrefillDateTime } from "@/lib/calendar-prefill";

type Props = {
  initial: PrefillDateTime;
  googleConnected: boolean;
  /** Googleカレンダーの一覧の読み込み状況（読み込み中・読み込めなかったときは、選べない） */
  googleState: "loading" | "error" | "ready";
  onGoogle: (value: PrefillDateTime) => void;
  onClose: () => void;
};

type Option = {
  key: string;
  emoji: string;
  title: string;
  desc: string;
  /** 承認前のメンバーは使えない */
  needsApproval: boolean;
  /** 日程が確定する（Googleカレンダー）か、候補の1つとして渡すか */
  go: () => void;
};

export function AddEventModal({ initial, googleConnected, googleState, onGoogle, onClose }: Props) {
  const navigate = useNavigate();
  const guide = useIntegrationGuide();
  const { termExternalGuest } = useSettings();
  const approved = isApprovedMember(useAuthStore((s) => s.user));
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time);
  const value: PrefillDateTime = { date, time, durationMin: initial.durationMin };
  const q = valid ? `?${prefillQuery(value)}` : "";

  const options: Option[] = [
    {
      key: "oneonone-member", emoji: "🤝", title: "メンバーと1to1", needsApproval: true,
      desc: "相手を選んで、1to1を申し込みます。この日時は、候補の1つとして入れておきます。",
      go: () => navigate(`/meetings/one-on-one${q}`),
    },
    {
      key: "oneonone-guest", emoji: "🙋", title: `${termExternalGuest}と1to1`, needsApproval: false,
      desc: `メンバー以外の方に、1to1の案内を送ります。この日時は、候補の1つとして入れておきます。`,
      go: () => navigate(`/meetings/one-on-one?mode=guest&${valid ? prefillQuery(value) : ""}`),
    },
    {
      key: "meeting", emoji: "📅", title: "ミーティングを開く（複数人）", needsApproval: true,
      desc: "参加してほしい人を選んで、ミーティングを作ります。この日時は、候補の1つとして入れておきます。",
      go: () => navigate(`/meetings/new${q}`),
    },
    {
      key: "series", emoji: "🔁", title: "定例会を主催する", needsApproval: true,
      desc: "くり返し開く会を作ります。この日時の曜日と時間を、候補の1つとして入れておきます。",
      go: () => navigate(`/meetings/series/new${q}`),
    },
    {
      key: "otsunagi", emoji: "🔗", title: `メンバーと${termExternalGuest}をお繋ぎする`, needsApproval: true,
      desc: "メンバーに、外部の方をご紹介します。日程はお繋ぎ先のメンバーが決めるので、この日時は、ひとこと欄に添えておきます。",
      go: () => navigate(`/otsunagi/new${q}`),
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={onClose}>
      <div className="card-paper p-5 w-full max-w-md rounded-3xl max-h-[90dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="予定を追加する">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>＋ 予定を追加する</h2>
          <button type="button" onClick={onClose} className="p-1 rounded-lg" style={{ color: "var(--color-ink-400)" }} aria-label="閉じる">
            <X size={18} />
          </button>
        </div>

        <div className="mb-4 mt-2">
          <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>日時</label>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border"
              style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border"
              style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
          </div>
          {valid && <p className="text-[11px] mt-1" style={{ color: "var(--color-ink-500)" }}>{prefillLabel(value)} から{initial.durationMin ? `（${initial.durationMin}分間）` : ""}</p>}
        </div>

        <p className="text-xs font-semibold mb-2" style={{ color: "var(--color-ink-700)" }}>何の予定ですか？</p>
        <div className="space-y-2">
          {/* 自分のGoogleカレンダー（日程が決まっている、自分だけの予定） */}
          {googleConnected ? (
            <button type="button" disabled={!valid || googleState !== "ready"} onClick={() => onGoogle(value)}
              className="w-full text-left rounded-2xl px-3.5 py-3 flex items-start gap-3 transition active:opacity-80 disabled:opacity-50"
              style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
              <span className="text-xl leading-none mt-0.5">🗓️</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>自分のGoogleカレンダーに予定を入れる</span>
                <span className="block text-[11px] mt-0.5" style={{ color: "var(--color-ink-500)" }}>
                  {googleState === "loading" ? "カレンダーを読み込んでいます…"
                    : googleState === "error" ? "Googleカレンダーの情報を読み込めませんでした。少し待ってから、もう一度お試しください。"
                    : "あなただけの予定です。この日時で、そのまま入ります。"}
                </span>
              </span>
            </button>
          ) : (
            <button type="button" onClick={() => void guide.require({ need: "google", reason: "自分のGoogleカレンダーに予定を入れるには、Googleカレンダーとの連携が必要です。" })}
              className="w-full text-left rounded-2xl px-3.5 py-3 flex items-start gap-3" style={{ background: "var(--color-paper-100)", border: "1px dashed var(--color-paper-300)", opacity: 0.85 }}>
              <span className="text-xl leading-none mt-0.5">🗓️</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium" style={{ color: "var(--color-ink-600)" }}>自分のGoogleカレンダーに予定を入れる</span>
                <span className="block text-[11px] mt-0.5" style={{ color: "var(--color-ink-500)" }}>
                  Googleカレンダーとつなぐと使えます。
                  <span className="font-medium underline ml-1" style={{ color: "var(--color-brand)" }}>つなぐ →</span>
                </span>
              </span>
            </button>
          )}

          <p className="text-[11px] pt-1" style={{ color: "var(--color-ink-500)" }}>
            ここから下は、日程が決まっていなくても大丈夫です。選んだ日時は「候補の1つ」として入ります（あとで増やしたり、変えたりできます）。
          </p>

          {options.map((o) => {
            const blocked = o.needsApproval && !approved;
            return (
              <button key={o.key} type="button" disabled={!valid || blocked} onClick={o.go}
                className="w-full text-left rounded-2xl px-3.5 py-3 flex items-start gap-3 transition active:opacity-80 disabled:opacity-50"
                style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
                <span className="text-xl leading-none mt-0.5">{o.emoji}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>{o.title}</span>
                  <span className="block text-[11px] mt-0.5" style={{ color: "var(--color-ink-500)" }}>
                    {blocked ? "メンバーとして承認されると、使えるようになります。" : o.desc}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {guide.dialog}
    </div>
  );
}
