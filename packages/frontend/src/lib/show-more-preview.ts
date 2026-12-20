// 「ほかN件を見る」の一覧（components/show-more-list）で、畳んでいるときに見せる項目の選び方

/** 卵（先頭）とガチョウ（後ろ）が並んだ一覧で、畳んでいるときは、卵・ガチョウをそれぞれ perKind 件ずつ見せる */
export function previewEggsAndGeese(eggCount: number, gooseCount: number, perKind = 2): number[] {
  return [
    ...Array.from({ length: Math.min(eggCount, perKind) }, (_, i) => i),
    ...Array.from({ length: Math.min(gooseCount, perKind) }, (_, i) => eggCount + i),
  ];
}
