// =============================================================
// Google連携・Zoom連携のご案内ダイアログ
//   ・require モード: 日程調整などの操作の途中で、連携が必要なときに出す（連携できたら「続ける」で元の操作へ戻る）
//   ・setup モード:   承認後に初めて開いたときなどに、連携をおすすめする（使わないものは「使わない」で記録でき、以後は自動で案内しない）
// 許可画面は別ウィンドウで開くので、入力の途中の画面はそのまま残る。
// =============================================================
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, CheckCircle2, ExternalLink, Loader2, Video } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { GOOGLE_STATUS_KEY, ZOOM_STATUS_KEY, useIntegrationStatus } from "@/hooks/use-integration-status";
import { INTEGRATION_DONE_STORAGE_KEY, openIntegrationOAuth, type IntegrationTool } from "@/lib/integration-oauth";

export type IntegrationNeed = "any" | "google" | "zoom";

export type IntegrationGuideProps =
  | {
      mode: "require";
      need: IntegrationNeed;
      /** なぜ連携が必要か（この操作でどう困るか） */
      reason: string;
      /** true: 連携しないままでも先へ進める選択肢を出す */
      allowContinue?: boolean;
      /** true: 「連携せずに進める」を選んだら、連携していないツールを「使わない」として記録する（以後、自動の案内を出さない） */
      rememberSkip?: boolean;
      /** true = 続ける（連携できた、または連携せずに進める） ／ false = やめる */
      onResult: (proceed: boolean) => void;
    }
  | { mode: "setup"; onClose: () => void };

const TOOL_INFO: Record<IntegrationTool, { icon: typeof CalendarDays; title: string; benefits: string[] }> = {
  google: {
    icon: CalendarDays,
    title: "Googleカレンダー（Google Meet）",
    benefits: ["予定が空いているか、自動で確認できます", "決まった日時が、Googleカレンダーに自動で入ります", "Google Meetの会議URLが自動で作られます"],
  },
  zoom: {
    icon: Video,
    title: "Zoom",
    benefits: ["日時が決まったときに、ZoomのURLが自動で作られます", "URLを自分で作って貼る手間がなくなります"],
  },
};

function ToolRow({
  tool, connected, skipped, waiting, showSkip, onConnect, onSkip, busy,
}: {
  tool: IntegrationTool;
  connected: boolean;
  skipped: boolean;
  waiting: boolean;
  showSkip: boolean;
  onConnect: () => void;
  onSkip: () => void;
  busy: boolean;
}) {
  const info = TOOL_INFO[tool];
  const Icon = info.icon;
  return (
    <div className="rounded-2xl p-3" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
      <div className="flex items-center gap-2 mb-1.5">
        <Icon size={16} style={{ color: "var(--color-brand)" }} />
        <p className="text-sm font-semibold flex-1" style={{ color: "var(--color-ink-800)" }}>{info.title}</p>
        {connected && (
          <span className="flex items-center gap-1 text-xs font-medium" style={{ color: "var(--color-emerald-600, #5A8C5C)" }}>
            <CheckCircle2 size={14} /> 連携済み
          </span>
        )}
      </div>
      {!connected && (
        <>
          <ul className="text-xs space-y-0.5 mb-2.5" style={{ color: "var(--color-ink-600)" }}>
            {info.benefits.map((b) => <li key={b}>・{b}</li>)}
          </ul>
          <div className="flex gap-2">
            <button type="button" onClick={onConnect} disabled={busy}
              className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-60"
              style={{ background: "var(--color-brand)" }}>
              {waiting ? <Loader2 size={14} className="animate-spin" /> : <ExternalLink size={14} />}
              {waiting ? "許可をお待ちしています（もう一度ひらく）" : `${tool === "google" ? "Google" : "Zoom"}と連携する`}
            </button>
            {showSkip && !skipped && (
              <button type="button" onClick={onSkip} disabled={busy}
                className="px-3 py-2.5 rounded-xl text-xs font-medium disabled:opacity-60"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                使わない
              </button>
            )}
          </div>
          {skipped && <p className="text-[11px] mt-1.5" style={{ color: "var(--color-ink-400)" }}>「使わない」に設定しています（連携すると、この設定は解除されます）</p>}
        </>
      )}
    </div>
  );
}

