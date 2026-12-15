-- アドバイス観点（MTLR・トレーニングレポートのアドバイスの元になる、編集できる知見）。
-- 管理ダッシュボードの「アドバイス観点」画面で、文章・条件・対象を直したり、追加・削除したりできる。
-- 初期の観点は、「新メンバー スコア分析」（2026年11月・メンターコーディネーターチーム資料）と、ビジターを呼べない人への声かけから作った。
CREATE TABLE IF NOT EXISTS advice_viewpoints (
  id TEXT PRIMARY KEY,
  domain TEXT NOT NULL,                       -- 'mtlr' | 'training'
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '💡',
  kind TEXT NOT NULL DEFAULT 'info',          -- 'good' | 'next' | 'watch' | 'info'
  condition_key TEXT NOT NULL DEFAULT 'always',
  threshold REAL,
  target TEXT NOT NULL DEFAULT 'all',         -- 'all' | 'new' | 'veteran'
  score_min INTEGER,                          -- MTLRだけ。スコアがこの点数以上の人だけ
  score_max INTEGER,                          -- MTLRだけ。スコアがこの点数未満の人だけ
  visibility TEXT NOT NULL DEFAULT 'member',  -- 'member'（本人にも見せる） | 'admin'（運営だけ）
  note TEXT NOT NULL DEFAULT '',              -- 運営用のメモ（出典・根拠）。本人には見せない
  enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_advice_viewpoints_domain ON advice_viewpoints (domain, sort_order);

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-four-items', 'mtlr', '65点の壁は、地道にできる4項目で超えられます', '出席（10点）・リファーラル（25点）・1to1（20点）・CEU（10点）の4つを満点にすると、合計65点になります。ビジターやサンキュー金額がなくても、65点は超えられます（ビジターは、これとは別に、いつからでも+5点を狙えます）。
いまの4項目は{score4}点で、満点まであと{gap4}点です。4項目を満点にすると、スコアは{scoreAfter4}点になる計算です（ほかの項目は今のまま）。', '🧱', 'next', 'four_items_gap', 1, 'all', NULL, 70, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.3・p.13「65点の壁＝地道に取れる4項目の満点」', 1, 10, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-weekly-targets', 'mtlr', '毎週の目安', '・リファーラル：毎週1.5件を目標に（2回に1回は2件を紹介）
・CEU：毎週1本、トレーニングかフォーラムに参加
・出席：欠席するときは、必ず代理出席を立てる
・1to1：相手に「紹介してほしい方」を必ず聞く
・BNIコネクト：全項目を、毎週、漏れなく入力する', '🗒️', 'info', 'always', NULL, 'all', NULL, NULL, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.14「新メンバー共通の週次目安」（新メンバーに限らず、全員に出す）', 1, 20, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-why-score', 'mtlr', 'スコアを上げる意味', '70点（グリーン）になっても、直接もらえるものはありません。それでも上げる意味は3つあります。
① 信頼と存在感が高まる：グリーンメンバーとして認められ、チャプターの中での信頼と存在感が高まります。
② 活動を客観的に振り返れる：他のメンバーへの貢献（サンキュー金額・リファーラル）、BNIの仕組みの理解（CEU）、他のメンバーの事業の理解（1to1）を、数字で確認できます。
③ チャプターが強くなり、自分も与えられる：グリーンが増える → メンバーが増えてチャプターが強くなる → 自分にもリファーラルが与えられる、という流れです。', '🌈', 'info', 'always', NULL, 'all', NULL, 70, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.2「トラフィックライトのスコアを上げることの意味」', 1, 30, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-ceu', 'mtlr', 'CEUは、週1本のトレーニング・フォーラムを目標に', 'CEUは、週に0.5を超えるペースで満点（10点）です。いまは週{weeklyCeu}です。
トレーニングやメンバーズフォーラムへの参加が、CEUになります。他のチャプターのメンバーとも交流できるので、1to1だけでは会えない人脈が広がり、リファーラルにもつながります。毎週1本を目標にしてみましょう。', '📚', 'next', 'ceu_not_full', NULL, 'all', NULL, NULL, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.5・p.14（CEUが満点未満は7名中5名。トレーニングは他チャプターとの交流にも使える）', 1, 40, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-referral-network', 'mtlr', 'リファーラルは、1to1だけでなく、トレーニングの場でも広げましょう', 'リファーラルは、いまは週{weeklyReferrals}件です（満点は週1.25件のペース）。
1to1で相手の事業を知るだけでなく、トレーニングなどの場で人脈を広げると、紹介できる相手が増えます。まずは毎週1.5件を目標に、2回に1回は2件の紹介を目指しましょう。
【次の一歩】LinkedInなどで新しく知り合った方を、外部人脈に登録しましょう。登録した方の詳細画面で、「メンバーの誰に紹介できそうか」の「AIでさがす」を使うと、紹介できそうなメンバーが見つかります。あわせて、ビジター招待候補にも入れて、どの定例会にお誘いするか、計画を立てましょう。', '🌐', 'next', 'referrals_not_full', NULL, 'all', NULL, NULL, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.5「1to1だけでなくトレーニングでの人脈を広げる活動が必要」（新メンバーに限らず、全員に出す）。次の一歩（外部人脈の登録・AI検索・ビジター招待の計画）を追記', 1, 50, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-1to1-referral', 'mtlr', '1to1が、リファーラルにつながっていません', '1to1の回数は十分ですが、リファーラルは週{weeklyReferrals}件にとどまっています。次の2点を確認してみましょう。
・1to1で、相手が「紹介してほしい方」を、具体的に聞き出せているか
・渡したリファーラルを、BNIコネクトに入力し忘れていないか（内与・外与の入力漏れ）
聞き出すコツは、「どんな方に出会えたら、いちばん嬉しいですか？」と、場面や職種まで聞くことです。
【次の一歩】LinkedInなどで新しく知り合った方を、外部人脈に登録しましょう。登録した方の詳細画面で、「メンバーの誰に紹介できそうか」の「AIでさがす」を使うと、紹介できそうなメンバーが見つかります。あわせて、ビジター招待候補にも入れて、どの定例会にお誘いするか、計画を立てましょう。', '🤝', 'watch', 'onetoone_not_converted', 15, 'all', NULL, NULL, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.6・p.11・p.12（1to1は十分なのにリファーラルが週0.6〜0.7件の人がいる）', 1, 60, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-outrate', 'mtlr', '内与が中心です。外与も増やしましょう', '渡したリファーラルのうち、外与（チャプター外の知人や企業をメンバーに紹介したもの）は{outRate}%です。
内与は、自分がメンバーのお客様になることで、メンバーのサービスを深く知る大切な行動です。ただ、内与が多いとサンキュー金額は少額になりがちです。チャプター外のお客様のご紹介（外与）を意識すると、メンバーへの貢献度が高まります。', '🏢', 'info', 'out_rate_below', 40, 'all', NULL, NULL, 'member', '以前から出していた「内与が中心です」のアドバイスを、観点に移したもの。新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.7「内与が外与を大きく上回る人は、質の高い紹介を出せず苦しんでいる可能性」', 1, 70, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-ratio-member-1', 'mtlr', 'これまでの貢献は十分です。次は「与えられる」番です', '渡したリファーラルは{given}件、もらったのは{received}件です（もらった数÷渡した数＝{ratio}。目安は1.0です）。
まず、これまでの貢献は、チャプターにとって、とても大きなものです。リファーラルを受け取るには、信頼関係が必要で、時間がかかります。焦らなくて大丈夫です。
・1to1は「聞く」だけで終わらせず、GAINS（目標・実績・関心・人脈・スキル）を使って、自分の実績や強みを、具体的な事例で話しましょう。
・自分のお客様と重なる層のメンバーとの1to1を優先して、「私のお客様は、こういう方です」と伝えましょう。リファーラルの5〜6割は、コンタクトサークル（関連する業種の仲間）から出ると言われています。', '🎁', 'next', 'ratio_low', 0.5, 'all', NULL, NULL, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.16（与えられにくいメンバーへのアドバイス①〜③。出典：運営マニュアル p.67・p.102・p.123）', 1, 80, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-ratio-member-2', 'mtlr', '紹介してもらいやすい人になる3つのコツ', '・ウィークリープレゼンで、「誰を」「どんな場面で」紹介してほしいかを、絞って伝えましょう。略歴シートやメインプレゼンも、紹介の見つけ方を伝える場として準備しましょう。
・紹介を受けたときは、進み具合や結果を、紹介してくれた人にこまめに伝えましょう。「この人に紹介すると安心だ」という評判ができます。
・高額や長期の案件が中心なら、診断や相談のような「入口の商品」を用意すると、紹介のハードルが下がります。', '🙏', 'next', 'ratio_low', 0.5, 'all', NULL, NULL, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.17（与えられにくいメンバーへのアドバイス④〜⑥。出典：運営マニュアル p.17・p.119。⑥の入口商品はマニュアル記載なしの実践例）', 1, 90, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-ratio-admin', 'mtlr', '退会リスク：貢献しているのに、与えられていません', '渡した{given}件に対し、もらったのは{received}件（受与比{ratio}）です。貢献しているのに与えられていない状態が続くと、退会につながるおそれがあります。受与比の目安は1.0です。
打ち手：「貢献する」支援だけでなく、「与えられる」支援を。複数のメンバーとの1to1で、その人のビジネスの理解を深めてもらい、チャプターからリファーラルを与える機会を作りましょう。外部リファーラルでの貢献の仕方も、一緒に考えます。', '🚨', 'watch', 'ratio_low', 0.5, 'all', NULL, NULL, 'admin', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.7・p.8・p.15（退会リスク。最優先でフォロー）', 1, 100, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-ratio-admin-high', 'mtlr', 'スコアが高くても要注意：与えられていません', 'スコアは{score}点と高いですが、渡した{given}件に対し、もらったのは{received}件（受与比{ratio}）です。与えられない状態が続くと、退会につながるおそれがあります。
スコアの指導は不要です。プレゼンや1to1で、ビジネスを知ってもらい、与えられる機会を作りましょう。パーソナルメンターへの相談も有効です。', '⚠️', 'watch', 'ratio_low', 0.5, 'all', 65, NULL, 'admin', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.8・p.15（赤澤さん 91点・受与比0.10の例）', 1, 110, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-newmember-tell', 'mtlr', '新メンバーへの伝え方', '「点数のため」ではなく、「貢献すれば自分も与えられる」の順で伝えましょう。
4項目（出席・リファーラル・1to1・CEU）の取り組みと並べて、ビジター招待も、入会時に作った「40人リスト」の見直しから、早めに声をかけると、無理なくグリーン（70点）に近づきます。', '🧭', 'info', 'always', NULL, 'new', NULL, 70, 'admin', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.2・p.14', 1, 120, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-visitors-zero', 'mtlr', 'ビジター招待は、最初の1名から', '直近6か月のビジターは0名です。1名招待できると、+5点になります。ビジターは、4項目（出席・リファーラル・1to1・CEU）と並行して、いつからでも始められます。
まずは、入会時に作った「40人リスト」を、見直してみましょう。
・リストの中から、いま「この人にチャプターを見てほしい」と思える方を、1人だけ選ぶ
・「営業」ではなく、「一度、見学に来てみませんか？」と、気軽に声をかける
・見学に来てくれた日は、受付から着席まで、そばについて案内する
それでもなかなか進まないときは、倉橋さんの[LinkedIn活用ビジター招待ワークショップ](https://v0-website-redesign-ei.vercel.app/)の受講がおすすめです。ワークショップを受けたあとも、次の一歩は同じです。
【次の一歩】LinkedInなどで新しく知り合った方を、外部人脈に登録しましょう。登録した方の詳細画面で、「メンバーの誰に紹介できそうか」の「AIでさがす」を使うと、紹介できそうなメンバーが見つかります。あわせて、ビジター招待候補にも入れて、どの定例会にお誘いするか、計画を立てましょう。', '🚪', 'next', 'visitors_zero', NULL, 'veteran', NULL, NULL, 'member', 'ビジターを呼べない人が増えているため追加。入会時に作った「40人リスト」の見直しを最初の一歩にする。それでも進まない人には、倉橋さんのワークショップを案内する。新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.6「ビジターは7名中5名が0。1名招待するだけで+5点」', 1, 130, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-visitors-streak', 'mtlr', 'ビジターが、続けて0名です。まず「40人リスト」を見直してみましょう', 'ビジターは満点が25点と、リファーラルと並んで、いちばん配点が大きい項目です。声をかける相手が見つからないときは、入会時に作った「40人リスト」を、もう一度、開いてみましょう。
・入会してから、状況が変わった方（役職・事業・お悩み）がいないか、見直す
・まだ声をかけていない方を、1人だけ選ぶ
・1to1の最後に、「このチャプターを見てみたい方は、周りにいませんか？」と、仲間に相談してみる
・すでに断られたときは、理由（日程・業種・どんな場か分からない、など）を聞いておく。次に声をかけるときのヒントになります
それでも、ビジター招待がなかなか進まない方には、倉橋さんの[LinkedIn活用ビジター招待ワークショップ](https://v0-website-redesign-ei.vercel.app/)の受講をおすすめします。ワークショップを受けたあとも、次の一歩は同じです。
【次の一歩】LinkedInなどで新しく知り合った方を、外部人脈に登録しましょう。登録した方の詳細画面で、「メンバーの誰に紹介できそうか」の「AIでさがす」を使うと、紹介できそうなメンバーが見つかります。あわせて、ビジター招待候補にも入れて、どの定例会にお誘いするか、計画を立てましょう。', '🧩', 'watch', 'visitors_zero_streak', 3, 'all', NULL, NULL, 'member', '以前から出していた「ビジターが3回続けて0名です」を観点に移して、詳しくしたもの。ビジターを呼べない人が増えているため。「40人リスト」の見直し→それでも進まなければワークショップ、の順で案内する。', 1, 140, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-mtlr-visitors-new', 'mtlr', '新メンバーのビジター招待は、入会時の「40人リスト」から', '直近6か月のビジターは0名です。1名招待できると+5点で、チャプターへの大きな貢献になります。ビジターは、4項目（出席・リファーラル・1to1・CEU）と並行して、いつからでも始められます。
入会時に作った「40人リスト」を開いて、「この方なら、チャプターを見てほしい」と思える方を、1人だけ選んでみましょう。1to1で仲間の事業を知るたびに、「このメンバーのお客様になりそうな方」が、リストの中に見つかることもあります。
声のかけ方は、「一度、見学に来てみませんか？」と、気軽に誘うので大丈夫です。
それでもなかなか進まないときは、倉橋さんの[LinkedIn活用ビジター招待ワークショップ](https://v0-website-redesign-ei.vercel.app/)の受講がおすすめです。ワークショップを受けたあとも、次の一歩は同じです。
【次の一歩】LinkedInなどで新しく知り合った方を、外部人脈に登録しましょう。登録した方の詳細画面で、「メンバーの誰に紹介できそうか」の「AIでさがす」を使うと、紹介できそうなメンバーが見つかります。あわせて、ビジター招待候補にも入れて、どの定例会にお誘いするか、計画を立てましょう。', '🌱', 'next', 'visitors_zero', NULL, 'new', NULL, NULL, 'member', '呼べない人が増えているため追加。新メンバー向けの入口の声かけ（新メンバー以外には「ビジター招待は、最初の1名から」が出ます）。', 1, 150, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-ceu', 'training', 'トレーニングは、CEUにも、人脈づくりにもなります', 'トレーニングを受けると、メンバートラフィックライトレポートの「CEU」（最大10点）になります。目標は、毎週1本のトレーニングかフォーラム参加です。
他のチャプターのメンバーとも出会えるので、1to1だけでは会えない人脈が広がり、外部リファーラルにもつながります。
基本の講座の受講率は、いま{journeyRate}%（{journeyTaken}／{journeyTotal}講座）です。', '🎓', 'next', 'journey_rate_below', 60, 'all', NULL, NULL, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.5・p.14（CEUが満点未満の人が多い。トレーニングは他チャプターとの交流にも使える）', 1, 10, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-ks', 'training', '1to1を、リファーラルにつなげる講座があります', 'キースキルズの「1to1」「リファーラル」の講座では、相手の「紹介してほしい方」を聞き出して、リファーラルにつなげる具体的なやり方を学べます。
1to1の回数は足りているのに、リファーラルが増えない人に、とくにおすすめです。
【次の一歩】LinkedInなどで新しく知り合った方を、外部人脈に登録しましょう。登録した方の詳細画面で、「メンバーの誰に紹介できそうか」の「AIでさがす」を使うと、紹介できそうなメンバーが見つかります。あわせて、ビジター招待候補にも入れて、どの定例会にお誘いするか、計画を立てましょう。', '🤝', 'next', 'ks_1to1_referral_missing', NULL, 'all', NULL, NULL, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.6・p.12（1to1はしているのにリファーラルにつながっていない人への支援）', 1, 20, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-chapter-visitors', 'training', 'ビジターを呼ぶことに迷っている人へ', 'まずは、入会時に作った「40人リスト」を見直してみましょう。「チャプター」の講座では、ビジターの呼び方が分かり、仲間とも目線がそろいます。受講してみましょう。
ビジターを1名迎えられると、メンバートラフィックライトレポートのビジター項目で、+5点です。
それでもビジター招待がなかなか進まない方には、倉橋さんの[LinkedIn活用ビジター招待ワークショップ](https://v0-website-redesign-ei.vercel.app/)の受講もおすすめです。ワークショップを受けたあとも、次の一歩は同じです。
【次の一歩】LinkedInなどで新しく知り合った方を、外部人脈に登録しましょう。登録した方の詳細画面で、「メンバーの誰に紹介できそうか」の「AIでさがす」を使うと、紹介できそうなメンバーが見つかります。あわせて、ビジター招待候補にも入れて、どの定例会にお誘いするか、計画を立てましょう。', '🚪', 'next', 'chapter_missing', NULL, 'all', NULL, NULL, 'member', 'ビジターを呼べない人が増えているため追加。', 1, 30, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-msp', 'training', 'MSPは、メンバー資格とメインプレゼンの土台です', 'MSP（メンバーサクセスプログラム）は、BNIでの活動の土台になる基礎プログラムです。入会から60日以内の修了が必要で、メインプレゼンテーションを担当するための第一の条件にもなっています。
受けると、ネットワーキングとリファーラルマーケティングの基本が分かり、毎週の定例会で何をすればリファーラルにつながるのかが見えてきます。MTLRの「CEU」にもなります。
どうしてよいか分からないときは、メンターコーディネーターに気軽に相談してください。', '🚀', 'next', 'msp_missing', NULL, 'new', NULL, NULL, 'member', '入会初期の最優先講座。入会1年以上の人の「未受講」は、受けたのが古いだけの可能性があるため、新しい人（入会1年未満）だけに出す。内容は、トレーニング講座の説明（shared/training.ts）に沿っている。', 1, 40, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-accelerator', 'training', 'アクセラレーターで、毎週の行動の軸ができます', 'BNIメンバーアクセラレーターは、「BNIを最大限に活用するためのマインドセット」を学ぶ講座です。スキルを学ぶ前に、考え方を整える位置づけです。
Givers Gain® を、自分の毎週の行動（紹介を出す・1to1をする・ビジターを呼ぶ）にどう落とすかが分かると、迷いが減って、何から動けばよいかがはっきりします。入会して間もないうちに受けるほど、効果が出やすい講座です。', '🧭', 'next', 'accelerator_missing', NULL, 'new', NULL, NULL, 'member', '入会から2か月以内が目安の講座。入会1年未満の人にだけ出す。', 1, 50, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-ms-addon', 'training', 'MSアドオンは、キースキルズの下準備になります', 'MSアドオンプログラムは、BNIアカデミーの動画で、キースキルズ・ワークショップの該当モジュールをあらかじめ学べる講座です。空いた時間に動画を見るだけで受けられます。
先に受けておくと、キースキルズ（1to1・ウィークリー・メイン・リファーラル）で何をやるのかがつかめて、事前課題も作りやすくなります。メインプレゼンテーションの順番に入るための条件にもなっています。', '🎬', 'next', 'ms_addon_missing', NULL, 'new', NULL, NULL, 'member', '入会6か月以内が目安（キースキルズの前）。入会1年未満の人にだけ出す。', 1, 60, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-networking', 'training', 'ネットワーキングで、知り合いを「動いてくれる関係」に', 'ネットワーキングスキルの講座は、人脈を「知っている人の集まり」から、いざという時に動いてくれる関係へ育てる方法を学びます。信頼関係の築き方と、生きた人脈のつくり方が中心です。
リファーラルが出にくいと感じている人や、1to1をしても関係が深まらないと感じている人に、とくにおすすめです。受けた内容は、1to1の進め方や、外部人脈とのつながり方にも使えます。', '🌐', 'next', 'networking_missing', NULL, 'all', NULL, NULL, 'member', '入会6か月以内が目安。リファーラルが出にくい人の支援につながる講座。', 1, 70, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-basic', 'training', 'BNIベーシックで、BNIの考え方の全体像をつかめます', 'BNIベーシックは、BNIの理念とリファーラルマーケティング全体をあらためて確認し、リーダーシップとBNIの組織文化を学ぶ講座です。
なぜ毎週の定例会や1to1があるのか、全体のつながりが分かるので、MTLRの各項目（出席・リファーラル・1to1・CEUなど）に取り組む意味が、腹落ちしやすくなります。次の段階の「BNIスタンダード」の土台にもなります。', '📘', 'next', 'basic_missing', NULL, 'all', NULL, NULL, 'member', '入会6か月以内が目安。', 1, 80, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-tlt', 'training', 'チームリーダーズ（TLT）は、毎期の開始前に全員が受けます', 'チームリーダーズトレーニング（TLT）は、チームリーダーとしての役割と責務を理解する講座です。チャプターでは、新しい期の活動が始まる前に、全員が修了する決まりになっています。
自分のチームの中で何を担うかが分かると、チーム内の連携がスムーズになり、チャプター全体の活動も回りやすくなります。次の期が始まる前に、日程を確認して申し込みましょう。', '🏁', 'next', 'tlt_missing', NULL, 'all', NULL, NULL, 'member', '毎期の開始前に全員が修了する講座（必須）。', 1, 90, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-ks-weekly', 'training', 'ウィークリープレゼンで、紹介してほしい相手が伝わります', 'キースキルズの「ウィークリープレゼンテーション」では、白樺チャプターの持ち時間（30秒）の中で、仕事と「紹介してほしい相手」をどう伝えるかを、言葉にしていきます。
毎週の30秒が具体的になると、仲間が「あの人に紹介できるかも」と思い出しやすくなり、より質の高いリファーラルを受け取れるようになります。いま紹介が少ないと感じている人に、効果が出やすい講座です。
事前課題（WPプランニング用ドキュメント）があるので、受講日から逆算して、早めに準備を始めましょう。', '🎤', 'next', 'ks_weekly_missing', NULL, 'all', NULL, NULL, 'member', '入会3〜6か月目が目安。受け取るリファーラルを増やしたい人向け。', 1, 100, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-ks-main', 'training', 'メインプレゼンを、仲間が紹介しやすい内容に', 'キースキルズの「メインプレゼンテーション」では、自分のUSP（ユニークセリングプロポジション）を自己分析して、影響力の輪をチャプターの外へ広げる方法を学びます。
仲間が「どんな人を紹介すればよいか」をつかみやすいプレゼンになるので、リファーラルを受け取る機会が増えます。順番が回ってくる前に受けておくと安心です。
事前課題があるので、受講日から逆算して、早めに準備を始めましょう。', '🏆', 'next', 'ks_main_missing', NULL, 'all', NULL, NULL, 'member', '入会3〜6か月目が目安。メインプレゼンの順番に入る前に受けたい講座。', 1, 110, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-leader', 'training', '運営・リーダーとして、もう一歩進みたい方へ', 'BNIスタンダード（モジュール1・2）は、主にディレクター、またはディレクターを目指す人向けの講座です。チャプターを運営する側の視点が身につきます。
アンバサダーは、現役メンバーのまま、他チャプターや所属チャプターのサポートに携わる「運営支援側（DNAチーム）」への入り口です。
どちらも、すべてのメンバーの必須ではありません。やってみたい気持ちがあれば、メンターコーディネーターに相談してみてください。', '🧑‍🏫', 'info', 'leader_track', NULL, 'all', NULL, NULL, 'member', '運営・リーダー向けの任意の講座の案内（BNI経験2年以上で、最新のMTLRがグリーンの人）。', 1, 120, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-forum', 'training', 'メンバーズフォーラムへの参加も、CEUに加算できます', 'メンバーズフォーラムへの参加も、CEUに加算できます。CEUの目標は、毎週1本のトレーニングかフォーラム参加です。
フォーラムは、トレーニングレポートの受講率には数えませんが、他のチャプターのメンバーと交流できる貴重な機会です。', '🗣️', 'info', 'always', NULL, 'all', NULL, NULL, 'member', '新メンバー スコア分析（2026年11月・メンターコーディネーターチーム資料） p.14（CEU：毎週1本のトレーニングかフォーラム参加を目標に）', 1, 130, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));

INSERT OR IGNORE INTO advice_viewpoints (id, domain, title, body, icon, kind, condition_key, threshold, target, score_min, score_max, visibility, note, enabled, sort_order, created_at, updated_at)
VALUES ('vp-train-overdue-admin', 'training', '推奨期間を過ぎた講座があります', '入会初期の推奨期間（2か月・6か月以内など）を過ぎても、まだ受けていない講座が{overdueCount}講座あります。次の開催日を一緒に確認して、申し込みを後押ししましょう。', '📣', 'watch', 'overdue_exists', 1, 'new', NULL, NULL, 'admin', '入会初期の声かけの目安。', 1, 140, CAST(strftime('%s','now') AS INTEGER), CAST(strftime('%s','now') AS INTEGER));
