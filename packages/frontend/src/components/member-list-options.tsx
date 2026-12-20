// =============================================================
// メンバー一覧の「並び順」と「分け方」（なかま一覧・管理画面のメンバー管理で共用）
//   並び順: アカウント登録の新しい順（標準）／古い順、入会の新しい順／古い順
//   分け方: 分けない（標準）／所在地（都道府県）で分ける／入会年で分ける／サポートチームで分ける／大カテゴリーで分ける
//   ・サポートチームは、サポートチーム管理画面の表示順。兼務している人は、それぞれのチームに出る（リーダーを先頭に）
//   ・大カテゴリーは、メンバー管理の「大カテゴリーの設定」で決めた表示順
// 入会日・所在地が未登録の人は、並び順では末尾、分け方では最後の「未登録」のグループに入る。
// 選んだ内容は、この端末に覚えておく（画面ごと）。
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { prefectureOrder } from "@shared/prefectures";
import { useSettings } from "@/hooks/use-settings";
import type { MemberBigCategory, MemberSupportTeam } from "@shared/types";

export type MemberSortKey = "registered_desc" | "registered_asc" | "joined_desc" | "joined_asc";
export type MemberGroupKey = "none" | "prefecture" | "joined_year" | "support_team" | "big_category";

export const DEFAULT_SORT: MemberSortKey = "registered_desc";
export const DEFAULT_GROUP: MemberGroupKey = "none";

/** 画面ごとの標準の並び順・分け方（「標準の並びに戻す」で戻る先） */
export type MemberListDefaults = { sort: MemberSortKey; group: MemberGroupKey };
export const STANDARD_LIST_DEFAULTS: MemberListDefaults = { sort: DEFAULT_SORT, group: DEFAULT_GROUP };

const SORT_KEYS: MemberSortKey[] = ["registered_desc", "registered_asc", "joined_desc", "joined_asc"];
const GROUP_KEYS: MemberGroupKey[] = ["none", "prefecture", "joined_year", "support_team", "big_category"];

/** 並べ替え・グループ分けに必要な値の取り出し方（画面によって項目名が違うため） */
export type MemberFieldAccessors<T> = {
  registeredAt: (m: T) => number;               // アカウント登録日時（Unix秒）
  joinedDate: (m: T) => string | null | undefined; // 入会日（"YYYY-MM-DD"）
  prefecture: (m: T) => string | null | undefined; // 所在地（都道府県）
  supportTeams: (m: T) => MemberSupportTeam[] | null | undefined; // 所属しているサポートチーム
  bigCategory: (m: T) => MemberBigCategory | null | undefined;   // 大カテゴリー
};

export type MemberSection<T> = { key: string; label: string; items: T[] };

export function sortMembers<T>(list: T[], sort: MemberSortKey, f: MemberFieldAccessors<T>): T[] {
  const sorted = [...list];
  const byRegistered = (a: T, b: T) => f.registeredAt(b) - f.registeredAt(a); // 新しい順（同順位のときの並び）
  if (sort === "registered_desc") sorted.sort(byRegistered);
  else if (sort === "registered_asc") sorted.sort((a, b) => f.registeredAt(a) - f.registeredAt(b));
  else {
    sorted.sort((a, b) => {
      const ja = f.joinedDate(a) || "";
      const jb = f.joinedDate(b) || "";
      if (!ja && !jb) return byRegistered(a, b);
      if (!ja) return 1; // 入会日が未登録の人は、どちらの向きでも最後
      if (!jb) return -1;
      if (ja === jb) return byRegistered(a, b);
      const ascending = ja < jb ? -1 : 1;
      return sort === "joined_asc" ? ascending : -ascending;
    });
  }
  return sorted;
}