export function IntegrationGuideDialog(props: IntegrationGuideProps) {
  const qc = useQueryClient();
  const [waiting, setWaiting] = useState<IntegrationTool | null>(null);
  const [error, setError] = useState("");
  // 許可画面で連携している最中は、短い間隔で状態を確かめ直す
  const status = useIntegrationStatus({ refetchInterval: waiting ? 2000 : false });

  // 許可画面（別ウィンドウ）で連携が終わったこと・この画面に戻ってきたことを受けて、状態を確かめ直す
  useEffect(() => {
    const refresh = () => {
      qc.invalidateQueries({ queryKey: GOOGLE_STATUS_KEY });
      qc.invalidateQueries({ queryKey: ZOOM_STATUS_KEY });
    };
    const onStorage = (e: StorageEvent) => { if (e.key === INTEGRATION_DONE_STORAGE_KEY) refresh(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("focus", refresh); };
  }, [qc]);

  const skip = useMutation({
    mutationFn: (tool: IntegrationTool) => api.post(`/scheduler/oauth/${tool}/skip`, { skipped: true }),
    onSuccess: (_d, tool) => qc.invalidateQueries({ queryKey: tool === "google" ? GOOGLE_STATUS_KEY : ZOOM_STATUS_KEY }),
    onError: (e) => setError(e instanceof ApiError ? e.message : "うまく保存できませんでした。もう一度お試しください。"),
  });

  async function connect(tool: IntegrationTool) {
    setError("");
    setWaiting(tool);
    try {
      const how = await openIntegrationOAuth(tool);
      if (how === "redirect") return;
    } catch (e) {
      setWaiting(null);
      setError(e instanceof ApiError ? e.message : "連携の画面を開けませんでした。もう一度お試しください。");
    }
  }

  const rows: { tool: IntegrationTool; connected: boolean; skipped: boolean }[] = [
    { tool: "google", connected: status.googleConnected, skipped: status.googleSkipped },
    { tool: "zoom", connected: status.zoomConnected, skipped: status.zoomSkipped },
  ];

  async function continueWithoutConnecting() {
    if (props.mode !== "require") return;
    if (props.rememberSkip) {
      const targets = rows.filter((r) => !r.connected && !r.skipped).map((r) => r.tool);
      await Promise.allSettled(targets.map((t) => skip.mutateAsync(t)));
    }
    props.onResult(true);
  }

  const isRequire = props.mode === "require";
  const need: IntegrationNeed = isRequire ? props.need : "any";
  const visibleRows = isRequire ? rows.filter((r) => need === "any" || r.tool === need) : rows;
  const satisfied = isRequire
    ? need === "any" ? status.googleConnected || status.zoomConnected : need === "google" ? status.googleConnected : status.zoomConnected
    : false;
  const allResolved = rows.every((r) => r.connected || r.skipped);

  const title = !isRequire
    ? "🔗 Google・Zoomと連携しましょう"
    : need === "google" ? "🔗 Googleカレンダーとの連携が必要です"
    : need === "zoom" ? "🔗 Zoomとの連携が必要です"
    : "🔗 会議ツールとの連携が必要です";

  // 画面の一番上（body直下）に出す。呼び出し元がボタンの中などにあっても、押したことが元のボタンに伝わらないようにする
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.45)" }}
      onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="card-paper p-5 w-full max-w-md rounded-3xl max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true" aria-label={title}>
        <h3 className="text-base font-bold mb-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{title}</h3>
        {isRequire ? (
          <p className="text-sm mb-3" style={{ color: "var(--color-ink-700)" }}>{props.reason}</p>
        ) : (
          <div className="text-sm mb-3 space-y-1.5" style={{ color: "var(--color-ink-700)" }}>
            <p>日程の調整や会議のURL作りを、自動でらくにするための設定です。1to1やミーティングの日時が決まったときに、予定の登録やZoom・Meetの会議URLの発行まで、自動で行えます。</p>
            <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
              どちらか片方だけでも大丈夫です。使わないほうは「使わない」を選ぶと、今後その案内は出ません。あとからマイページの「カレンダー/会議ツール設定 → 外部サービス連携」で、いつでも連携できます。
            </p>
          </div>
        )}

        <div className="space-y-2.5">
          {visibleRows.map((r) => (
            <ToolRow key={r.tool} tool={r.tool} connected={r.connected} skipped={r.skipped}
              waiting={waiting === r.tool && !r.connected}
              showSkip={!isRequire}
              onConnect={() => connect(r.tool)}
              onSkip={() => skip.mutate(r.tool)}
              busy={skip.isPending} />
          ))}
        </div>

        {isRequire && (
          <p className="text-[11px] mt-2.5" style={{ color: "var(--color-ink-400)" }}>
            連携の画面は別のウィンドウで開きます。許可が終わったら、このページに戻ってください（入力した内容はそのまま残っています）。
          </p>
        )}
        {error && <p className="text-xs mt-3 px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>{error}</p>}

        <div className="flex flex-col gap-2 mt-4">
          {isRequire ? (
            <>
              {satisfied && (
                <button type="button" onClick={() => props.onResult(true)}
                  className="w-full py-3 rounded-2xl text-sm font-bold text-white" style={{ background: "var(--color-brand)" }}>
                  ✅ 連携できました。このまま続ける
                </button>
              )}
              {!satisfied && props.allowContinue && (
                <button type="button" onClick={continueWithoutConnecting} disabled={skip.isPending}
                  className="w-full py-2.5 rounded-2xl text-sm font-medium disabled:opacity-60" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
                  連携せずに進める{props.rememberSkip && "（今後この案内は出しません）"}
                </button>
              )}
              <button type="button" onClick={() => props.onResult(false)}
                className="w-full py-2.5 rounded-2xl text-sm font-medium" style={{ background: satisfied ? "transparent" : "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                {satisfied ? "やめる" : "やめて戻る"}
              </button>
            </>
          ) : (
            <button type="button" onClick={props.onClose}
              className="w-full py-3 rounded-2xl text-sm font-semibold"
              style={allResolved ? { background: "var(--color-brand)", color: "white" } : { background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
              {allResolved ? "とじる" : "あとで"}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
