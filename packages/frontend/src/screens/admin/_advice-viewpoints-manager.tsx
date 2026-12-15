// =============================================================
// 管理画面「アドバイス観点」— MTLR・トレーニングレポートで出すアドバイスの元になる知見を、編集・追加・削除・並べ替えする
//
// 1つの観点 ＝ どんな人に（対象・条件・スコアの範囲）／何を伝えるか（見出し・本文）／本人にも見せるか（表示先）。
// 数字から決まる基本のアドバイスは、これまでどおり自動。ここは、チャプターの状況や経験に合わせて、運営が育てていく部分。
// =============================================================
import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { adminViewpointsKey, memberViewpointsKey, useAdviceViewpoints } from "@/hooks/use-advice-viewpoints";
import { LinkifiedText } from "@/components/linkified-text";
import { ViewpointFileTools } from "./_advice-viewpoints-file";
import {
  TARGET_LABEL, VIEWPOINT_KINDS, VIEWPOINT_LIMITS, VISIBILITY_LABEL, conditionsOf, renderTemplate, sampleVars, varsOf,
  type AdviceDomain, type AdviceViewpoint, type AdviceViewpointInput, type ConditionDef, type ViewpointKind, type ViewpointTarget, type ViewpointVisibility,
} from "@shared/advice-viewpoints";

export type ViewpointCounter = (vp: AdviceViewpoint) => { matched: number; total: number };

type Props = {
  domain: AdviceDomain;
  /** いま最新のレポートで、その観点に当てはまる人数を数える（なければ人数は出さない） */
  counter: ViewpointCounter | null;
  /** 最新のレポートの年月の表示（人数の説明に使う） */
  latestLabel: string;
  /** 見るだけ（追加・変更・削除ができない）の管理者か */
  readOnly: boolean;
};

const KIND_STYLE: Record<ViewpointKind, { bg: string; color: string }> = {
  good: { bg: "var(--color-success-bg, #E6F2E6)", color: "var(--color-success-dk)" },
  next: { bg: "rgba(212,160,59,0.18)", color: "var(--color-ink-800)" },
  watch: { bg: "rgba(181,56,75,0.12)", color: "var(--color-brand)" },
  info: { bg: "var(--color-paper-200)", color: "var(--color-ink-700)" },
};

const DOMAIN_TEXT: Record<AdviceDomain, { page: string; intro: string }> = {
  mtlr: {
    page: "メンバートラフィックライトレポート",
    intro: "メンバーのMTLRの数字から、「この人には、これを伝えたい」を決めておく場所です。条件に当てはまる人の「このデータから読み取れること」に、ここの文章が出ます。",
  },
  training: {
    page: "トレーニングレポート",
    intro: "メンバーの受講状況から、「この人には、これを伝えたい」を決めておく場所です。条件に当てはまる人の画面に、ここの文章が「アドバイス」として出ます。",
  },
};

const emptyInput = (): AdviceViewpointInput => ({
  title: "", body: "", icon: "💡", kind: "next", condition: "always", threshold: null, target: "all",
  scoreMin: null, scoreMax: null, visibility: "member", note: "", enabled: true,
});

function conditionSummary(def: ConditionDef<never> | undefined, vp: AdviceViewpoint): string {
  if (!def) return "（条件が見つかりません。編集して選び直してください）";
  const t = def.threshold ? `（${def.threshold.label}${vp.threshold ?? def.threshold.default}${def.threshold.unit}）` : "";
  return `${def.label}${t}`;
}

function rangeSummary(vp: AdviceViewpoint): string | null {
  if (vp.scoreMin === null && vp.scoreMax === null) return null;
  if (vp.scoreMin !== null && vp.scoreMax !== null) return `スコア${vp.scoreMin}点以上・${vp.scoreMax}点未満`;
  return vp.scoreMin !== null ? `スコア${vp.scoreMin}点以上` : `スコア${vp.scoreMax}点未満`;
}

const fieldStyle = { borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-900)" } as const;
const labelCls = "block text-xs font-medium mb-1";

