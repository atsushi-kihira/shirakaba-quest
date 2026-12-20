// =============================================================
// 「連携が必要な操作」の前に呼ぶ、Google連携・Zoom連携のご案内
//
//   const guide = useIntegrationGuide();
//   if (!(await guide.require({ need: "any", reason: "…" }))) return;   // 連携済みなら、すぐ true が返る
//   …（続きの操作）
//   return <>…{guide.dialog}</>;                                         // 画面のどこかに置く
//
//   need: "any" = GoogleかZoomのどちらか ／ "google" ／ "zoom"
//   respectSkip: true なら、「使わない」と選んで記録してある連携については、案内を出さずにそのまま進める
//                （自動で出る案内用。ボタンを押したなど、本人が明示した操作では使わない）。
//                allowContinue と一緒に使うと、「連携せずに進める」を選んだとき、未連携のツールを「使わない」として記録する
// =============================================================
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { IntegrationGuideDialog, type IntegrationNeed } from "@/components/integration-guide-dialog";
import { GOOGLE_STATUS_KEY, ZOOM_STATUS_KEY, fetchGoogleStatus, fetchZoomStatus } from "@/hooks/use-integration-status";

export type RequireOptions = {
  need: IntegrationNeed;
  reason: string;
  allowContinue?: boolean;
  respectSkip?: boolean;
};

type Pending = RequireOptions;

export function useIntegrationGuide(): {
  /** 連携が済んでいる（または続けてよい）なら true。足りなければ案内を出し、結果を待つ */
  require: (opts: RequireOptions) => Promise<boolean>;
  dialog: ReactNode;
} {
  const qc = useQueryClient();
  const [pending, setPending] = useState<Pending | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const require = useCallback(async (opts: RequireOptions): Promise<boolean> => {
    const [g, z] = await Promise.all([
      qc.fetchQuery({ queryKey: GOOGLE_STATUS_KEY, queryFn: fetchGoogleStatus, staleTime: 0 }),
      qc.fetchQuery({ queryKey: ZOOM_STATUS_KEY, queryFn: fetchZoomStatus, staleTime: 0 }),
    ]);
    const google = g.data.connected;
    const zoom = z.data.connected;
    const satisfied = opts.need === "any" ? google || zoom : opts.need === "google" ? google : zoom;
    if (satisfied) return true;
    if (opts.respectSkip) {
      const googleSkipped = g.data.setupSkipped ?? false;
      const zoomSkipped = z.data.setupSkipped ?? false;
      const skipped = opts.need === "any" ? googleSkipped && zoomSkipped : opts.need === "google" ? googleSkipped : zoomSkipped;
      if (skipped) return true;
    }
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setPending(opts);
    });
  }, [qc]);

  const finish = useCallback((ok: boolean) => {
    setPending(null);
    resolver.current?.(ok);
    resolver.current = null;
  }, []);

  const dialog = pending
    ? <IntegrationGuideDialog mode="require" need={pending.need} reason={pending.reason} allowContinue={pending.allowContinue} rememberSkip={pending.respectSkip && pending.allowContinue} onResult={finish} />
    : null;

  return { require, dialog };
}
