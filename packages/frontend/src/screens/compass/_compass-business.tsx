// 「私の羅針盤」事業：考えられるテーマと事業案・発展のイメージ
import { Fragment } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import type { CompassAnalysis, CompassTheme } from "@shared/compass";
import { Card, Muted, PersonChip, SourceTag } from "./_compass-parts";
import { smallButton, smallButtonStyle, primaryStyle } from "./_compass-lib";

/** このテーマで、検討中のチーム案（自分だけに見える）を作る */
function DraftButton({ theme, primary }: { theme: CompassTheme; primary: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: () => api.post<{ data: { id: string } }>("/collab/team-drafts", {
      title: theme.title.slice(0, 60),
      goal: [theme.target && `だれに：${theme.target}`, theme.offer && `何を：${theme.offer}`].filter(Boolean).join("\n").slice(0, 1000),
      memberIds: theme.people.filter((p) => p.kind === "member").map((p) => p.id),
      contactIds: theme.people.filter((p) => p.kind === "contact").map((p) => p.id),
    }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["collab"] });
      navigate(`/collab/drafts/${res.data.id}`);
    },
  });
  return (
    <div>
      <button type="button" className={smallButton} style={primary ? primaryStyle : smallButtonStyle} disabled={create.isPending} onClick={() => create.mutate()}>
        {create.isPending ? "作っています…" : "🤝 このテーマでチーム案を作る"}
      </button>
      {create.isError && (
        <p className="text-xs mt-1" style={{ color: "var(--color-brand)" }}>
          {create.error instanceof ApiError ? create.error.message : "作れませんでした。もう一度お試しください"}
        </p>
      )}
    </div>
  );
}

function ThemeCard({ theme, first }: { theme: CompassTheme; first: boolean }) {
  const rows = [["だれに", theme.target], ["何を", theme.offer], ["最初の一歩", theme.firstStep], ["根拠", theme.evidence]].filter(([, v]) => v);
  return (
    <Card>
      <div className="text-2xl" aria-hidden>{theme.emoji}</div>
      <h3 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)" }}>{theme.title}</h3>
      <Muted className="mb-2">始めやすさ {"★".repeat(theme.readiness)}{"☆".repeat(3 - theme.readiness)}{"　"}{theme.readinessNote}</Muted>
      <div className="flex flex-wrap gap-1 mb-2">
        {theme.people.map((p) => <PersonChip key={p.id} person={p} tab="business" />)}
      </div>
      <details open={first}>
        <summary className="cursor-pointer text-sm font-bold" style={{ color: "var(--color-brand)" }}>事業案をみる</summary>
        <dl className="grid grid-cols-[6.5em_1fr] gap-x-2 gap-y-1 my-2 text-sm">
          {rows.map(([k, v]) => (
            <Fragment key={k}>
              <dt className="text-xs pt-0.5" style={{ color: "var(--color-ink-500)" }}>{k}</dt>
              <dd className="min-w-0">{v}</dd>
            </Fragment>
          ))}
        </dl>
      </details>
      <div className="mt-2"><DraftButton theme={theme} primary={first} /></div>
    </Card>
  );
}

export function CompassBusiness({ analysis }: { analysis: CompassAnalysis }) {
  if (analysis.themes.length === 0) {
    return <Card><p className="text-sm">記録が少ないため、まだテーマを出せません。1to1メモや自己紹介シートを書き足して、分析し直してください。</p></Card>;
  }
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)" }}>考えられるビジネスのテーマ <SourceTag kind="ai" /></h2>
      <div className="grid gap-3 lg:grid-cols-3 lg:items-start">
        {analysis.themes.map((t, i) => <ThemeCard key={t.title} theme={t} first={i === 0} />)}
      </div>
      {analysis.roadmap && (
        <Card title={`発展のイメージ（${analysis.roadmap.themeTitle}）`} tag="ai">
          <div className="flex flex-col lg:flex-row gap-2 lg:items-stretch">
            {analysis.roadmap.steps.map((s, i) => (
              <Fragment key={s.when}>
                {i > 0 && <div aria-hidden className="self-center rotate-90 lg:rotate-0" style={{ color: "var(--color-accent)" }}>▶</div>}
                <div className="flex-1 rounded-2xl border px-3 py-2" style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)" }}>
                  <b style={{ fontFamily: "var(--font-klee)", color: "var(--color-brand)" }}>{s.when}</b>
                  <div className="text-sm">{s.text}</div>
                  <Muted>{s.note}</Muted>
                </div>
              </Fragment>
            ))}
          </div>
          <Muted className="mt-2">数字や時期は、考えるための目安です。</Muted>
        </Card>
      )}
    </div>
  );
}