/** 並べ替え済みの一覧を、分け方に応じてグループにする（グループの中は、渡された順のまま） */
export function groupMembers<T>(sorted: T[], group: MemberGroupKey, sort: MemberSortKey, f: MemberFieldAccessors<T>): MemberSection<T>[] {
  if (group === "none") return [{ key: "all", label: "", items: sorted }];
  if (group === "support_team") return groupBySupportTeam(sorted, f);
  if (group === "big_category") return groupByBigCategory(sorted, f);

  const buckets = new Map<string, T[]>();
  const push = (key: string, m: T) => { const l = buckets.get(key); if (l) l.push(m); else buckets.set(key, [m]); };
  const UNSET = "";
  for (const m of sorted) {
    if (group === "prefecture") push(f.prefecture(m) || UNSET, m);
    else push(f.joinedDate(m)?.slice(0, 4) || UNSET, m);
  }

  let keys = [...buckets.keys()].filter((k) => k !== UNSET);
  if (group === "prefecture") keys.sort((a, b) => prefectureOrder(a) - prefectureOrder(b));
  else {
    // 入会年は、並び順が「古い順」なら古い年から、それ以外は新しい年から
    const oldestFirst = sort === "registered_asc" || sort === "joined_asc";
    keys.sort((a, b) => (oldestFirst ? a.localeCompare(b) : b.localeCompare(a)));
  }
  if (buckets.has(UNSET)) keys = [...keys, UNSET];

  return keys.map((k) => ({
    key: k || "unset",
    label: k
      ? (group === "prefecture" ? `📍 ${k}` : `📅 ${k}年に入会`)
      : (group === "prefecture" ? "📍 所在地 未登録" : "📅 入会年 未登録"),
    items: buckets.get(k) ?? [],
  }));
}

/** サポートチーム別：サポートチーム管理画面の表示順。兼務の人は、それぞれのチームに出る。チームの中は、リーダー → 渡された順 */
function groupBySupportTeam<T>(sorted: T[], f: MemberFieldAccessors<T>): MemberSection<T>[] {
  const teams = new Map<string, { name: string; order: number; leaders: T[]; others: T[] }>();
  const none: T[] = [];
  for (const m of sorted) {
    const list = f.supportTeams(m) ?? [];
    if (list.length === 0) { none.push(m); continue; }
    for (const t of list) {
      const b = teams.get(t.id) ?? { name: t.name, order: t.order, leaders: [], others: [] };
      (t.isLeader ? b.leaders : b.others).push(m);
      teams.set(t.id, b);
    }
  }
  const out: MemberSection<T>[] = [...teams.entries()]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([id, b]) => ({ key: id, label: `🛡️ ${b.name}`, items: [...b.leaders, ...b.others] }));
  if (none.length > 0) out.push({ key: "unset", label: "🛡️ サポートチーム 未所属", items: none });
  return out;
}

/** 大カテゴリー別：大カテゴリーの設定画面で決めた表示順。未設定の人は、最後 */
function groupByBigCategory<T>(sorted: T[], f: MemberFieldAccessors<T>): MemberSection<T>[] {
  const cats = new Map<string, { name: string; order: number; items: T[] }>();
  const none: T[] = [];
  for (const m of sorted) {
    const c = f.bigCategory(m);
    if (!c) { none.push(m); continue; }
    const b = cats.get(c.id) ?? { name: c.name, order: c.order, items: [] };
    b.items.push(m);
    cats.set(c.id, b);
  }
  const out: MemberSection<T>[] = [...cats.entries()]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([id, b]) => ({ key: id, label: `🗂️ ${b.name}`, items: b.items }));
  if (none.length > 0) out.push({ key: "unset", label: "🗂️ 大カテゴリー 未設定", items: none });
  return out;
}

function readSaved(storageKey: string, defaults: MemberListDefaults): { sort: MemberSortKey; group: MemberGroupKey } {
  const result = { sort: defaults.sort, group: defaults.group };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as { sort?: string; group?: string };
    if (saved.sort && (SORT_KEYS as string[]).includes(saved.sort)) result.sort = saved.sort as MemberSortKey;
    if (saved.group && (GROUP_KEYS as string[]).includes(saved.group)) result.group = saved.group as MemberGroupKey;
  } catch { /* 覚えていた設定が読めなくても、標準の設定で表示する */ }
  return result;
}

/** 並び順・分け方を、この端末に覚えておく（localStorage が使えない環境でも、標準の設定で動く） */
export function useMemberListOptions(storageKey: string, defaults: MemberListDefaults = STANDARD_LIST_DEFAULTS): {
  sort: MemberSortKey; group: MemberGroupKey; setSort: (s: MemberSortKey) => void; setGroup: (g: MemberGroupKey) => void;
} {
  const [sort, setSort] = useState<MemberSortKey>(() => readSaved(storageKey, defaults).sort);
  const [group, setGroup] = useState<MemberGroupKey>(() => readSaved(storageKey, defaults).group);
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify({ sort, group })); } catch { /* 保存できなくても、表示には影響しない */ }
  }, [storageKey, sort, group]);
  return { sort, group, setSort, setGroup };
}

