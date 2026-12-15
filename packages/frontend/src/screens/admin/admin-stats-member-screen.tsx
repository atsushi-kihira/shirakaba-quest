// =============================================================
// 管理画面 — メンバートラフィックライトレポート：メンバー1人のページ
// これまでに取り込んだすべての月の数字、項目ごとの推移グラフ、数字から読み取れるアドバイス
// =============================================================
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { MemberAvatar } from "@/components/member-avatar";
import { useAdviceViewpoints } from "@/hooks/use-advice-viewpoints";
import { mtlrYmLabel, summarizeChapter, totalColor } from "@shared/mtlr";
import { MtlrMemberAnalysis } from "./_stats-member-view";
import { COLOR_CLASS, MTLR_QUERY_KEY, personHistory, rankInReport, useIsStatsAdmin, useMemberAdvice, useMtlrData } from "./_stats-shared";

export function AdminStatsMemberScreen() {
  const { personKey: encoded = "" } = useParams();
  const personKey = decodeURIComponent(encoded);
  const { data, isLoading, isError } = useMtlrData();
  const reports = data?.reports;
  const statsAdmin = useIsStatsAdmin();
  const viewpoints = useAdviceViewpoints("mtlr", true);
  const advice = useMemberAdvice(reports ?? [], personKey, viewpoints);
  const hist = useMemo(() => personHistory(reports ?? [], personKey), [reports, personKey]);

  if (isLoading) {
    return <div className="flex items-center justify-center py-24"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>;
  }
  if (isError || !data || !reports) {
    return <p className="text-sm text-center py-24" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>;
  }
  if (hist.length === 0) {
    return (
      <div className="px-4 py-10 lg:px-0 text-center">
        <p className="text-sm mb-4" style={{ color: "var(--color-ink-600)" }}>このメンバーの記録は見つかりませんでした。</p>
        <Link to="/admin/stats" className="text-sm underline" style={{ color: "var(--color-brand)" }}>メンバートラフィックライトレポートへ戻る</Link>
      </div>
    );
  }

  const last = hist[hist.length - 1];
  const name = last.row.displayName;
  const linkedMember = data.members.find((m) => m.id === last.row.memberId) ?? null;
  const rank = rankInReport(last.report, personKey);
  const chapterAvg = hist.map((h) => Math.round(summarizeChapter(h.report.rows.map((r) => r.raw)).averageScore * 10) / 10);
  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-24 space-y-5">
      <Link to={`/admin/stats?ym=${last.report.ym}`} className="inline-flex items-center gap-1 text-sm hover:underline" style={{ color: "var(--color-ink-600)" }}>
        <ArrowLeft size={15} />メンバートラフィックライトレポートへ戻る
      </Link>

      {/* ヘッダー */}
      <div className="card-paper p-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        {linkedMember && <MemberAvatar memberId={linkedMember.id} emoji={linkedMember.emoji} bgColor={linkedMember.bgColor} size="lg" />}
        <div className="min-w-[11rem] flex-1">
          <h1 className="text-2xl font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{name}</h1>
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>
            {hist.length}か月分の記録（{mtlrYmLabel(hist[0].report.ym)}〜{mtlrYmLabel(last.report.ym)}）
            {linkedMember ? `\u3000／\u3000アプリのメンバー：${linkedMember.name}` : "\u3000／\u3000アプリのメンバーとは、まだ結びついていません"}
          </p>
          {!statsAdmin && <MemberLinkEditor personKey={personKey} currentMemberId={last.row.memberId} data={data} />}
        </div>
        <div className="flex items-center gap-4">
          <div className="text-center">
            <div className={`rounded-2xl px-5 py-2 text-3xl font-bold tabular-nums ${COLOR_CLASS[totalColor(last.row.raw.score)]}`} style={{ color: "var(--color-ink-900)" }}>
              {last.row.raw.score}
            </div>
            <div className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>{mtlrYmLabel(last.report.ym)}末のスコア</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold" style={{ color: "var(--color-ink-900)" }}>{rank}<span className="text-sm font-medium">位</span></div>
            <div className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>{last.report.rows.length}人中</div>
          </div>
        </div>
      </div>

      <MtlrMemberAnalysis
        name={name}
        points={hist.map((h) => ({ ym: h.report.ym, periodFrom: h.report.periodFrom, periodTo: h.report.periodTo, raw: h.row.raw }))}
        chapterAvg={chapterAvg}
        advice={advice}
        monthHref={(ym) => `/admin/stats?ym=${ym}`}
      />
    </div>
  );
}

/** このメンバーの名前と、アプリのメンバーを結びつける（小さな選択欄） */
function MemberLinkEditor({ personKey, currentMemberId, data }: {
  personKey: string;
  currentMemberId: string | null;
  data: NonNullable<ReturnType<typeof useMtlrData>["data"]>;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const members = useMemo(() => [...data.members].sort((a, b) => a.name.localeCompare(b.name, "ja")), [data.members]);
  const save = useMutation({
    mutationFn: (value: string) => api.put("/admin/mtlr/links", { personKey, memberId: value === "" ? null : value }),
    onSuccess: () => { setError(null); setOpen(false); void qc.invalidateQueries({ queryKey: MTLR_QUERY_KEY }); },
    onError: (e) => setError(e instanceof ApiError ? e.message : "保存できませんでした。もう一度お試しください。"),
  });
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="text-xs mt-1 underline" style={{ color: "var(--color-ink-600)" }}>メンバーとのひも付けを変更</button>;
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <select defaultValue={currentMemberId ?? "__pick"} disabled={save.isPending} onChange={(e) => save.mutate(e.target.value)}
        className="rounded-xl px-3 py-1.5 text-sm" style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-900)" }}>
        {!currentMemberId && <option value="__pick" disabled>選んでください</option>}
        <option value="">メンバーではない</option>
        {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <button type="button" onClick={() => setOpen(false)} className="text-xs" style={{ color: "var(--color-ink-500)" }}>閉じる</button>
      {error && <span className="text-xs" style={{ color: "var(--color-brand-dk)" }}>{error}</span>}
    </div>
  );
}
