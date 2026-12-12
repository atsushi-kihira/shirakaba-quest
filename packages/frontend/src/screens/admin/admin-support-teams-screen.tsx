// =============================================================
// 管理画面 — サポートチーム管理
//   チャプターの運営を支える「役割」を定め、担当するメンバー（兼務できる）とリーダーを割り当てる。
//   役割ごとに、特別な権限や、管理ダッシュボードの機能へのアクセス権を付けられる（役割の全員／リーダーだけ）。
//   ・役割の作成・削除・権限の設定 … 管理者だけ
//   ・担当メンバーの追加・変更・削除 … 管理者と、「サポートチームメンバーの追加・変更・削除」の権限を持つ人
// =============================================================
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Crown, Users, ShieldCheck, Loader2, Search, GripVertical, ChevronUp, ChevronDown } from "lucide-react";
import { api } from "@/lib/api";
import { DialogCloseButton } from "@/components/dialog-close-button";
import { ADMIN_FEATURES, SUPPORT_SPECIAL_PERMISSIONS, adminFeaturePermission, type SupportPermissionScope } from "@shared/support-teams";

type RoleMember = { memberId: string; isLeader: boolean; name: string; emoji: string; bgColor: string; status: string };
type Role = {
  id: string;
  name: string;
  description: string;
  members: RoleMember[];
  permissions: { permission: string; scope: SupportPermissionScope }[];
};
type Candidate = { id: string; name: string; furigana: string; emoji: string; bgColor: string };

const PERMISSION_LABEL = new Map<string, string>([
  ...SUPPORT_SPECIAL_PERMISSIONS.map((p) => [p.key, p.label] as [string, string]),
  ...ADMIN_FEATURES.map((f) => [adminFeaturePermission(f.key), `管理ダッシュボード：${f.label}`] as [string, string]),
]);

function errMessage(e: unknown, fallback: string): string {
  const m = (e as { message?: string } | null)?.message;
  return m && m.length < 120 ? m : fallback;
}

