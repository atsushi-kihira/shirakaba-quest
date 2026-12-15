// =============================================================
// 管理者向け アドバイス観点（MTLR・トレーニングレポートで出すアドバイスの元になる、編集できる知見）
// 「メンバートラフィックライトレポート」と「トレーニングレポート」のルートの下に、それぞれ取り付ける。
//   GET    …/advice-viewpoints          — 観点の一覧（無効のもの・運営だけに見せるものも含む）
//   POST   …/advice-viewpoints          — 観点を追加
//   PUT    …/advice-viewpoints/order    — 並び順を保存（ids: 上から並べたい順のID）
//   POST   …/advice-viewpoints/import   — Excelから取り込み（items: 行の内容、deleteMissing: ファイルにないものを削除、dryRun: 確認だけ）
//   PATCH  …/advice-viewpoints/:id      — 観点を変更（全項目を送る）
//   DELETE …/advice-viewpoints/:id      — 観点を削除
// =============================================================
import { Hono } from "hono";
import { createDb } from "../../db/index.ts";
import {
  createViewpoint, deleteViewpoint, importViewpoints, listViewpointsForAdmin, reorderViewpoints, updateViewpoint, validateViewpointInput,
} from "../../services/advice-viewpoints.ts";
import type { AdviceDomain } from "@shared/advice-viewpoints";
import type { Env, Variables } from "../../types.ts";

const err = (code: string, message: string) => ({ error: { code, message } });

export function adviceViewpointRoutes(domain: AdviceDomain) {
  const app = new Hono<{ Bindings: Env; Variables: Variables }>();

  app.get("/", async (c) => {
    const db = createDb(c.env.DB);
    return c.json({ data: await listViewpointsForAdmin(db, domain) });
  });

  app.post("/", async (c) => {
    const db = createDb(c.env.DB);
    const checked = validateViewpointInput(domain, await c.req.json().catch(() => null));
    if (!checked.ok) return c.json(err("invalid", checked.message), 400);
    const created = await createViewpoint(db, domain, checked.value);
    if (created === "too_many") return c.json(err("too_many", "観点が多くなりすぎました。使わないものを削除してから、追加してください"), 400);
    return c.json({ data: created }, 201);
  });

  app.post("/import", async (c) => {
    const db = createDb(c.env.DB);
    const body = (await c.req.json().catch(() => null)) as { items?: unknown; deleteMissing?: unknown; dryRun?: unknown } | null;
    const result = await importViewpoints(db, domain, body?.items, body?.deleteMissing === true, body?.dryRun === true);
    if (!result.ok) return c.json({ error: { code: "invalid", message: result.errors.slice(0, 10).join("\n") + (result.errors.length > 10 ? `\n…ほか${result.errors.length - 10}件` : ""), details: result.errors } }, 400);
    return c.json({ data: result.summary });
  });

  app.put("/order", async (c) => {
    const db = createDb(c.env.DB);
    const body = (await c.req.json().catch(() => null)) as { ids?: unknown } | null;
    const ids = Array.isArray(body?.ids) && body!.ids.every((i) => typeof i === "string") ? (body!.ids as string[]) : null;
    if (!ids) return c.json(err("invalid", "並び順を保存できませんでした。画面を開き直してください"), 400);
    if (!(await reorderViewpoints(db, domain, ids))) return c.json(err("stale", "ほかの人が観点を変更したようです。画面を開き直してから、もう一度並べ替えてください"), 409);
    return c.json({ data: { ok: true } });
  });

  app.patch("/:id", async (c) => {
    const db = createDb(c.env.DB);
    const checked = validateViewpointInput(domain, await c.req.json().catch(() => null));
    if (!checked.ok) return c.json(err("invalid", checked.message), 400);
    const updated = await updateViewpoint(db, domain, c.req.param("id"), checked.value);
    if (!updated) return c.json(err("not_found", "この観点は見つかりませんでした。すでに削除された可能性があります"), 404);
    return c.json({ data: updated });
  });

  app.delete("/:id", async (c) => {
    const db = createDb(c.env.DB);
    if (!(await deleteViewpoint(db, domain, c.req.param("id")))) return c.json(err("not_found", "この観点は見つかりませんでした。すでに削除された可能性があります"), 404);
    return c.json({ data: { ok: true } });
  });

  return app;
}
