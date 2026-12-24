// =============================================================
// 自分の外部人脈のうち、指定した名前と同姓同名の方
// =============================================================
import { useMemo } from "react";
import { useOwnContacts, type PickableContact } from "@/components/external-contact-select";
import { normalizeContactName } from "@/lib/contact-name";

export function filterSameName(contacts: PickableContact[], name: string): PickableContact[] {
  const key = normalizeContactName(name);
  if (!key) return [];
  return contacts.filter((ct) => normalizeContactName(ct.name) === key);
}

export function useSameNameContacts(name: string): PickableContact[] {
  const contacts = useOwnContacts();
  return useMemo(() => filterSameName(contacts, name), [contacts, name]);
}
