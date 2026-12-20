// =============================================================
// Google連携・Zoom連携の許可が終わったあとに開く画面（別ウィンドウ）
// 元の画面に「連携できた」ことを伝えて、このウィンドウを閉じる。閉じられないときは、閉じてもらうようご案内する。
// =============================================================
import { useEffect } from "react";
import { INTEGRATION_DONE_STORAGE_KEY } from "@/lib/integration-oauth";

const ERROR_MESSAGES: Record<string, string> = {
  no_refresh_token: "連携が完了しませんでした。もう一度連携の操作をして、アクセスを許可してください。",
  access_denied: "連携がキャンセルされました。必要になったときに、もう一度お試しください。",
  state_mismatch: "連携の有効期限が切れました。もう一度お試しください。",
};

export function IntegrationDoneScreen() {
  const params = new URLSearchParams(window.location.search);
  const connectedTool = params.get("google_connected") === "1" ? "Google" : params.get("zoom_connected") === "1" ? "Zoom" : null;
  const errorCode = params.get("google_error") ?? params.get("zoom_error");

  useEffect(() => {
    if (!connectedTool) return;
    // 元の画面へ知らせる（storageイベントは、ほかのウィンドウにだけ届く）
    try { localStorage.setItem(INTEGRATION_DONE_STORAGE_KEY, String(Date.now())); } catch { /* 保存できない環境では、元の画面が戻ってきたときに確かめる */ }
    const t = window.setTimeout(() => window.close(), 1200);
    return () => window.clearTimeout(t);
  }, [connectedTool]);

  return (
    <div className="min-h-screen flex items-center justify-center p-6" style={{ background: "var(--color-paper-50)" }}>
      <div className="card-paper p-6 w-full max-w-sm rounded-3xl text-center">
        {connectedTool ? (
          <>
            <p className="text-4xl mb-2">✅</p>
            <h1 className="text-lg font-bold mb-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{connectedTool}と連携できました</h1>
            <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>このウィンドウは自動で閉じます。閉じないときは、このウィンドウを閉じて、元の画面に戻ってください。</p>
          </>
        ) : (
          <>
            <p className="text-4xl mb-2">🙏</p>
            <h1 className="text-lg font-bold mb-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>連携できませんでした</h1>
            <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>
              {(errorCode && ERROR_MESSAGES[errorCode]) || "連携の途中でうまくいきませんでした。このウィンドウを閉じて、元の画面からもう一度お試しください。"}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