export function AdminSupportTeamsScreen() {
  const qc = useQueryClient();
  const [roleForm, setRoleForm] = useState<Role | "new" | null>(null);
  const [membersFor, setMembersFor] = useState<Role | null>(null);
  const [permsFor, setPermsFor] = useState<Role | null>(null);
  const [deleting, setDeleting] = useState<Role | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "support-teams"],
    queryFn: () => api.get<{ data: { roles: Role[]; canEditRoles: boolean } }>("/admin/support-teams"),
  });
  const roles = data?.data.roles ?? [];
  const canEditRoles = data?.data.canEditRoles ?? false;
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin", "support-teams"] });

  // 並べ替え（ドラッグ、または上下ボタン）。画面は先に並べ替えて、うまくいかなかったときだけ元に戻す
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [handleId, setHandleId] = useState<string | null>(null); // つかむ部分（⠿）に触れている役割だけ、ドラッグできるようにする
  const [reorderError, setReorderError] = useState("");
  const reorder = useMutation({
    mutationFn: (order: string[]) => api.put("/admin/support-teams/reorder", { order }),
    onMutate: async (order) => {
      setReorderError("");
      await qc.cancelQueries({ queryKey: ["admin", "support-teams"] });
      qc.setQueryData<{ data: { roles: Role[]; canEditRoles: boolean } }>(["admin", "support-teams"], (old) => {
        if (!old) return old;
        const byId = new Map(old.data.roles.map((r) => [r.id, r]));
        return { data: { ...old.data, roles: order.map((id) => byId.get(id)).filter((r): r is Role => !!r) } };
      });
    },
    onError: (e) => setReorderError(errMessage(e, "並べ替えを保存できませんでした。もう一度お試しください")),
    onSettled: () => refresh(),
  });
  function moveRole(from: number, to: number) {
    if (from === to || to < 0 || to >= roles.length) return;
    const next = [...roles];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    reorder.mutate(next.map((r) => r.id));
  }
  function resetDrag() { setDragId(null); setDragOverId(null); setHandleId(null); }

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/support-teams/${id}`),
    onSuccess: () => { setDeleting(null); refresh(); },
  });

  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-24 max-w-3xl">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h1 className="text-2xl font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
          🛡️ サポートチーム管理
        </h1>
        {canEditRoles && (
          <button onClick={() => setRoleForm("new")} className="flex items-center gap-1.5 px-4 py-2 rounded-2xl text-sm font-medium text-white" style={{ background: "var(--color-brand)" }}>
            <Plus size={15} /> 役割を追加
          </button>
        )}
      </div>
      <p className="text-xs mb-5" style={{ color: "var(--color-ink-500)" }}>
        チャプターの運営を支える役割と、その担当メンバーを管理します。1人が複数の役割を兼務でき、役割ごとにリーダーを1人置けます。
        {!canEditRoles && "（役割の作成と権限の設定は、管理者だけができます）"}
      </p>

      {isLoading && <div className="flex justify-center py-10"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>}
      {isError && <p className="text-sm" style={{ color: "var(--color-brand)" }}>読み込めませんでした。時間をおいて、もう一度開いてください。</p>}
      {!isLoading && !isError && roles.length === 0 && (
        <div className="card-paper p-6 text-center text-sm" style={{ color: "var(--color-ink-500)" }}>
          まだ役割がありません。{canEditRoles ? "「役割を追加」から、パワーチームコーディネーターなどの役割をつくりましょう。" : "管理者が役割をつくると、ここに表示されます。"}
        </div>
      )}

      {canEditRoles && roles.length > 1 && (
        <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
          左の「⠿」をつかんで上下にドラッグすると、並び順を変えられます（スマホでは、▲▼のボタンで動かせます）。
        </p>
      )}
      {reorderError && <p role="alert" className="text-xs mb-3" style={{ color: "var(--color-brand)" }}>{reorderError}</p>}

      <div className="space-y-4">
        {roles.map((r, idx) => {
          const leader = r.members.find((m) => m.isLeader);
          return (
            <section key={r.id} className="card-paper p-4 rounded-3xl transition-all"
              draggable={canEditRoles && handleId === r.id}
              onDragStart={(e) => { setDragId(r.id); e.dataTransfer.effectAllowed = "move"; }}
              onDragEnd={resetDrag}
              onDragOver={(e) => { if (dragId) { e.preventDefault(); setDragOverId(r.id); } }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId && dragId !== r.id) moveRole(roles.findIndex((x) => x.id === dragId), idx);
                resetDrag();
              }}
              style={{
                opacity: dragId === r.id ? 0.5 : 1,
                outline: dragOverId === r.id && dragId && dragId !== r.id ? "2px solid var(--color-brand)" : undefined,
              }}>
              <div className="flex items-start justify-between gap-2">
                {canEditRoles && roles.length > 1 && (
                  <div className="flex items-center gap-0.5 shrink-0 -ml-1">
                    <span role="img" aria-label="つかんでドラッグすると並べ替えられます" title="つかんでドラッグ"
                      onMouseDown={() => setHandleId(r.id)} onMouseUp={() => setHandleId(null)}
                      className="p-1 cursor-grab" style={{ color: "var(--color-ink-400)" }}>
                      <GripVertical size={18} />
                    </span>
                    <div className="flex flex-col">
                      <button type="button" aria-label={`${r.name}を上へ`} title="上へ" disabled={idx === 0 || reorder.isPending} onClick={() => moveRole(idx, idx - 1)}
                        className="p-0.5 disabled:opacity-30" style={{ color: "var(--color-ink-500)" }}><ChevronUp size={14} /></button>
                      <button type="button" aria-label={`${r.name}を下へ`} title="下へ" disabled={idx === roles.length - 1 || reorder.isPending} onClick={() => moveRole(idx, idx + 1)}
                        className="p-0.5 disabled:opacity-30" style={{ color: "var(--color-ink-500)" }}><ChevronDown size={14} /></button>
                    </div>
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-semibold" style={{ color: "var(--color-ink-900)" }}>{r.name}</h2>
                  {r.description && <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-500)" }}>{r.description}</p>}
                </div>
                {canEditRoles && (
                  <div className="flex gap-1.5 shrink-0">
                    <button onClick={() => setRoleForm(r)} aria-label="名前を変更" className="p-2 rounded-xl" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}><Pencil size={14} /></button>
                    <button onClick={() => setDeleting(r)} aria-label="役割を削除" className="p-2 rounded-xl" style={{ background: "var(--color-paper-200)", color: "var(--color-brand)" }}><Trash2 size={14} /></button>
                  </div>
                )}
              </div>

              <div className="mt-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium flex items-center gap-1" style={{ color: "var(--color-ink-600)" }}><Users size={13} /> 担当メンバー（{r.members.length}名）</span>
                  <button onClick={() => setMembersFor(r)} className="text-xs px-3 py-1 rounded-full font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>メンバーを編集</button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {r.members.length === 0 && <span className="text-xs" style={{ color: "var(--color-ink-400)" }}>まだ担当がいません</span>}
                  {r.members.map((m) => (
                    <span key={m.memberId} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs"
                      style={{ background: m.isLeader ? "rgba(212,160,59,0.2)" : "var(--color-paper-200)", color: "var(--color-ink-800)" }}>
                      {m.isLeader ? <Crown size={11} style={{ color: "var(--color-accent-dk)" }} /> : <span>{m.emoji}</span>}{m.name}
                      {m.isLeader && <span className="font-semibold" style={{ color: "var(--color-accent-dk)" }}>リーダー</span>}
                    </span>
                  ))}
                </div>
                {!leader && r.members.length > 0 && <p className="text-[11px] mt-1.5" style={{ color: "var(--color-brand)" }}>リーダーが決まっていません</p>}
              </div>

              <div className="mt-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium flex items-center gap-1" style={{ color: "var(--color-ink-600)" }}><ShieldCheck size={13} /> 付いている権限</span>
                  {canEditRoles && <button onClick={() => setPermsFor(r)} className="text-xs px-3 py-1 rounded-full font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>権限を設定</button>}
                </div>
                {r.permissions.length === 0 ? (
                  <span className="text-xs" style={{ color: "var(--color-ink-400)" }}>特別な権限はありません</span>
                ) : (
                  <ul className="space-y-1">
                    {r.permissions.map((p) => (
                      <li key={p.permission} className="text-xs flex items-center gap-2" style={{ color: "var(--color-ink-700)" }}>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap" style={{ background: p.scope === "leader" ? "rgba(212,160,59,0.25)" : "rgba(90,140,92,0.2)", color: "var(--color-ink-800)" }}>
                          {p.scope === "leader" ? "リーダーのみ" : "メンバー全員"}
                        </span>
                        {PERMISSION_LABEL.get(p.permission) ?? p.permission}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {roleForm && <RoleFormModal role={roleForm === "new" ? null : roleForm} onClose={() => setRoleForm(null)} onSaved={() => { setRoleForm(null); refresh(); }} />}
      {membersFor && <MembersModal role={membersFor} onClose={() => setMembersFor(null)} onSaved={() => { setMembersFor(null); refresh(); }} />}
      {permsFor && <PermissionsModal role={permsFor} onClose={() => setPermsFor(null)} onSaved={() => { setPermsFor(null); refresh(); }} />}
      {deleting && (
        <Modal onClose={() => !remove.isPending && setDeleting(null)} title="役割を削除しますか？">
          <p className="text-sm mb-4" style={{ color: "var(--color-ink-700)" }}>
            「{deleting.name}」を削除すると、担当メンバーの割り当てと、この役割で付いていた権限も、すべてなくなります。元に戻せません。
          </p>
          {remove.isError && <p className="text-xs mb-3" style={{ color: "var(--color-brand)" }}>{errMessage(remove.error, "削除できませんでした")}</p>}
          <div className="flex gap-2">
            <button onClick={() => setDeleting(null)} disabled={remove.isPending} className="flex-1 py-2.5 rounded-2xl text-sm font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>やめる</button>
            <button onClick={() => remove.mutate(deleting.id)} disabled={remove.isPending} className="flex-1 py-2.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-1.5 disabled:opacity-60" style={{ background: "var(--color-brand)" }}>
              {remove.isPending && <Loader2 size={14} className="animate-spin" />}削除する
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={onClose}>
      <div className="card-paper p-5 w-full max-w-md rounded-3xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2 mb-3">
          <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{title}</h2>
          <DialogCloseButton onClick={onClose} />
        </div>
        {children}
      </div>
    </div>
  );
}

function RoleFormModal({ role, onClose, onSaved }: { role: Role | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const save = useMutation({
    mutationFn: () => role
      ? api.patch(`/admin/support-teams/${role.id}`, { name, description })
      : api.post("/admin/support-teams", { name, description }),
    onSuccess: onSaved,
  });
  return (
    <Modal title={role ? "役割の名前を変更" : "役割を追加"} onClose={onClose}>
      <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>役割の名前</label>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} placeholder="例：パワーチームコーディネーター" className="w-full px-3 py-2 rounded-xl border text-sm mb-3" style={{ borderColor: "var(--color-paper-300)" }} />
      <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>役割の説明（任意）</label>
      <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} className="w-full px-3 py-2 rounded-xl border text-sm mb-3" style={{ borderColor: "var(--color-paper-300)" }} />
      {save.isError && <p className="text-xs mb-3" style={{ color: "var(--color-brand)" }}>{errMessage(save.error, "保存できませんでした")}</p>}
      <div className="flex gap-2">
        <button onClick={onClose} disabled={save.isPending} className="flex-1 py-2.5 rounded-2xl text-sm font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>キャンセル</button>
        <button onClick={() => save.mutate()} disabled={save.isPending || !name.trim()} className="flex-1 py-2.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-1.5 disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
          {save.isPending && <Loader2 size={14} className="animate-spin" />}保存する
        </button>
      </div>
    </Modal>
  );
}

function MembersModal({ role, onClose, onSaved }: { role: Role; onClose: () => void; onSaved: () => void }) {
  const [selected, setSelected] = useState<Set<string>>(new Set(role.members.map((m) => m.memberId)));
  const [leaderId, setLeaderId] = useState<string | null>(role.members.find((m) => m.isLeader)?.memberId ?? null);
  const [q, setQ] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "support-teams", "candidates"],
    queryFn: () => api.get<{ data: Candidate[] }>("/admin/support-teams/candidates"),
  });
  const all = data?.data ?? [];
  const list = all.filter((m) => !q.trim() || m.name.includes(q.trim()) || m.furigana.includes(q.trim()));
  const save = useMutation({
    mutationFn: () => api.put(`/admin/support-teams/${role.id}/members`, {
      members: [...selected].map((memberId) => ({ memberId, isLeader: memberId === leaderId })),
    }),
    onSuccess: onSaved,
  });
  const toggle = (id: string) => setSelected((p) => {
    const n = new Set(p);
    if (n.has(id)) { n.delete(id); if (leaderId === id) setLeaderId(null); } else n.add(id);
    return n;
  });
  return (
    <Modal title={`${role.name}の担当メンバー`} onClose={onClose}>
      <div className="relative mb-2">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-ink-400)" }} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前で探す" className="w-full pl-8 pr-3 py-2 rounded-xl border text-sm" style={{ borderColor: "var(--color-paper-300)" }} />
      </div>
      <p className="text-[11px] mb-1.5" style={{ color: "var(--color-ink-500)" }}>チェックで担当にします。👑でリーダーを1人選べます（兼務は、ほかの役割でも選べます）。</p>
      <div className="rounded-xl p-1.5 mb-3 max-h-72 overflow-y-auto" style={{ background: "var(--color-paper-200)" }}>
        {isLoading && <div className="flex justify-center py-4"><Loader2 size={18} className="animate-spin" /></div>}
        {list.map((m) => {
          const on = selected.has(m.id);
          return (
            <div key={m.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm" style={{ color: "var(--color-ink-800)" }}>
              <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                <input type="checkbox" checked={on} onChange={() => toggle(m.id)} />
                <span>{m.emoji}</span><span className="truncate">{m.name}</span>
              </label>
              {on && (
                <button type="button" onClick={() => setLeaderId(leaderId === m.id ? null : m.id)} aria-label="リーダーにする" title="リーダーにする"
                  className="p-1.5 rounded-full" style={{ background: leaderId === m.id ? "var(--color-accent)" : "var(--color-paper-100)", color: leaderId === m.id ? "white" : "var(--color-ink-400)" }}>
                  <Crown size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {save.isError && <p className="text-xs mb-3" style={{ color: "var(--color-brand)" }}>{errMessage(save.error, "保存できませんでした")}</p>}
      <div className="flex gap-2">
        <button onClick={onClose} disabled={save.isPending} className="flex-1 py-2.5 rounded-2xl text-sm font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>キャンセル</button>
        <button onClick={() => save.mutate()} disabled={save.isPending} className="flex-1 py-2.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-1.5 disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
          {save.isPending && <Loader2 size={14} className="animate-spin" />}保存する
        </button>
      </div>
    </Modal>
  );
}

type ScopeChoice = "none" | SupportPermissionScope;

function PermissionsModal({ role, onClose, onSaved }: { role: Role; onClose: () => void; onSaved: () => void }) {
  const [choice, setChoice] = useState<Record<string, ScopeChoice>>(
    Object.fromEntries(role.permissions.map((p) => [p.permission, p.scope]))
  );
  const save = useMutation({
    mutationFn: () => api.put(`/admin/support-teams/${role.id}/permissions`, {
      permissions: Object.entries(choice).filter(([, v]) => v !== "none").map(([permission, scope]) => ({ permission, scope })),
    }),
    onSuccess: onSaved,
  });
  const row = (key: string, label: string, description?: string) => (
    <div key={key} className="py-2 border-b last:border-b-0" style={{ borderColor: "var(--color-paper-300)" }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm" style={{ color: "var(--color-ink-800)" }}>{label}</span>
        <select value={choice[key] ?? "none"} onChange={(e) => setChoice((p) => ({ ...p, [key]: e.target.value as ScopeChoice }))}
          className="text-xs px-2 py-1.5 rounded-lg border shrink-0" style={{ borderColor: "var(--color-paper-300)", background: "white" }}>
          <option value="none">付けない</option>
          <option value="all">メンバー全員</option>
          <option value="leader">リーダーのみ</option>
        </select>
      </div>
      {description && <p className="text-[11px] mt-0.5" style={{ color: "var(--color-ink-500)" }}>{description}</p>}
    </div>
  );
  return (
    <Modal title={`${role.name}の権限`} onClose={onClose}>
      <p className="text-xs font-semibold mb-1" style={{ color: "var(--color-ink-700)" }}>特別な権限</p>
      <div className="mb-4">{SUPPORT_SPECIAL_PERMISSIONS.map((p) => row(p.key, p.label, p.description))}</div>
      <p className="text-xs font-semibold mb-1" style={{ color: "var(--color-ink-700)" }}>管理ダッシュボードの機能へのアクセス</p>
      <p className="text-[11px] mb-1" style={{ color: "var(--color-ink-500)" }}>付けた機能は、その人の「マイページ」の下の「管理ダッシュボードへ」から開けます。</p>
      <div className="mb-3">{ADMIN_FEATURES.map((f) => row(adminFeaturePermission(f.key), f.label))}</div>
      {save.isError && <p className="text-xs mb-3" style={{ color: "var(--color-brand)" }}>{errMessage(save.error, "保存できませんでした")}</p>}
      <div className="flex gap-2">
        <button onClick={onClose} disabled={save.isPending} className="flex-1 py-2.5 rounded-2xl text-sm font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>キャンセル</button>
        <button onClick={() => save.mutate()} disabled={save.isPending} className="flex-1 py-2.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-1.5 disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
          {save.isPending && <Loader2 size={14} className="animate-spin" />}保存する
        </button>
      </div>
    </Modal>
  );
}