export function AdviceViewpointsManager({ domain, counter, latestLabel, readOnly }: Props) {
  const viewpoints = useAdviceViewpoints(domain, true);
  const qc = useQueryClient();
  const [editing, setEditing] = useState<{ id: string | null; input: AdviceViewpointInput } | null>(null);
  const [notice, setNotice] = useState("");
  const conditions = conditionsOf(domain);

  const base = `/admin/${domain}/advice-viewpoints`;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: adminViewpointsKey(domain) });
    qc.invalidateQueries({ queryKey: memberViewpointsKey(domain) });
  };
  const fail = (e: unknown) => setNotice(e instanceof ApiError ? e.message : "うまく保存できませんでした。もう一度お試しください");

  const save = useMutation({
    mutationFn: async (v: { id: string | null; input: AdviceViewpointInput }) =>
      v.id ? api.patch(`${base}/${v.id}`, v.input) : api.post(base, v.input),
    onSuccess: () => { setEditing(null); setNotice(""); refresh(); },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => api.delete(`${base}/${id}`),
    onSuccess: () => { setNotice(""); refresh(); },
    onError: fail,
  });
  const reorder = useMutation({
    mutationFn: async (ids: string[]) => api.put(`${base}/order`, { ids }),
    onSuccess: () => { setNotice(""); refresh(); },
    onError: (e) => { fail(e); refresh(); },
  });
  const toggle = useMutation({
    mutationFn: async (vp: AdviceViewpoint) => api.patch(`${base}/${vp.id}`, { ...toInput(vp), enabled: !vp.enabled }),
    onSuccess: () => { setNotice(""); refresh(); },
    onError: fail,
  });

  const counts = useMemo(() => new Map(viewpoints.map((vp) => [vp.id, counter ? counter(vp) : null])), [viewpoints, counter]);

  function move(index: number, delta: number) {
    const ids = viewpoints.map((v) => v.id);
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    reorder.mutate(ids);
  }

  return (
    <div className="space-y-4">
      <div className="card-paper p-5">
        <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>💡 アドバイス観点（{DOMAIN_TEXT[domain].page}）</h2>
        <p className="text-sm leading-relaxed" style={{ color: "var(--color-ink-700)" }}>{DOMAIN_TEXT[domain].intro}</p>
        <ul className="text-xs mt-2 space-y-1 list-disc pl-5" style={{ color: "var(--color-ink-500)" }}>
          <li>チャプターの状況や、メンバーの経験が深まるにつれて、伝えたいことは変わります。文章・条件・対象は、いつでも直せます。</li>
          <li>「運営だけに見せる」にした観点は、メンバー本人の画面には出ません（退会リスクの見立てなど、運営だけで共有したい内容に使います）。</li>
          <li>数字から自動で出る基本のアドバイス（満点の項目・次の一歩など）は、ここでは変えられません。</li>
        </ul>
        {!readOnly && (
          <button type="button" onClick={() => { setNotice(""); setEditing({ id: null, input: emptyInput() }); }}
            className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium text-white" style={{ background: "var(--color-brand)" }}>
            <Plus size={16} />観点を追加する
          </button>
        )}
        <ViewpointFileTools domain={domain} viewpoints={viewpoints} readOnly={readOnly} />
        {readOnly && <p className="text-xs mt-3" style={{ color: "var(--color-ink-500)" }}>この権限では、観点を見ることだけができます（追加・変更・削除はできません）。</p>}
        {notice && <p className="text-sm mt-2" style={{ color: "var(--color-brand)" }} role="alert">{notice}</p>}
      </div>

      {editing && (
        <ViewpointEditor key={editing.id ?? "new"} domain={domain} initial={editing.input} saving={save.isPending}
          onCancel={() => { setEditing(null); setNotice(""); }}
          onSave={(input) => save.mutate({ id: editing.id, input })} />
      )}

      {viewpoints.length === 0 ? (
        <p className="text-sm text-center py-10" style={{ color: "var(--color-ink-500)" }}>まだ観点がありません。「観点を追加する」から作れます。</p>
      ) : (
        <ul className="space-y-3">
          {viewpoints.map((vp, i) => {
            const def = conditions.find((c) => c.key === vp.condition);
            const count = counts.get(vp.id);
            const range = rangeSummary(vp);
            const kindLabel = VIEWPOINT_KINDS.find((k) => k.key === vp.kind)?.label ?? vp.kind;
            return (
              <li key={vp.id} className="card-paper p-4" style={vp.enabled ? undefined : { opacity: 0.6 }}>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                      <span className="text-[11px] px-2 py-0.5 rounded-full font-medium" style={KIND_STYLE[vp.kind]}>{kindLabel}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>対象：{TARGET_LABEL[domain][vp.target].replace("だけ", "")}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                        style={vp.visibility === "admin" ? { background: "var(--color-ink-800)", color: "white" } : { background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
                        {vp.visibility === "admin" ? "運営だけに表示" : "本人にも表示"}
                      </span>
                      {!vp.enabled && <span className="text-[11px] px-2 py-0.5 rounded-full" style={{ background: "var(--color-paper-300)", color: "var(--color-ink-700)" }}>お休み中</span>}
                    </div>
                    <p className="font-medium text-sm" style={{ color: "var(--color-ink-900)" }}>{vp.icon} {vp.title}</p>
                    <LinkifiedText text={vp.body} newTab className="text-sm mt-1 leading-relaxed" style={{ color: "var(--color-ink-700)" }} />
                    <p className="text-xs mt-2" style={{ color: "var(--color-ink-500)" }}>
                      🔎 条件：{conditionSummary(def, vp)}{range ? `／${range}` : ""}
                    </p>
                    {count && (
                      <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-500)" }}>
                        👥 {latestLabel}のレポートでは、{count.total}人中 <b style={{ color: "var(--color-ink-800)" }}>{count.matched}人</b> に当てはまります
                      </p>
                    )}
                    {vp.note && <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>📝 メモ：{vp.note}</p>}
                  </div>
                  {!readOnly && (
                    <div className="flex flex-col items-center gap-1 shrink-0">
                      <button type="button" aria-label="一つ上へ" disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}
                        className="p-1 rounded-lg disabled:opacity-30" style={{ background: "var(--color-paper-100)" }}><ArrowUp size={14} /></button>
                      <button type="button" aria-label="一つ下へ" disabled={i === viewpoints.length - 1 || reorder.isPending} onClick={() => move(i, 1)}
                        className="p-1 rounded-lg disabled:opacity-30" style={{ background: "var(--color-paper-100)" }}><ArrowDown size={14} /></button>
                    </div>
                  )}
                </div>
                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    <button type="button" onClick={() => { setNotice(""); setEditing({ id: vp.id, input: toInput(vp) }); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-800)" }}>
                      <Pencil size={12} />編集する
                    </button>
                    <button type="button" disabled={toggle.isPending} onClick={() => toggle.mutate(vp)}
                      className="px-3 py-1.5 rounded-xl text-xs font-medium disabled:opacity-50" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-700)", border: "1px solid var(--color-paper-300)" }}>
                      {vp.enabled ? "お休みにする" : "使う（お休みをやめる）"}
                    </button>
                    <button type="button" disabled={remove.isPending}
                      onClick={() => { if (confirm(`「${vp.title}」を削除しますか？\n削除すると元に戻せません。しばらく使わないだけなら、「お休みにする」がおすすめです。`)) remove.mutate(vp.id); }}
                      className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium disabled:opacity-50" style={{ color: "var(--color-brand)", border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)" }}>
                      <Trash2 size={12} />削除
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function toInput(vp: AdviceViewpoint): AdviceViewpointInput {
  return {
    title: vp.title, body: vp.body, icon: vp.icon, kind: vp.kind, condition: vp.condition, threshold: vp.threshold, target: vp.target,
    scoreMin: vp.scoreMin, scoreMax: vp.scoreMax, visibility: vp.visibility, note: vp.note, enabled: vp.enabled,
  };
}

// ---------------- 編集フォーム ----------------

function ViewpointEditor({ domain, initial, saving, onSave, onCancel }: {
  domain: AdviceDomain;
  initial: AdviceViewpointInput;
  saving: boolean;
  onSave: (input: AdviceViewpointInput) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<AdviceViewpointInput>(initial);
  const [error, setError] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const conditions = conditionsOf(domain);
  const def = conditions.find((c) => c.key === f.condition);
  const vars = varsOf(domain);
  const set = <K extends keyof AdviceViewpointInput>(key: K, value: AdviceViewpointInput[K]) => setF((p) => ({ ...p, [key]: value }));

  function insertVar(key: string) {
    const el = bodyRef.current;
    const token = `{${key}}`;
    if (!el) { set("body", f.body + token); return; }
    const start = el.selectionStart ?? f.body.length;
    const end = el.selectionEnd ?? f.body.length;
    const next = f.body.slice(0, start) + token + f.body.slice(end);
    set("body", next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length); });
  }

  function changeCondition(key: string) {
    const d = conditions.find((c) => c.key === key);
    setF((p) => ({ ...p, condition: key, threshold: d?.threshold ? d.threshold.default : null }));
  }

  function submit() {
    if (!f.title.trim()) { setError("見出しを入れてください"); return; }
    if (!f.body.trim()) { setError("本文を入れてください"); return; }
    setError("");
    onSave({ ...f, title: f.title.trim(), body: f.body.trim() });
  }

  const preview = sampleVars(domain);
  const th = def?.threshold;

  return (
    <div className="card-paper p-5 space-y-4" style={{ border: "2px solid var(--color-brand)" }}>
      <h3 className="font-semibold text-sm" style={{ color: "var(--color-ink-900)" }}>{initial.title ? "観点を編集する" : "新しい観点を作る"}</h3>

      <div className="grid gap-3 sm:grid-cols-[5rem_1fr]">
        <div>
          <label className={labelCls} htmlFor="vp-icon" style={{ color: "var(--color-ink-600)" }}>アイコン</label>
          <input id="vp-icon" value={f.icon} onChange={(e) => set("icon", e.target.value)} maxLength={VIEWPOINT_LIMITS.icon}
            className="w-full px-3 py-2 rounded-xl border text-center text-lg" style={fieldStyle} />
        </div>
        <div>
          <label className={labelCls} htmlFor="vp-title" style={{ color: "var(--color-ink-600)" }}>見出し</label>
          <input id="vp-title" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={VIEWPOINT_LIMITS.title}
            placeholder="例：1to1が、リファーラルにつながっていません" className="w-full px-3 py-2 rounded-xl border text-sm" style={fieldStyle} />
        </div>
      </div>

      <div>
        <label className={labelCls} htmlFor="vp-body" style={{ color: "var(--color-ink-600)" }}>本文（改行できます）</label>
        <textarea id="vp-body" ref={bodyRef} value={f.body} onChange={(e) => set("body", e.target.value)} rows={8} maxLength={VIEWPOINT_LIMITS.body}
          placeholder="その人に伝えたい内容を、やさしい言葉で書きます" className="w-full px-3 py-2 rounded-xl border text-sm leading-relaxed" style={fieldStyle} />
        <p className="text-[11px] mt-1" style={{ color: "var(--color-ink-500)" }}>
          下のボタンを押すと、その人の数字に自動で置き換わる言葉を、本文に入れられます（例：「受与比{"{ratio}"}」→「受与比0.33」）
          ／ リンクを入れるときは、「[表示したい名前](https://…)」の形で書きます。
        </p>
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          {vars.map((v) => (
            <button key={v.key} type="button" onClick={() => insertVar(v.key)} title={`${v.label}（例：${v.example}）`}
              className="text-[11px] px-2 py-1 rounded-full" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)", border: "1px solid var(--color-paper-300)" }}>
              ＋{v.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor="vp-kind" style={{ color: "var(--color-ink-600)" }}>どこに出すか（分類）</label>
          <select id="vp-kind" value={f.kind} onChange={(e) => set("kind", e.target.value as ViewpointKind)} className="w-full px-3 py-2 rounded-xl border text-sm" style={fieldStyle}>
            {VIEWPOINT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.icon} {k.label}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="vp-visibility" style={{ color: "var(--color-ink-600)" }}>誰に見せるか</label>
          <select id="vp-visibility" value={f.visibility} onChange={(e) => set("visibility", e.target.value as ViewpointVisibility)} className="w-full px-3 py-2 rounded-xl border text-sm" style={fieldStyle}>
            {(["member", "admin"] as ViewpointVisibility[]).map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}
          </select>
        </div>
      </div>

      <div className="rounded-xl p-3 space-y-3" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
        <p className="text-xs font-semibold" style={{ color: "var(--color-ink-700)" }}>🔎 どんな人に出すか</p>
        <div>
          <label className={labelCls} htmlFor="vp-condition" style={{ color: "var(--color-ink-600)" }}>条件</label>
          <select id="vp-condition" value={f.condition} onChange={(e) => changeCondition(e.target.value)} className="w-full px-3 py-2 rounded-xl border text-sm" style={fieldStyle}>
            {conditions.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
          {def && <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "var(--color-ink-500)" }}>{def.description}</p>}
        </div>
        {th && (
          <div className="flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--color-ink-700)" }}>
            <label htmlFor="vp-threshold">{th.label}</label>
            <input id="vp-threshold" type="number" inputMode="decimal" min={th.min} max={th.max} step={th.step} value={f.threshold ?? th.default}
              onChange={(e) => set("threshold", e.target.value === "" ? null : Number(e.target.value))}
              className="w-24 px-3 py-1.5 rounded-xl border text-sm" style={fieldStyle} />
            <span>{th.unit}</span>
          </div>
        )}
        <div>
          <label className={labelCls} htmlFor="vp-target" style={{ color: "var(--color-ink-600)" }}>対象の人</label>
          <select id="vp-target" value={f.target} onChange={(e) => set("target", e.target.value as ViewpointTarget)} className="w-full px-3 py-2 rounded-xl border text-sm" style={fieldStyle}>
            {(["all", "new", "veteran"] as ViewpointTarget[]).map((t) => <option key={t} value={t}>{TARGET_LABEL[domain][t]}</option>)}
          </select>
        </div>
        {domain === "mtlr" && (
          <div>
            <p className={labelCls} style={{ color: "var(--color-ink-600)" }}>スコアで絞る（空欄なら絞りません）</p>
            <div className="flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--color-ink-700)" }}>
              <input aria-label="スコアの下限（以上）" type="number" min={0} max={100} value={f.scoreMin ?? ""} onChange={(e) => set("scoreMin", e.target.value === "" ? null : Number(e.target.value))}
                className="w-20 px-3 py-1.5 rounded-xl border text-sm" style={fieldStyle} />
              <span>点以上、</span>
              <input aria-label="スコアの上限（未満）" type="number" min={0} max={100} value={f.scoreMax ?? ""} onChange={(e) => set("scoreMax", e.target.value === "" ? null : Number(e.target.value))}
                className="w-20 px-3 py-1.5 rounded-xl border text-sm" style={fieldStyle} />
              <span>点未満の人だけ</span>
            </div>
          </div>
        )}
      </div>

      <div>
        <label className={labelCls} htmlFor="vp-note" style={{ color: "var(--color-ink-600)" }}>運営用のメモ（出典・根拠など。本人には見せません）</label>
        <textarea id="vp-note" value={f.note} onChange={(e) => set("note", e.target.value)} rows={2} maxLength={VIEWPOINT_LIMITS.note}
          className="w-full px-3 py-2 rounded-xl border text-sm" style={fieldStyle} />
      </div>

      <label className="flex items-center gap-2 text-sm" style={{ color: "var(--color-ink-700)" }}>
        <input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} />
        この観点を使う（外すと、お休みになります）
      </label>

      <div className="rounded-xl p-3" style={{ background: "var(--color-paper-100)", border: "1px dashed var(--color-paper-300)" }}>
        <p className="text-[11px] mb-1" style={{ color: "var(--color-ink-500)" }}>👀 出たときの見え方（数字は例です）</p>
        <p className="font-medium text-sm" style={{ color: "var(--color-ink-900)" }}>{f.icon || "💡"} {renderTemplate(f.title, preview) || "（見出し）"}</p>
        <LinkifiedText text={renderTemplate(f.body, preview) || "（本文）"} newTab className="text-sm mt-0.5 leading-relaxed" style={{ color: "var(--color-ink-700)" }} />
      </div>

      {error && <p className="text-sm" style={{ color: "var(--color-brand)" }} role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={submit} disabled={saving} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-sm font-medium text-white disabled:opacity-60" style={{ background: "var(--color-brand)" }}>
          {saving && <Loader2 size={14} className="animate-spin" />}保存する
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="px-5 py-2 rounded-xl text-sm font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
          キャンセル
        </button>
      </div>
    </div>
  );
}
