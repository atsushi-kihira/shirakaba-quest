// =============================================================
// 外部人脈の「SNSのつながり」（Facebookメッセンジャー・LinkedIn・LINE）
// その人を見分けられるURLまたはIDを、自由な文字で1つずつ登録する。メールアドレスと同じく、登録した本人にだけ見える。
// =============================================================

export const SNS_MAX_LENGTH = 300;

export type SnsInput = { snsMessenger?: string | null; snsLinkedin?: string | null; snsLine?: string | null };
export type SnsValues = { snsMessenger: string | null; snsLinkedin: string | null; snsLine: string | null };

/** 前後の空白を取り、空なら null、長すぎれば切り詰める */
export function cleanSns(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, SNS_MAX_LENGTH) : null;
}

/** 新しく登録するとき用（送られてこなかった項目は null） */
export function snsForInsert(body: SnsInput): SnsValues {
  return { snsMessenger: cleanSns(body.snsMessenger), snsLinkedin: cleanSns(body.snsLinkedin), snsLine: cleanSns(body.snsLine) };
}

/** 更新するとき用（送られてこなかった項目は、変えない。空欄で送られたら、消す） */
export function snsForPatch(body: SnsInput): Partial<SnsValues> {
  return {
    ...(body.snsMessenger !== undefined && { snsMessenger: cleanSns(body.snsMessenger) }),
    ...(body.snsLinkedin !== undefined && { snsLinkedin: cleanSns(body.snsLinkedin) }),
    ...(body.snsLine !== undefined && { snsLine: cleanSns(body.snsLine) }),
  };
}
