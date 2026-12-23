// =============================================================
// 登録済みの外部人脈から、1人を探して選ぶ部品（名前・会社名で検索）
// 同じ外部の方と繰り返し1to1をするときに、新しい人として入力し直さず、登録済みの人脈を選べるようにする。
// ・外部ゲストの1to1の招待／日程を指定して登録するモーダル … 相手を選ぶ
// ・1to1が終わったあとの「外部人脈に追加」… すでに登録済みの人と結びつける
// =============================================================
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Mail, Plus, Search, X } from "lucide-react";
import { api } from "@/lib/api";

export type PickableContact = {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  specialty: string | null;
  note: string | null;
  visibility: "private" | "existence" | "full";
  /** SNSのつながり（Facebookメッセンジャー・LinkedIn・LINEのURLまたはID） */
  snsMessenger?: string | null;
  snsLinkedin?: string | null;
  snsLine?: string | null;
  /** 'manual' | 'generic' | 'eight' | 'guest'（guest = 外部ゲストの回答から自動で登録された人脈） */
  source?: string;
  /** 関係性（複数） */
  relationships?: string[];
};

/** 自分の外部人脈の一覧（ゲストの指定でも使うので、同じ取得を共有する） */
export function useOwnContacts(): PickableContact[] {
  const { data } = useQuery({
    queryKey: ["collab", "contacts", "for-guests"],
    queryFn: () => api.get<{ data: PickableContact[] }>("/collab/contacts"),
    staleTime: 60_000,
  });
  return data?.data ?? [];
}

const inputStyle = { background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" } as const;

type Props = {
  onPick: (contact: PickableContact) => void;
  /** 見出し（未指定なら、既定の文言） */
  label?: string;
  /** 一覧に出さない人脈 */
  excludeId?: string | null;
};

export function ExternalContactSelect({ onPick, label = "📇 登録済みの外部人脈から選ぶ", excludeId }: Props) {
  const contacts = useOwnContacts();
  const [search, setSearch] = useState("");
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return contacts
      .filter((ct) => ct.id !== excludeId)
      .filter((ct) => `${ct.name} ${ct.company ?? ""}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [contacts, search, excludeId]);

  // 人脈がまだ1件もなければ、選ぶものがないので、何も出さない
  if (contacts.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium" style={{ color: "var(--color-ink-600)" }}>{label}</label>
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-ink-400)" }} />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="名前・会社名で探す"
          className="w-full pl-9 pr-3 py-2.5 rounded-xl text-sm outline-none border" style={inputStyle} />
      </div>
      {search.trim() && matches.length === 0 && (
        <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>「{search.trim()}」に当てはまる人脈がありません。</p>
      )}
      {matches.length > 0 && (
        <div className="space-y-1 max-h-48 overflow-y-auto">
          {matches.map((ct) => (
            <button key={ct.id} type="button" onClick={() => { onPick(ct); setSearch(""); }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left" style={{ background: "var(--color-paper-200)" }}>
              <Plus size={13} style={{ color: "var(--color-brand)" }} />
              <span className="flex-1 min-w-0">
                <span className="text-sm font-medium truncate block" style={{ color: "var(--color-ink-800)" }}>{ct.name}</span>
                {ct.company && <span className="text-xs truncate block" style={{ color: "var(--color-ink-500)" }}>{ct.company}</span>}
              </span>
              {ct.email && <span className="shrink-0 text-xs flex items-center gap-0.5" style={{ color: "var(--color-success)" }}><Mail size={11} />メールあり</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 選んだ人脈を示す表示（外せる） */
export function PickedContactChip({ contact, onClear, note }: { contact: PickableContact; onClear: () => void; note?: string }) {
  return (
    <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl" style={{ background: "rgba(90,140,92,0.1)" }}>
      <span className="text-sm shrink-0">📇</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>
          {contact.name}さん{contact.company ? `（${contact.company}）` : ""}
        </p>
        <p className="text-xs mt-0.5 leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
          {note ?? "登録済みの外部人脈の方です。この1to1が終わったら、この人脈の情報を更新できます。"}
        </p>
      </div>
      <button type="button" onClick={onClear} aria-label="選んだ人脈を外す" className="p-1 shrink-0" style={{ color: "var(--color-ink-400)" }}>
        <X size={14} />
      </button>
    </div>
  );
}
