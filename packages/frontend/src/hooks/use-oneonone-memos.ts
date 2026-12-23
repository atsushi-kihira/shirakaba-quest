// =============================================================
// 1to1メモ（自分だけが見られる）の読み込みと保存
// =============================================================
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { OneOnOneMemo, OneOnOneMemoKind } from "@shared/oneonone-memo";

export function useOneOnOneMemo(kind: OneOnOneMemoKind, refId: string): {
  body: string;
  /** 読み込みが済むまでは false。書き始めると、今あるメモを消してしまうので、入力させない */
  ready: boolean;
  failed: boolean;
} {
  const { data, isError } = useQuery({
    queryKey: ["oneonone-memos"],
    queryFn: () => api.get<{ data: OneOnOneMemo[] }>("/oneonone-memos"),
    staleTime: 30_000,
  });
  return {
    body: data?.data.find((m) => m.kind === kind && m.refId === refId)?.body ?? "",
    ready: !!data,
    failed: isError && !data,
  };
}

/** 削除の確認に足す一言。メモを書いている1to1のときだけ返す */
export function useMemoDeleteNote(): (kind: OneOnOneMemoKind, refId: string) => string {
  const { data } = useQuery({
    queryKey: ["oneonone-memos"],
    queryFn: () => api.get<{ data: OneOnOneMemo[] }>("/oneonone-memos"),
    staleTime: 30_000,
  });
  return (kind, refId) => data?.data.some((m) => m.kind === kind && m.refId === refId)
    ? "\n（この1to1に書いた1to1メモも見られなくなります）" : "";
}

export function useSaveOneOnOneMemo(kind: OneOnOneMemoKind, refId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api.put("/oneonone-memos", { kind, refId, body }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["oneonone-memos"] }),
        qc.invalidateQueries({ queryKey: ["oneonone-history"] }),
      ]);
    },
  });
}