/** 選択肢を、押して選ぶボタンで全部見せる（プルダウンだと、狭い場所で選択肢が隠れてしまうため） */
function ChoiceGroup<K extends string>({ icon, title, value, options, hint, onChange }: {
  icon: string; title: string; value: K; options: { key: K; label: string }[]; hint: string; onChange: (k: K) => void;
}) {
  return (
    <div role="radiogroup" aria-label={title} className="min-w-0">
      <p className="text-sm font-semibold mb-1.5" style={{ color: "var(--color-ink-700)" }}>{icon} {title}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const active = o.key === value;
          return (
            <button key={o.key} type="button" role="radio" aria-checked={active} onClick={() => onChange(o.key)}
              className="px-3 py-1.5 rounded-full text-xs font-medium transition"
              style={{
                background: active ? "var(--color-brand)" : "var(--color-paper-50)",
                color: active ? "white" : "var(--color-ink-700)",
                border: `1.5px solid ${active ? "var(--color-brand)" : "var(--color-paper-300)"}`,
              }}>
              {o.label}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] mt-1.5 leading-relaxed" style={{ color: "var(--color-ink-400)" }}>{hint}</p>
    </div>
  );
}

export function MemberListOptions({ sort, group, onSort, onGroup, defaults = STANDARD_LIST_DEFAULTS }: {
  sort: MemberSortKey; group: MemberGroupKey; onSort: (s: MemberSortKey) => void; onGroup: (g: MemberGroupKey) => void; defaults?: MemberListDefaults;
}) {
  const { appTitle, termBusinessCommunity } = useSettings();
  const sortOptions: { key: MemberSortKey; label: string }[] = useMemo(() => [
    { key: "registered_desc", label: "登録が新しい順" },
    { key: "registered_asc", label: "登録が古い順" },
    { key: "joined_desc", label: "入会が新しい順" },
    { key: "joined_asc", label: "入会が古い順" },
  ], []);
  const sortHints: Record<MemberSortKey, string> = useMemo(() => ({
    registered_desc: `${appTitle}のアカウント登録が、新しい人から順に並べています`,
    registered_asc: `${appTitle}のアカウント登録が、古い人から順に並べています`,
    joined_desc: `${termBusinessCommunity}への入会が、新しい人から順に並べています`,
    joined_asc: `${termBusinessCommunity}への入会が、古い人から順に並べています`,
  }), [appTitle, termBusinessCommunity]);
  const groupOptions: { key: MemberGroupKey; label: string }[] = [
    { key: "none", label: "分けない" },
    { key: "prefecture", label: "所在地で分ける" },
    { key: "joined_year", label: "入会年で分ける" },
    { key: "support_team", label: "サポートチームで分ける" },
    { key: "big_category", label: "大カテゴリーで分ける" },
  ];
  const groupHints: Record<MemberGroupKey, string> = {
    none: "全員を、1つの一覧に順番に並べます",
    prefecture: "会社・屋号の所在地（都道府県）ごとに、見出しをつけて分けます",
    joined_year: `${termBusinessCommunity}に入会した年ごとに、見出しをつけて分けます`,
    support_team: "サポートチームごとに、見出しをつけて分けます（並び順は、サポートチーム管理と同じ。兼務している人は、それぞれのチームに出ます）",
    big_category: "大カテゴリーごとに、見出しをつけて分けます（並び順は、大カテゴリーの設定で決めた順）",
  };
  const changed = sort !== defaults.sort || group !== defaults.group;
  return (
    <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
      <ChoiceGroup icon="↕️" title="並び順" value={sort} options={sortOptions} hint={sortHints[sort]} onChange={onSort} />
      <ChoiceGroup icon="🗂️" title="分け方" value={group} options={groupOptions} hint={groupHints[group]} onChange={onGroup} />
      {changed && (
        <button type="button" onClick={() => { onSort(defaults.sort); onGroup(defaults.group); }}
          className="justify-self-start text-xs font-medium px-2.5 py-1.5 rounded-full sm:col-span-2 lg:col-span-1"
          style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
          標準の並びに戻す
        </button>
      )}
    </div>
  );
}

/** グループの見出し（分け方を選んだときだけ表示する） */
export function MemberSectionHeader({ label, count }: { label: string; count: number }) {
  return (
    <h2 className="flex items-baseline gap-2 text-sm font-semibold pt-2 pb-1 border-b"
      style={{ color: "var(--color-ink-700)", borderColor: "var(--color-paper-300)", fontFamily: "var(--font-klee)" }}>
      {label}
      <span className="text-xs font-normal" style={{ color: "var(--color-ink-400)" }}>{count}名</span>
    </h2>
  );
}
