// =============================================================
// 定期実行（Cron Trigger）。判断や処理は、すべてバックエンドの内部用APIで行う。
//   ・毎時5分: 予定のリマインド通知（POST /api/internal/send-reminders。services/event-reminders.ts）
//   ・毎分  : 「私の羅針盤」の分析の依頼があれば実行（POST /api/internal/run-compass-jobs。services/compass-job.ts）
// =============================================================
type Env = {
  API_BASE_URL: string;
  REMINDER_CRON_SECRET: string;
};

/** wrangler.toml の crons と同じ文字列にすること */
const EVERY_MINUTE = "* * * * *";

async function callInternal(env: Env, name: string): Promise<void> {
  const res = await fetch(`${env.API_BASE_URL}/api/internal/${name}`, {
    method: "POST",
    headers: { "x-internal-task-secret": env.REMINDER_CRON_SECRET },
  });
  // 応答を最後まで読む（分析は数分かかることがあり、読み終えるまで接続を保つ）
  const text = await res.text();
  if (!res.ok) throw new Error(`${name} failed: HTTP ${res.status} ${text}`);
  console.log(`${name} ok: ${text.replace(/^\.+/, "")}`);
}

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(callInternal(env, controller.cron === EVERY_MINUTE ? "run-compass-jobs" : "send-reminders"));
  },
};
