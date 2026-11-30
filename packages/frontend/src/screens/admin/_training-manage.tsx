// =============================================================
// 管理画面「トレーニングレポート」— 取り込み済みレポートの一覧（削除）・名前のひも付け・運営志向のチェック・講座の説明リンク
// =============================================================
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { mtlrYmLabel } from "@shared/mtlr";
import { TRAINING_DEFS } from "@shared/training";
import { fmtImportedAt, fmtJpDate } from "./_stats-shared";
import { TRAINING_QUERY_KEY, type TrainingAll, type TrainingLookups } from "./_training-shared";

export function TrainingReportList({ data, canDelete = true }: { data: TrainingAll; canDelete?: boolean }) {
  const qc = useQueryClient();
  const [confirmYm, setConfirmYm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (ym: string) => api.delete(`/admin/training/reports/${ym}`),
    onSuccess: () => { setConfirmYm(null); void qc.invalidateQueries({ queryKey: TRAINING_QUERY_KEY }); },
    onError: (e) => setError(e instanceof ApiError ? e.message : "削除できませんでした。もう一度お試しください。"),
  });
  const reports = [...data.reports].reverse();

  return (
    <div className="card-paper p-5">
      <h2 className="font-semibold text-base mb-3" style={{ color: "var(--color-ink-800)" }}>🗂️ 取り込み済みのレポート</h2>
      {reports.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>まだ取り込まれていません。</p>
      ) : (
        <ul className="divide-y" style={{ borderColor: "var(--color-paper-300)" }}>
          {reports.map((r) => (
            <li key={r.id} className="py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1" style={{ borderColor: "var(--color-paper-300)" }}>
              <span className="font-semibold text-sm w-24" style={{ color: "var(--color-ink-900)" }}>{mtlrYmLabel(r.ym)}</span>
              <span className="text-xs flex-1 min-w-[200px]" style={{ color: "var(--color-ink-600)" }}>
                {fmtJpDate(r.periodFrom)} 〜 {fmtJpDate(r.periodTo)}&emsp;{r.rows.length}人&emsp;（{fmtImportedAt(r.importedAt)}に取り込み）
              </span>
              {!canDelete ? null : confirmYm === r.ym ? (
                <span className="flex items-center gap-2 text-sm">
                  <span style={{ color: "var(--color-brand-dk)" }}>削除すると元に戻せません。</span>
                  <button type="button" onClick={() => remove.mutate(r.ym)} disabled={remove.isPending}
                    className="px-3 py-1.5 rounded-xl text-xs font-medium text-white inline-flex items-center gap-1" style={{ background: "var(--color-brand)" }}>
                    {remove.isPending && <Loader2 size={12} className="animate-spin" />}削除する
                  </button>
                  <button type="button" onClick={() => setConfirmYm(null)} className="text-xs px-2 py-1.5" style={{ color: "var(--color-ink-600)" }}>やめる</button>
                </span>
              ) : (
                <button type="button" onClick={() => { setError(null); setConfirmYm(r.ym); }} className="text-xs px-3 py-1.5 rounded-xl"
                  style={{ border: "1px solid var(--color-paper-300)", color: "var(--color-ink-600)" }}>削除</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm mt-2" style={{ color: "var(--color-brand-dk)" }} role="alert">{error}</p>}
    </div>
  );
}

const NONE = "__none__";

/** 名前のひも付け（メンバートラフィックライトレポートと共通。どちらで設定しても、両方に反映されます） */
export function TrainingLinkPanel({ data }: { data: TrainingAll }) {
  const qc = useQueryClient();
  const [onlyUnlinked, setOnlyUnlinked] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const people = useMemo(() => {
    const map = new Map<string, { personKey: string; displayName: string; memberId: string | null }>();
    for (const rep of data.reports) for (const r of rep.rows) map.set(r.personKey, { personKey: r.personKey, displayName: r.displayName, memberId: r.memberId });
    return [...map.values()];
  }, [data.reports]);
  const members = useMemo(() => [...data.members].sort((a, b) => a.name.localeCompare(b.name, "ja")), [data.members]);
  const linkMap = useMemo(() => new Map(data.links.map((l) => [l.personKey, l.memberId])), [data.links]);
  const selectValue = (p: { personKey: string }): string => (linkMap.has(p.personKey) ? (linkMap.get(p.personKey) ?? NONE) : "");
  const isUnlinked = (p: { personKey: string; memberId: string | null }) => !p.memberId && !(linkMap.has(p.personKey) && linkMap.get(p.personKey) === null);

  const save = useMutation({
    mutationFn: async ({ personKey, value }: { personKey: string; value: string }) => {
      if (value === "") return api.delete(`/admin/training/links/${encodeURIComponent(personKey)}`);
      return api.put("/admin/training/links", { personKey, memberId: value === NONE ? null : value });
    },
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: TRAINING_QUERY_KEY }); },
    onError: (e) => setError(e instanceof ApiError ? e.message : "保存できませんでした。もう一度お試しください。"),
  });

  const unlinkedCount = people.filter(isUnlinked).length;
  const shown = onlyUnlinked ? people.filter(isUnlinked) : people;

  return (
    <div className="card-paper p-5">
      <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>🔗 名前のひも付け</h2>
      <p className="text-sm mb-3" style={{ color: "var(--color-ink-600)" }}>
        レポートの名前と、アプリのメンバーを結びつけます。名前が同じなら自動で結びつきます。結びつくと、メンバーの<b>入会日</b>から「入会から何か月目か」が分かり、入会初期の推奨期間の確認ができます。
        メンバートラフィックライトレポートと共通の設定です。
      </p>
      <label className="flex items-center gap-2 text-sm mb-3" style={{ color: "var(--color-ink-700)" }}>
        <input type="checkbox" checked={onlyUnlinked} onChange={(e) => setOnlyUnlinked(e.target.checked)} />
        まだ結びついていない人だけを表示（{unlinkedCount}人。登録前の人を含みます）
      </label>
      {shown.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--color-success-dk)" }}>✅ 結びついていない人はいません。</p>
      ) : (
        <ul className="divide-y" style={{ borderColor: "var(--color-paper-300)" }}>
          {shown.map((p) => (
            <li key={p.personKey} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1" style={{ borderColor: "var(--color-paper-300)" }}>
              <span className="text-sm font-medium w-44 truncate" style={{ color: "var(--color-ink-900)" }}>{p.displayName}</span>
              <select value={selectValue(p)} disabled={save.isPending} onChange={(e) => save.mutate({ personKey: p.personKey, value: e.target.value })}
                className="rounded-xl px-3 py-1.5 text-sm flex-1 min-w-[200px] max-w-xs" style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-900)" }}>
                <option value="">{p.memberId && !linkMap.has(p.personKey) ? "（自動：名前が一致しています）" : "（自動：まだ登録がない／登録されたら結びつきます）"}</option>
                <option value={NONE}>メンバーではない</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.status === "on_leave" ? "（休会中）" : ""}</option>)}
              </select>
              {save.isPending && save.variables?.personKey === p.personKey && <Loader2 size={14} className="animate-spin" style={{ color: "var(--color-ink-400)" }} />}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm mt-2" style={{ color: "var(--color-brand-dk)" }} role="alert">{error}</p>}
    </div>
  );
}

/** 「運営・リーダー志向」のチェック（ディレクター・志望・アンバサダーなど。つけた人にだけ、運営・リーダー向けの講座をおすすめに出す） */
export function TrainingLeaderPanel({ data, lookups }: { data: TrainingAll; lookups: TrainingLookups }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const latest = data.reports[data.reports.length - 1];
  const flag = useMutation({
    mutationFn: ({ personKey, leaderTrack }: { personKey: string; leaderTrack: boolean }) => api.put("/admin/training/flags", { personKey, leaderTrack }),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: TRAINING_QUERY_KEY }); },
    onError: (e) => setError(e instanceof ApiError ? e.message : "保存できませんでした。もう一度お試しください。"),
  });
  if (!latest) return null;
  return (
    <div className="card-paper p-5">
      <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>🧭 運営・リーダー志向の人</h2>
      <p className="text-sm mb-3" style={{ color: "var(--color-ink-600)" }}>
        ディレクター、ディレクターを目指す人、アンバサダーなどにチェックを入れてください。チェックした人にだけ、BNIスタンダード（モジュール1・2）とアンバサダーを、おすすめに出します。チェックのない人は、これらの講座を受けていなくても、未受講として目立たせません。
      </p>
      <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {latest.rows.map((r) => (
          <label key={r.personKey} className="flex items-center gap-2 text-sm" style={{ color: "var(--color-ink-800)" }}>
            <input type="checkbox" checked={lookups.leaderKeys.has(r.personKey)} disabled={flag.isPending}
              onChange={(e) => flag.mutate({ personKey: r.personKey, leaderTrack: e.target.checked })} />
            {r.displayName}
          </label>
        ))}
      </div>
      {error && <p className="text-sm mt-2" style={{ color: "var(--color-brand-dk)" }} role="alert">{error}</p>}
    </div>
  );
}

