// =============================================================
// Google連携・Zoom連携の「許可画面」を開くための共通の処理
// 入力の途中の画面を離れずに済むよう、許可画面は別のウィンドウ（スマホでは別のタブ）で開く。
// 許可が終わると /integration-done が開き、元の画面に「連携できた」ことが伝わる。
// （ウィンドウを開けない環境では、今の画面から許可画面へ移り、終わったらこの画面へ戻る）
// =============================================================
import { api } from "@/lib/api";

export type IntegrationTool = "google" | "zoom";

/** 許可が終わったあとに開く、アプリ内の画面 */
export const INTEGRATION_DONE_PATH = "/integration-done";
/** 許可が終わったことを、元の画面へ知らせるための保存先のキー */
export const INTEGRATION_DONE_STORAGE_KEY = "integration-connected-at";

export const INTEGRATION_LABEL: Record<IntegrationTool, string> = { google: "Google", zoom: "Zoom" };

/** 許可画面を開く。別ウィンドウで開けたら "window"、今の画面から移るなら "redirect"（この場合、続きはない） */
export async function openIntegrationOAuth(tool: IntegrationTool): Promise<"window" | "redirect"> {
  // ボタンを押した直後に開いておかないと、ブラウザにポップアップとして止められることがあるため、先に空のウィンドウを開く
  const win = window.open("", "_blank");
  const returnPath = win ? INTEGRATION_DONE_PATH : window.location.pathname;
  try {
    const res = await api.get<{ data: { authUrl: string } }>(`/scheduler/oauth/${tool}/start?return=${encodeURIComponent(returnPath)}`);
    if (win) {
      win.location.href = res.data.authUrl;
      return "window";
    }
    window.location.href = res.data.authUrl;
    return "redirect";
  } catch (e) {
    win?.close();
    throw e;
  }
}
