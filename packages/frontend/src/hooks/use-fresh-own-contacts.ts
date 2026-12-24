// =============================================================
// 自分の外部人脈の一覧の取得。人脈に登録する前の確認では、画面を開くたびに取り直す
// =============================================================
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { PickableContact } from "@/components/external-contact-select";

export const ownContactsQuery = {
  queryKey: ["collab", "contacts", "for-guests"],
  queryFn: () => api.get<{ data: PickableContact[] }>("/collab/contacts"),
};

/**
 * 登録済みの方かどうかを調べるための一覧。取り終えるまで ready は false
 * （調べ終わる前に登録して、同じ方が2件になるのを防ぐ）
 */
export function useFreshOwnContacts() {
  const query = useQuery({ ...ownContactsQuery, refetchOnMount: "always" });
  return {
    contacts: query.data?.data ?? [],
    // isSuccess も見る（失敗のあとの取り直し中は、結果がないのに isFetchedAfterMount が true になる）
    ready: query.isFetchedAfterMount && query.isSuccess,
    failed: query.isError && !query.isFetching,
    retry: () => { void query.refetch(); },
  };
}