/** 講座の説明ページのリンク（講座名を押したときの説明に、「くわしいページを開く」ボタンが出ます） */
export function TrainingLinkSettings({ lookups }: { lookups: TrainingLookups }) {
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: ({ key, url }: { key: string; url: string }) => api.put(`/admin/training/settings/${key}`, { url }),
    onSuccess: (_r, v) => { setError(null); setSavedKey(v.key); void qc.invalidateQueries({ queryKey: TRAINING_QUERY_KEY }); },
    onError: (e) => { setSavedKey(null); setError(e instanceof ApiError ? e.message : "保存できませんでした。もう一度お試しください。"); },
  });
  return (
    <div className="card-paper p-5">
      <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>🔖 講座の説明ページのリンク</h2>
      <p className="text-sm mb-3" style={{ color: "var(--color-ink-600)" }}>
        講座名を押すと、説明が開きます。BNI公式の案内ページなどのリンクを入れておくと、その説明に「くわしい説明のページを開く」ボタンが出ます。空のままなら、ボタンは出ません。
      </p>
      <ul className="space-y-2">
        {TRAINING_DEFS.map((d) => {
          const current = lookups.urlByKey.get(d.key) ?? "";
          const value = drafts[d.key] ?? current;
          return (
            <li key={d.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-sm w-56 truncate" style={{ color: "var(--color-ink-900)" }} title={d.label}>{d.header}</span>
              <input type="url" value={value} onChange={(e) => { setDrafts((s) => ({ ...s, [d.key]: e.target.value })); setSavedKey(null); }} placeholder="https://…"
                className="rounded-xl px-3 py-1.5 text-sm flex-1 min-w-[220px]" style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-900)" }} />
              <button type="button" disabled={value === current || (save.isPending && save.variables?.key === d.key)} onClick={() => save.mutate({ key: d.key, url: value })}
                className="px-3 py-1.5 rounded-xl text-xs font-medium text-white disabled:opacity-40 inline-flex items-center gap-1" style={{ background: "var(--color-ink-700)" }}>
                {save.isPending && save.variables?.key === d.key && <Loader2 size={12} className="animate-spin" />}保存
              </button>
              {savedKey === d.key && <span className="text-xs" style={{ color: "var(--color-success-dk)" }}>保存しました</span>}
            </li>
          );
        })}
      </ul>
      {error && <p className="text-sm mt-2" style={{ color: "var(--color-brand-dk)" }} role="alert">{error}</p>}
    </div>
  );
}
