// =============================================================
// 自分自身の略歴シート・GAINSシート・1to1シート（マイページで読み込む）の共通部分
//   ・読み込んだだけでは「自分だけ」。「メンバーに公開」にすると、ほかのメンバーが自分の詳細画面で見られる
// =============================================================
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { ProfileSheet, ProfileSheetFields, PublicSelfSheet, SelfSheet, SelfSheetFields, SelfSheetVisibility } from "@shared/types";

export const selfSheetKey = ["self-sheet"] as const;
export const publicSelfSheetKey = (memberId: string) => ["self-sheet", "of", memberId] as const;

/** 自分のシート（なければ null） */
export function useSelfSheet() {
  return useQuery({
    queryKey: selfSheetKey,
    queryFn: () => api.get<{ data: SelfSheet | null }>("/self-sheet"),
    select: (r) => r.data,
  });
}

/** ほかのメンバーのシート（相手が「メンバーに公開」にしているときだけ入っている。なければ null）。admin=true は管理画面用（公開していない人は、管理者にも出ない） */
export function usePublicSelfSheet(memberId: string, enabled = true, admin = false) {
  return useQuery({
    queryKey: admin ? ["admin", ...publicSelfSheetKey(memberId)] : publicSelfSheetKey(memberId),
    queryFn: () => api.get<{ data: PublicSelfSheet | null }>(admin ? `/admin/members/${encodeURIComponent(memberId)}/self-sheet` : `/self-sheet/of/${encodeURIComponent(memberId)}`),
    select: (r) => r.data,
    enabled,
  });
}

export function useSaveSelfSheet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fields: SelfSheetFields | ProfileSheetFields) => api.put<{ data: SelfSheet }>("/self-sheet", { fields }),
    onSuccess: (r) => { qc.setQueryData(selfSheetKey, r); },
  });
}

export function useSetSelfSheetVisibility() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (visibility: SelfSheetVisibility) => api.patch<{ data: SelfSheet }>("/self-sheet/visibility", { visibility }),
    onSuccess: (r) => { qc.setQueryData(selfSheetKey, r); },
  });
}

export function useDeleteSelfSheet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete("/self-sheet"),
    onSuccess: () => { qc.setQueryData(selfSheetKey, { data: null }); },
  });
}

/** 表の表示・編集画面が受け取れる形にする（自分用には無い「1to1した日」「印象」は空にする） */
export function selfToFields(s: SelfSheetFields): ProfileSheetFields {
  return {
    name: s.name, furigana: s.furigana, company: s.company, title: s.title, oneononeDate: "",
    expertise: s.expertise, wantedReferrals: s.wantedReferrals, personality: s.personality, contactInfo: s.contactInfo,
    tags: s.tags, impression: "", supplement: s.supplement, companyUrl: s.companyUrl, companyDescription: s.companyDescription,
  };
}

export function selfToProfileSheet(s: SelfSheet): ProfileSheet {
  return {
    ...selfToFields(s), id: "self", subjectType: "member", subjectId: "",
    companyLookupStatus: "", companyLookupAt: 0, createdAt: s.createdAt, updatedAt: s.updatedAt,
  };
}
