// =============================================================
// メールテンプレートのデフォルト定義（プレーンテキスト）
// 管理者がDBで上書きしていない場合はここの値を使用する
// =============================================================

export type EmailVar = {
  key: string;
  label: string;
  example: string;
};

export type EmailDefault = {
  emailKey: string;
  label: string;
  category: "auth" | "usp" | "meeting" | "oneonone" | "card" | "scheduler" | "collab" | "broadcast";
  triggerDescription: string;
  enabled: boolean;
  subject: string;
  bodyText: string;
  availableVars: EmailVar[];
  /** "message" = メールとしては送らず、アプリ内で文面を作るときに使うひな形（件名・送信元などは使わない） */
  kind?: "message";
};

/** 1to1のお誘いメッセージ（DM用）の既定文面。申込者のメッセージと重なる部分の調整は、この文面のとおりのときに自動で行う */
export const DM_DEFAULT_BODY = `{{partnerHeading}}お疲れ様です。{{senderName}}です。
{{noteBlock}}大変お忙しいかと思いますが、ぜひ{{partner}}と1to1を実施させていただきたいと思います。お時間をいただけますでしょうか？
よろしければ、以下から{{partner}}のご予定を伺わせてください。

{{url}}

よろしくお願いします。`;

// ── テンプレート定義 ─────────────────────────────────────────
export const EMAIL_DEFAULTS: EmailDefault[] = [

  // ============================================================
  // 認証
  // ============================================================
  {
    emailKey: "otp_login",
    label: "ログインOTP",
    category: "auth",
    triggerDescription: "メンバー・管理者がログインリクエストを送信したとき",
    enabled: true,
    subject: "【{{appTitle}}】ログインコード: {{otpCode}}",
    bodyText: `{{appTitle}} ログインコード

ログインのための確認コードです。

▼ 確認コード（6桁）
{{otpCode}}

※ このコードの有効期限は10分です。
身に覚えのない場合は、このメールを無視してください。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "otpCode", label: "ログインコード（6桁）", example: "123456" },
    ],
  },

  // ============================================================
  // アカウント登録
  // ============================================================
  {
    emailKey: "member_approved",
    label: "メンバー登録承認通知",
    category: "auth",
    triggerDescription: "管理者がメンバーの登録申請を承認したとき（登録者本人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】登録が承認されました",
    bodyText: `{{memberName}} さん

{{appTitle}} へのご登録が承認されました！🎉

下記のURLからログインして、さっそく使い始めましょう。

{{loginUrl}}

ご不明な点はお気軽に管理者へご連絡ください。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "loginUrl", label: "ログインURL", example: "https://shirakaba-quest.pages.dev" },
    ],
  },
  {
    emailKey: "register_email_verify",
    label: "登録時メールアドレス確認",
    category: "auth",
    triggerDescription: "アカウント登録（手入力）でプロフィール入力後、メールアドレス確認のために送信",
    enabled: true,
    subject: "【{{appTitle}}】メールアドレスのご確認",
    bodyText: `{{appTitle}} へのご登録ありがとうございます。

以下のリンクをクリックして、メールアドレスの確認を完了してください。

{{verifyUrl}}

※ このリンクの有効期限は24時間です。
※ ご自身で登録した覚えがない場合は、このメールを無視してください。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "verifyUrl", label: "確認用URL", example: "https://shirakaba-quest.pages.dev/register/verify?token=xxxx" },
    ],
  },

  {
    emailKey: "email_change_verify",
    label: "メールアドレス変更の確認",
    category: "auth",
    triggerDescription: "メンバーがマイページでメールアドレスの変更を申請したとき（新しいメールアドレスに送信）",
    enabled: true,
    subject: "【{{appTitle}}】メールアドレス変更のご確認",
    bodyText: `{{memberName}} さん

{{appTitle}} のメールアドレスを、このアドレスに変更するお申し込みがありました。

変更を完了するには、以下のリンクをクリックしてください。

{{verifyUrl}}

※ このリンクの有効期限は24時間です。
※ リンクをクリックするまでは、これまでのメールアドレスのままです。
※ ご自身で申し込んだ覚えがない場合は、このメールを無視してください。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "verifyUrl", label: "確認用URL", example: "https://shirakaba-quest.pages.dev/email-change/verify?token=xxxx" },
    ],
  },
  {
    emailKey: "email_change_done",
    label: "メールアドレス変更のお知らせ",
    category: "auth",
    triggerDescription: "メールアドレスが変更されたとき（変更前のメールアドレスに送信。管理者が変更した場合も送信）",
    enabled: true,
    subject: "【{{appTitle}}】メールアドレスが変更されました",
    bodyText: `{{memberName}} さん

{{appTitle}} に登録のメールアドレスが、以下のとおり変更されました。

▼ 変更後のメールアドレス
{{newEmail}}

今後のログインや各種のお知らせは、変更後のメールアドレスをご利用ください。

※ 身に覚えのない場合は、お手数ですが管理者までご連絡ください。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "newEmail", label: "変更後のメールアドレス", example: "new@example.com" },
    ],
  },

  // ============================================================
  // USP
  // ============================================================
  {
    emailKey: "usp_request_admin",
    label: "USP申請通知（管理者向け）",
    category: "usp",
    triggerDescription: "メンバーがUSPの申請を送信したとき（管理者全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】新しいUSP申請が届きました：{{uspName}}",
    bodyText: `{{adminName}} さん

{{requesterName}}さん（{{requesterEmail}}）から新しいUSPの申請が届きました。

▼ 申請内容
{{uspEmoji}} {{uspName}}
{{uspDescription}}

管理画面の「USP管理」から承認または却下を行ってください。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "adminName", label: "管理者名", example: "山田 太郎" },
      { key: "requesterName", label: "申請者名", example: "佐藤 花子" },
      { key: "requesterEmail", label: "申請者メール", example: "sato@example.com" },
      { key: "uspEmoji", label: "USP絵文字", example: "⭐" },
      { key: "uspName", label: "USP名", example: "リスク判断力" },
      { key: "uspDescription", label: "USP説明", example: "課題解決のプロフェッショナル" },
    ],
  },
  {
    emailKey: "usp_request_result",
    label: "USP審査結果（申請者向け）",
    category: "usp",
    triggerDescription: "管理者がUSP申請を承認または却下したとき",
    enabled: true,
    subject: "【{{appTitle}}】USP申請の結果：{{uspName}}",
    bodyText: `{{requesterName}} さん

申請されたUSP「{{uspEmoji}} {{uspName}}」の審査結果が届きました。

▼ 審査結果
{{resultLabel}}
{{reviewNote}}

{{resultMessage}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "requesterName", label: "申請者名", example: "佐藤 花子" },
      { key: "uspEmoji", label: "USP絵文字", example: "⭐" },
      { key: "uspName", label: "USP名", example: "リスク判断力" },
      { key: "resultLabel", label: "審査結果ラベル", example: "✅ 承認されました！" },
      { key: "reviewNote", label: "審査コメント（空白可）", example: "すばらしいUSPです" },
      { key: "resultMessage", label: "結果後のメッセージ", example: "ログインしてUSPを選択してください。" },
    ],
  },

  // ============================================================
  // ミーティング
  // ============================================================
  {
    emailKey: "meeting_invitation",
    label: "ミーティング招待（メンバー向け）",
    category: "meeting",
    triggerDescription: "ミーティングが作成・メンバー追加され、対象メンバーに招待が送られるとき",
    enabled: true,
    subject: "【{{appTitle}}】📅 「{{meetingTitle}}」の日程調整に招待されました",
    bodyText: `{{memberName}} さん

{{hostName}}さんから「{{meetingTitle}}」の日程調整に招待されました。{{deadlineStr}}

{{meetingDescription}}

下記のURLから日程を回答してください。
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "招待メンバー名", example: "山田 太郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "meetingDescription", label: "ミーティング説明（空白可）", example: "議題：先月の振り返り" },
      { key: "deadlineStr", label: "回答期限テキスト（空白可）", example: "（回答期限: 2024/7/10）" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_invitation_guest",
    label: "ミーティング招待（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "ミーティング・定例会の主催時に、主催者が外部ゲストとして招待した人（メールアドレスが分かっている人）へ送信",
    enabled: true,
    subject: "【{{appTitle}}】📅 「{{meetingTitle}}」の日程調整に招待されました",
    bodyText: `{{guestName}} さん

{{hostName}}さんから「{{meetingTitle}}」の日程調整にご招待しました。{{deadlineStr}}

{{meetingDescription}}

下記のURLから、ご都合のよい日程を回答してください（ログインは不要です）。
{{scheduleUrl}}

※ このURLはあなた専用です。回答の変更も、同じURLからできます。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "meetingDescription", label: "ミーティング説明（空白可）", example: "議題：先月の振り返り" },
      { key: "deadlineStr", label: "回答期限テキスト（空白可）", example: "（回答期限: 2024/7/10）" },
      { key: "scheduleUrl", label: "ゲスト専用ページURL", example: "https://app.example.com/schedule/xxx" },
    ],
  },
  {
    emailKey: "meeting_response_member",
    label: "日程回答受付（メンバー向け）",
    category: "meeting",
    triggerDescription: "メンバーがミーティングの日程回答を送信したとき（回答者本人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】📅 「{{meetingTitle}}」への回答を受け付けました",
    bodyText: `{{memberName}} さん

「{{meetingTitle}}」への回答を受け付けました。
主催者が日程を確定したらお知らせします。

▼ 回答確認URL
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "回答メンバー名", example: "山田 太郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_response_guest",
    label: "日程回答受付（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "外部ゲストがミーティングの日程回答を初めて送信したとき（ゲスト本人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】📅 「{{meetingTitle}}」への回答を受け付けました",
    bodyText: `{{guestName}} さん

「{{meetingTitle}}」への回答を受け付けました。

▼ 回答確認・変更URL（ブックマーク推奨）
{{scheduleUrl}}

このURLから、回答の変更やミーティングの確定状況をいつでも確認できます。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "scheduleUrl", label: "個人ページURL（ブックマーク用）", example: "https://app.example.com/schedule/xxx" },
    ],
  },
  {
    emailKey: "meeting_confirmed_member",
    label: "日程確定通知（メンバー向け）",
    category: "meeting",
    triggerDescription: "ミーティングの日程が確定したとき（参加メンバー全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】📅 「{{meetingTitle}}」の日程が確定しました",
    bodyText: `{{memberName}} さん

「{{meetingTitle}}」の日程が確定しました！

▼ 確定日時
{{confirmedDate}}
主催：{{hostName}}
{{urlPendingNote}}

▼ 詳細確認URL
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "confirmedDate", label: "確定日時", example: "2024年7月15日(月) 10:00〜11:00" },
      { key: "urlPendingNote", label: "会議URL未定の注記（設定済みなら空）", example: "📹 会議URLは別途お知らせします" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_confirmed_guest",
    label: "日程確定通知（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "ミーティングの日程が確定したとき（外部ゲスト全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】📅 「{{meetingTitle}}」の日程が確定しました",
    bodyText: `{{guestName}} さん

「{{meetingTitle}}」の日程が確定しました！

▼ 確定日時
{{confirmedDate}}
主催：{{hostName}}
{{urlPendingNote}}

▼ 回答確認・変更URL（ブックマーク推奨）
{{scheduleUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "confirmedDate", label: "確定日時", example: "2024年7月15日(月) 10:00〜11:00" },
      { key: "urlPendingNote", label: "会議URL未定の注記（設定済みなら空）", example: "📹 会議URLは別途お知らせします" },
      { key: "scheduleUrl", label: "個人ページURL", example: "https://app.example.com/schedule/xxx" },
    ],
  },
  {
    emailKey: "meeting_details_member",
    label: "ミーティング詳細更新（メンバー向け）",
    category: "meeting",
    triggerDescription: "ミーティングの詳細情報が追加・更新されたとき（参加メンバー全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】📋 「{{meetingTitle}}」に詳細情報が追加されました",
    bodyText: `{{memberName}} さん

「{{meetingTitle}}」に詳細情報が追加されました。

▼ 詳細
{{details}}

主催：{{hostName}}

▼ 確認URL
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "details", label: "詳細内容", example: "会議室はB棟2階です" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_details_guest",
    label: "ミーティング詳細更新（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "ミーティングの詳細情報が追加・更新されたとき（外部ゲスト全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】📋 「{{meetingTitle}}」に詳細情報が追加されました",
    bodyText: `{{guestName}} さん

「{{meetingTitle}}」に詳細情報が追加されました。

▼ 詳細
{{details}}

▼ 回答確認URL
{{scheduleUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "details", label: "詳細内容", example: "会議室はB棟2階です" },
      { key: "scheduleUrl", label: "個人ページURL", example: "https://app.example.com/schedule/xxx" },
    ],
  },
  {
    emailKey: "meeting_conference_member",
    label: "会議URL通知（メンバー向け）",
    category: "meeting",
    triggerDescription: "ミーティングにZoom/Google Meet等の会議URLが設定されたとき（メンバー向け）",
    enabled: true,
    subject: "【{{appTitle}}】📹 {{subjectAction}}「{{meetingTitle}}」",
    bodyText: `{{memberName}} さん

{{confirmIntro}}

▼ 確定日時
{{confirmedDate}}
主催：{{hostName}}

▼ {{conferenceType}}参加URL
{{conferenceUrl}}

▼ ミーティング詳細URL
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "confirmedDate", label: "確定日時", example: "2024年7月15日(月) 10:00〜11:00" },
      { key: "conferenceType", label: "会議ツール名", example: "Google Meet" },
      { key: "conferenceUrl", label: "会議URL", example: "https://meet.google.com/xxx" },
      { key: "subjectAction", label: "件名アクション文", example: "日程が確定し、会議URLが届きました — " },
      { key: "confirmHeading", label: "確定見出し文", example: "日程確定 ＆ 会議URL" },
      { key: "confirmIntro", label: "本文紹介文", example: "「月例チームMTG」の日程が確定し、会議URLが発行されました！" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_conference_guest",
    label: "会議URL通知（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "ミーティングにZoom/Google Meet等の会議URLが設定されたとき（外部ゲスト向け）",
    enabled: true,
    subject: "【{{appTitle}}】📹 {{subjectAction}}「{{meetingTitle}}」",
    bodyText: `{{guestName}} さん

{{confirmIntro}}

▼ 確定日時
{{confirmedDate}}
主催：{{hostName}}

▼ {{conferenceType}}参加URL
{{conferenceUrl}}

▼ 回答確認・変更URL（ブックマーク推奨）
{{scheduleUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "confirmedDate", label: "確定日時", example: "2024年7月15日(月) 10:00〜11:00" },
      { key: "conferenceType", label: "会議ツール名", example: "Google Meet" },
      { key: "conferenceUrl", label: "会議URL", example: "https://meet.google.com/xxx" },
      { key: "subjectAction", label: "件名アクション文", example: "日程が確定し、会議URLが届きました — " },
      { key: "confirmHeading", label: "確定見出し文", example: "日程確定 ＆ 会議URL" },
      { key: "confirmIntro", label: "本文紹介文", example: "「月例チームMTG」の日程が確定し、会議URLが発行されました！" },
      { key: "scheduleUrl", label: "個人ページURL", example: "https://app.example.com/schedule/xxx" },
    ],
  },

  // ============================================================
  // ミーティング（追加）
  // ============================================================
  {
    emailKey: "meeting_response_host",
    label: "日程回答通知（主催者向け）",
    category: "meeting",
    triggerDescription: "メンバーがミーティングの日程回答を送信したとき（主催者に送信）",
    enabled: true,
    subject: "【{{appTitle}}】📅 「{{meetingTitle}}」に{{respondentName}}さんが回答しました",
    bodyText: `{{hostName}} さん

「{{meetingTitle}}」に{{respondentName}}さんが日程回答を送信しました。

▼ ミーティングページURL
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "respondentName", label: "回答者名", example: "山田 太郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_candidates_added_member",
    label: "候補日追加通知（メンバー向け）",
    category: "meeting",
    triggerDescription: "ミーティングに新しい候補日が追加されたとき（参加メンバー全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】🗓️ 「{{meetingTitle}}」に新しい候補日が追加されました",
    bodyText: `{{memberName}} さん

{{addedByName}}さんより、「{{meetingTitle}}」に新しい候補日が追加されました。
お手数ですが、もう一度ご都合をお知らせください。

▼ 追加された候補日
{{candidatesText}}

主催：{{hostName}}

▼ 回答はこちら
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "addedByName", label: "候補日を追加した人の名前", example: "鈴木 一郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "candidatesText", label: "追加された候補日一覧", example: "・2024年7月20日(土) 10:00〜11:00" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_candidates_added_guest",
    label: "候補日追加通知（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "ミーティングに新しい候補日が追加されたとき（外部ゲスト全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】🗓️ 「{{meetingTitle}}」に新しい候補日が追加されました",
    bodyText: `{{guestName}} さん

{{addedByName}}さんより、「{{meetingTitle}}」に新しい候補日が追加されました。
お手数ですが、もう一度ご都合をお知らせください。

▼ 追加された候補日
{{candidatesText}}

主催：{{hostName}}

▼ 回答はこちら
{{scheduleUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "addedByName", label: "候補日を追加した人の名前", example: "山田 太郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "candidatesText", label: "追加された候補日一覧", example: "・2024年7月20日(土) 10:00〜11:00" },
      { key: "scheduleUrl", label: "個人ページURL", example: "https://app.example.com/schedule/xxx" },
    ],
  },
  {
    emailKey: "meeting_schedule_changed_member",
    label: "日程変更のお知らせ（メンバー向け）",
    category: "meeting",
    triggerDescription: "確定済みのミーティングで、主催者が日程の中止・日時変更・追加をしたとき（該当する人に、内容を1通にまとめて送信）",
    enabled: true,
    subject: "【{{appTitle}}】📅 「{{meetingTitle}}」の日程が変わりました",
    bodyText: `{{memberName}} さん

「{{meetingTitle}}」の日程が変わりました。
主催：{{hostName}}

{{changesText}}

{{actionNote}}

▼ ミーティングのページ
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "changesText", label: "変わった日程の一覧（中止・日時変更・追加・現在の開催日程）", example: "▼ 中止になった日程\n・2024年7月20日(土) 10:00〜11:00" },
      { key: "actionNote", label: "お願い（参加できる日の選び直しなど）", example: "お手数ですが、下のURLから、あらためて参加できる日を選び直してください。" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_schedule_changed_guest",
    label: "日程変更のお知らせ（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "確定済みのミーティングで、主催者が日程の中止・日時変更・追加をしたとき（該当する外部ゲストに、内容を1通にまとめて送信）",
    enabled: true,
    subject: "【{{appTitle}}】📅 「{{meetingTitle}}」の日程が変わりました",
    bodyText: `{{guestName}} さん

「{{meetingTitle}}」の日程が変わりました。
主催：{{hostName}}

{{changesText}}

{{actionNote}}

▼ 回答ページ
{{scheduleUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "changesText", label: "変わった日程の一覧（中止・日時変更・追加・現在の開催日程）", example: "▼ 中止になった日程\n・2024年7月20日(土) 10:00〜11:00" },
      { key: "actionNote", label: "お願い（参加できる日の選び直しなど）", example: "お手数ですが、下のURLから、あらためて参加できる日を選び直してください。" },
      { key: "scheduleUrl", label: "個人ページURL", example: "https://app.example.com/schedule/xxx" },
    ],
  },
  {
    emailKey: "meeting_candidate_removed_member",
    label: "候補日削除通知（メンバー向け）",
    category: "meeting",
    triggerDescription: "ミーティングの候補日が削除されたとき（参加メンバー全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】🗑️ 「{{meetingTitle}}」の候補日が削除されました",
    bodyText: `{{memberName}} さん

{{removedByName}}さんにより、「{{meetingTitle}}」の以下の候補日が削除されました。

▼ 削除された候補日
{{removedDateText}}

主催：{{hostName}}

▼ 確認URL
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "removedByName", label: "候補日を削除した人の名前", example: "鈴木 一郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "removedDateText", label: "削除された候補日", example: "2024年7月20日(土) 10:00〜11:00" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_candidate_removed_guest",
    label: "候補日削除通知（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "ミーティングの候補日が削除されたとき（外部ゲスト全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】🗑️ 「{{meetingTitle}}」の候補日が削除されました",
    bodyText: `{{guestName}} さん

{{removedByName}}さんにより、「{{meetingTitle}}」の以下の候補日が削除されました。

▼ 削除された候補日
{{removedDateText}}

主催：{{hostName}}

▼ 確認URL
{{scheduleUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "removedByName", label: "候補日を削除した人の名前", example: "山田 太郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "removedDateText", label: "削除された候補日", example: "2024年7月20日(土) 10:00〜11:00" },
      { key: "scheduleUrl", label: "個人ページURL", example: "https://app.example.com/schedule/xxx" },
    ],
  },
  {
    emailKey: "meeting_unavailable_contact_host",
    label: "都合が悪い旨の連絡（主催者向け）",
    category: "meeting",
    triggerDescription: "メンバーがどの候補日も都合が悪く、主催者へメッセージを送ったとき（主催者に送信）",
    enabled: true,
    subject: "【{{appTitle}}】💬 「{{meetingTitle}}」に{{respondentName}}さんからご連絡です",
    bodyText: `{{hostName}} さん

「{{meetingTitle}}」について、{{respondentName}}さんから以下のご連絡がありました。

▼ メッセージ
{{message}}

▼ ミーティングページURL
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "respondentName", label: "連絡してきた人の名前", example: "山田 太郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "message", label: "メッセージ本文", example: "その週は出張が多く、どの日も難しそうです。" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_candidate_updated_member",
    label: "候補日変更通知（メンバー向け）",
    category: "meeting",
    triggerDescription: "ミーティングの候補日の日時が変更されたとき（参加メンバー全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】🗓️ 「{{meetingTitle}}」の候補日が変更されました",
    bodyText: `{{memberName}} さん

{{updatedByName}}さんにより、「{{meetingTitle}}」の候補日が以下のとおり変更されました。

▼ 変更後の候補日
{{updatedDateText}}

主催：{{hostName}}

▼ 確認・再回答URL
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "updatedByName", label: "変更した人の名前", example: "鈴木 一郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "updatedDateText", label: "変更後の候補日", example: "2024年7月20日(土) 10:00〜11:00" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_candidate_updated_guest",
    label: "候補日変更通知（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "ミーティングの候補日の日時が変更されたとき（外部ゲスト全員に送信）",
    enabled: true,
    subject: "【{{appTitle}}】🗓️ 「{{meetingTitle}}」の候補日が変更されました",
    bodyText: `{{guestName}} さん

{{updatedByName}}さんにより、「{{meetingTitle}}」の候補日が以下のとおり変更されました。

▼ 変更後の候補日
{{updatedDateText}}

主催：{{hostName}}

▼ 確認・再回答URL
{{scheduleUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "updatedByName", label: "変更した人の名前", example: "山田 太郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "updatedDateText", label: "変更後の候補日", example: "2024年7月20日(土) 10:00〜11:00" },
      { key: "scheduleUrl", label: "個人ページURL", example: "https://app.example.com/schedule/xxx" },
    ],
  },
  {
    emailKey: "meeting_declined_host",
    label: "辞退通知（主催者向け）",
    category: "meeting",
    triggerDescription: "メンバーがミーティングを辞退したとき（主催者に送信）",
    enabled: true,
    subject: "【{{appTitle}}】「{{meetingTitle}}」を{{declinedByName}}さんが辞退しました",
    bodyText: `{{hostName}} さん

{{declinedByName}}さんが「{{meetingTitle}}」を辞退しました。

▼ ミーティングページURL
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "declinedByName", label: "辞退した人の名前", example: "山田 太郎" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_reminder_member",
    label: "未回答リマインダー（メンバー向け）",
    category: "meeting",
    triggerDescription: "主催者が未回答のメンバーへリマインダーを送信したとき",
    enabled: true,
    subject: "【{{appTitle}}】⏰ 「{{meetingTitle}}」まだご回答いただいていません",
    bodyText: `{{memberName}} さん

「{{meetingTitle}}」の日程調整に、まだご回答いただいていません。
お手数ですが、ご都合をお知らせください。

主催：{{hostName}}

▼ 回答はこちら
{{meetingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "メンバー名", example: "山田 太郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "meetingUrl", label: "ミーティングページURL", example: "https://app.example.com/meetings/xxx" },
    ],
  },
  {
    emailKey: "meeting_reminder_guest",
    label: "未回答リマインダー（外部ゲスト向け）",
    category: "meeting",
    triggerDescription: "主催者が未回答の外部ゲストへリマインダーを送信したとき",
    enabled: true,
    subject: "【{{appTitle}}】⏰ 「{{meetingTitle}}」まだご回答いただいていません",
    bodyText: `{{guestName}} さん

「{{meetingTitle}}」の日程調整に、まだご回答いただいていません。
お手数ですが、ご都合をお知らせください。

主催：{{hostName}}

▼ 回答はこちら
{{scheduleUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "ゲスト名", example: "鈴木 一郎" },
      { key: "hostName", label: "主催者名", example: "紀平 篤志" },
      { key: "meetingTitle", label: "ミーティング名", example: "月例チームMTG" },
      { key: "scheduleUrl", label: "個人ページURL", example: "https://app.example.com/schedule/xxx" },
    ],
  },

  // ============================================================
  // 1to1
  // ============================================================
  {
    emailKey: "oneonone_request",
    label: "1to1申込通知",
    category: "oneonone",
    triggerDescription: "メンバーが別のメンバーに1to1を申し込んだとき（相手に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{requesterName}}さんから1to1の申込が届きました",
    bodyText: `{{responderName}} さん

{{requesterName}}さんから1to1の申込が届きました！

{{titleBlock}}{{noteBlock}}{{schedulerBlock}}アプリを開いて内容を確認してみましょう。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "responderName", label: "受取人名", example: "山田 太郎" },
      { key: "requesterName", label: "申込者名", example: "紀平 篤志" },
      { key: "titleBlock", label: "ミーティングのタイトル（設定済みの場合のみ表示）", example: "📌 タイトル：営業のご相談\n\n" },
      { key: "noteBlock", label: "申込者からのメッセージ（ある場合のみ表示）", example: "💬 メッセージ：よろしくお願いします\n\n" },
      { key: "schedulerBlock", label: "スケジューラーURL（設定済みの場合のみ表示）", example: "📅 日程を予約する: https://...\n\n" },
    ],
  },

  {
    emailKey: "event_reminder",
    label: "予定のリマインド（1to1・ミーティング・定例会・リファーラルの紹介予定日・ビジター登録予定日）",
    category: "meeting",
    triggerDescription: "確定している予定の「当日」と「N日前」のH時（受け取る本人がマイページや予定ごとに設定。初期設定は、当日の9時と1日前の9時）に、参加する本人に送信。リファーラル予定の「紹介予定日」と、ビジター招待候補の「ビジター登録予定日」も、同じ設定で、登録した本人に送信",
    enabled: true,
    subject: "【{{appTitle}}】{{whenWord}}は「{{title}}」です",
    bodyText: `{{memberName}} さん

{{whenWord}}、{{kindLabel}}の予定があります。

▼ {{title}}
{{dateText}}
{{detailBlock}}予定の詳細はこちら
{{pageUrl}}

※ このリマインドは、マイページの「リマインド通知」で、受け取る日数・方法を変えられます（予定ごとの変更は、各予定のページでできます）。
{{settingsUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "受取人名", example: "山田 太郎" },
      { key: "whenWord", label: "いつか（今日／明日／N日後）", example: "明日" },
      { key: "kindLabel", label: "予定の種類（1to1／ミーティング／定例会）", example: "ミーティング" },
      { key: "title", label: "予定のタイトル", example: "営業勉強会" },
      { key: "dateText", label: "日時", example: "2026年10月26日(月) 19:00〜20:00" },
      { key: "detailBlock", label: "主催者・会議URL（ある場合のみ表示）", example: "👤 主催：紀平 篤志\n📹 会議URL\nhttps://...\n\n" },
      { key: "pageUrl", label: "予定の詳細ページのURL", example: "https://.../meetings/xxxx" },
      { key: "settingsUrl", label: "リマインド設定（マイページ）のURL", example: "https://.../me" },
    ],
  },

  {
    emailKey: "oneonone_dm_message",
    kind: "message",
    label: "1to1のお誘いメッセージ（DM用）",
    category: "oneonone",
    triggerDescription: "1to1の申込後などに、メールではなくDM等でお誘いするときの文面として、申込者の画面に表示されます（メールでは送られません）",
    enabled: true,
    subject: "",
    bodyText: DM_DEFAULT_BODY,
    availableVars: [
      { key: "partnerHeading", label: "相手への呼びかけの行（名前が分かるときだけ表示）", example: "山田さん\n" },
      { key: "partner", label: "相手の呼び方（名前が分からないときは「ご担当の方」）", example: "山田さん" },
      { key: "senderName", label: "申込者（送る人）の名前", example: "紀平 篤志" },
      { key: "noteBlock", label: "申込者が入力したメッセージ（入力があるときだけ表示。重なる挨拶などは自動で省きます）", example: "先日はありがとうございました。\n" },
      { key: "url", label: "日程を選ぶURL", example: "https://..." },
    ],
  },

  {
    emailKey: "oneonone_prearranged_request",
    label: "1to1確定通知（日程指定）",
    category: "oneonone",
    triggerDescription: "メンバーが日時・会議URLを指定して1to1を申し込んだとき（相手に送信。予定は確定済みで、都合が悪い場合のみ辞退が必要）",
    enabled: true,
    subject: "【{{appTitle}}】{{requesterName}}さんとの1to1が確定しました",
    bodyText: `{{responderName}} さん

{{requesterName}}さんから、日時を指定して1to1の申込が届きました。この日時で予定が確定しています。

▼ 日時
{{dateLabel}}

{{conferenceBlock}}{{noteBlock}}都合が悪い場合のみ、以下のURLから辞退の連絡をしてください（ログイン不要です）。

▼ 内容の確認・辞退はこちら
{{respondUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "responderName", label: "受取人名", example: "山田 太郎" },
      { key: "requesterName", label: "申込者名", example: "紀平 篤志" },
      { key: "dateLabel", label: "指定日時", example: "2024年7月15日(月) 10:00" },
      { key: "conferenceBlock", label: "会議URL（設定済みの場合のみ表示）", example: "🔗 Zoom URL: https://...\n\n" },
      { key: "noteBlock", label: "申込者からのメッセージ（ある場合のみ表示）", example: "💬 メッセージ：よろしくお願いします\n\n" },
      { key: "respondUrl", label: "回答用URL（ログイン不要）", example: "https://app.example.com/oneonone/respond/xxx" },
    ],
  },

  {
    emailKey: "oneonone_schedule_fixed",
    label: "1to1の日時が決まったお知らせ（空き時間から決定）",
    category: "oneonone",
    triggerDescription: "二人の空いている時間を探して、1to1の日時を決めたとき（相手に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{actorName}}さんとの1to1の日時が決まりました",
    bodyText: `{{recipientName}} さん

{{actorName}}さんが、二人の空いている時間から1to1の日時を決めました。

▼ 日時
{{dateLabel}}

{{conferenceBlock}}{{noteBlock}}都合が悪い場合は、下のページの「日程を再調整する」から、日時を調整し直せます（ログインが必要です）。

▼ 内容の確認・日程の再調整はこちら
{{detailUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "recipientName", label: "受取人名", example: "山田 太郎" },
      { key: "actorName", label: "日時を決めた人の名前", example: "紀平 篤志" },
      { key: "dateLabel", label: "決まった日時", example: "2027年1月15日(金) 10:00" },
      { key: "conferenceBlock", label: "会議URL（設定済みの場合のみ表示）", example: "🔗 Zoom: https://...\n\n" },
      { key: "noteBlock", label: "申込者からのメッセージ（ある場合のみ表示）", example: "💬 メッセージ：よろしくお願いします\n\n" },
      { key: "detailUrl", label: "1to1の詳細ページのURL", example: "https://.../oneonone/xxxx" },
    ],
  },

  {
    emailKey: "oneonone_schedule_reopened",
    label: "1to1の日程の再調整のお知らせ",
    category: "oneonone",
    triggerDescription: "どちらかが、決まっていた1to1の日時を取り消して再調整を始めたとき（相手に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{actorName}}さんが1to1の日程を再調整しています",
    bodyText: `{{recipientName}} さん

{{actorName}}さんが、1to1の日程の再調整を始めました。次の日時は、いったん取り消されています。

▼ 取り消した日時
{{previousDateLabel}}

下のページから、新しい日時を決められます（ログインが必要です）。

▼ 日程の調整はこちら
{{detailUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "recipientName", label: "受取人名", example: "山田 太郎" },
      { key: "actorName", label: "再調整を始めた人の名前", example: "紀平 篤志" },
      { key: "previousDateLabel", label: "取り消した日時", example: "2027年1月15日(金) 10:00" },
      { key: "detailUrl", label: "1to1の詳細ページのURL", example: "https://.../oneonone/xxxx" },
    ],
  },

  {
    emailKey: "oneonone_guest_invite",
    label: "1to1招待通知（外部ゲスト向け）",
    category: "oneonone",
    triggerDescription: "メンバーが外部ゲストを名前・メールで指定して1to1に招待したとき（招待された本人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{hostName}}さんから1to1のご招待です",
    bodyText: `{{guestName}} さん

{{hostName}}さんから1to1のご招待が届きました！

{{noteBlock}}下記のURLから日程をご確認・ご選択ください（会員登録は不要です）。

▼ こちらから
{{inviteUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "招待された方の名前", example: "田中 一郎" },
      { key: "hostName", label: "招待した人（主催者）", example: "紀平 篤志" },
      { key: "inviteUrl", label: "招待URL", example: "https://app.example.com/oneonone/guest/xxx" },
      { key: "noteBlock", label: "主催者からのメッセージ（ある場合のみ表示）", example: "💬 メッセージ：よろしくお願いします\n\n" },
    ],
  },
  {
    emailKey: "oneonone_guest_invite_cancelled",
    label: "1to1招待キャンセル通知（外部ゲスト向け）",
    category: "oneonone",
    triggerDescription: "メンバーが、外部ゲストへの未確定の1to1招待を削除（キャンセル）したとき（招待された本人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{hostName}}さんからの1to1のご招待がキャンセルされました",
    bodyText: `{{guestName}} さん

{{hostName}}さんからの1to1のご招待は、キャンセルされました。

お手数をおかけしますが、今回のご案内は無効となりましたのでご了承ください。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "招待されていた方の名前", example: "田中 一郎" },
      { key: "hostName", label: "招待していた人（主催者）", example: "紀平 篤志" },
    ],
  },

  {
    emailKey: "otsunagi_member_request",
    label: "お繋ぎが届いたお知らせ（お繋ぎ先のメンバー向け）",
    category: "oneonone",
    triggerDescription: "メンバーが、別のメンバー（お繋ぎ先）と外部の人をお繋ぎしたとき（お繋ぎ先のメンバーに送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{introducerName}}さんから、{{guestName}}さんとのお繋ぎが届きました",
    bodyText: `{{memberName}} さん

{{introducerName}}さんが、あなたと{{guestName}}さんをお繋ぎしたいそうです。
{{introducerName}}さんは1to1には参加せず、あなたと{{guestName}}さんの1to1になります。

{{messageBlock}}下記のページで、日程の決め方（予約ページ／候補日を送る）を選んでください。
準備ができると、{{guestName}}さんに案内が届きます。

▼ お繋ぎの内容
{{detailUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "お繋ぎ先のメンバー", example: "山田 花子" },
      { key: "introducerName", label: "紹介者（お繋ぎした人）", example: "紀平 篤志" },
      { key: "guestName", label: "外部の人", example: "田中 一郎" },
      { key: "messageBlock", label: "紹介者からのひとこと（ある場合のみ表示）", example: "💬 ひとこと：ぜひお話ししてみてください\n\n" },
      { key: "detailUrl", label: "お繋ぎの画面のURL", example: "https://app.example.com/otsunagi/xxx" },
    ],
  },
  {
    emailKey: "otsunagi_member_reminder",
    label: "お繋ぎの準備のお願い（お繋ぎ先のメンバー向け）",
    category: "oneonone",
    triggerDescription: "お繋ぎが届いて2日たっても、お繋ぎ先のメンバーが日程の決め方を選んでいないとき（お繋ぎ先のメンバーに送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{guestName}}さんとのお繋ぎが、お待ちです",
    bodyText: `{{memberName}} さん

{{introducerName}}さんからお繋ぎいただいた、{{guestName}}さんとの1to1の日程の準備が、まだのようです。
お手数ですが、下記のページから、日程の決め方を選んでください（見送ることもできます）。

▼ お繋ぎの内容
{{detailUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "お繋ぎ先のメンバー", example: "山田 花子" },
      { key: "introducerName", label: "紹介者（お繋ぎした人）", example: "紀平 篤志" },
      { key: "guestName", label: "外部の人", example: "田中 一郎" },
      { key: "detailUrl", label: "お繋ぎの画面のURL", example: "https://app.example.com/otsunagi/xxx" },
    ],
  },
  {
    emailKey: "otsunagi_guest_invite",
    label: "お繋ぎのご案内（外部の人向け）",
    category: "oneonone",
    triggerDescription: "紹介者が外部の人のメールアドレスを入力して、お繋ぎを作ったとき（外部の人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{introducerName}}さんから、{{memberName}}さんとの1to1のご紹介です",
    bodyText: `{{guestName}} さん

{{introducerName}}さんが、{{memberName}}さんとの1to1をご紹介しています。

{{messageBlock}}下記のページを開くと、ご紹介の内容と、日程の準備の状況がご確認いただけます（会員登録は不要です）。
日程の準備ができたら、改めてメールでお知らせします。

▼ こちらから
{{receptionUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "外部の人", example: "田中 一郎" },
      { key: "introducerName", label: "紹介者（お繋ぎした人）", example: "紀平 篤志" },
      { key: "memberName", label: "お繋ぎ先のメンバー", example: "山田 花子" },
      { key: "messageBlock", label: "紹介者からのひとこと（ある場合のみ表示）", example: "💬 ひとこと：ぜひお話ししてみてください\n\n" },
      { key: "receptionUrl", label: "ご紹介の受付ページのURL", example: "https://app.example.com/otsunagi/guest/xxx" },
    ],
  },
  {
    emailKey: "otsunagi_guest_ready",
    label: "日程を選べるようになったお知らせ（外部の人向け）",
    category: "oneonone",
    triggerDescription: "お繋ぎ先のメンバーが日程の準備を終えたとき（メールアドレスがわかっている外部の人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{memberName}}さんとの1to1の日程を、選べるようになりました",
    bodyText: `{{guestName}} さん

{{introducerName}}さんのご紹介による、{{memberName}}さんとの1to1の日程の準備ができました。
下記のページから、ご都合のよい日時をお選びください（会員登録は不要です）。

▼ こちらから
{{receptionUrl}}

※ このご案内の有効期限は、{{expiresLabel}}です。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "外部の人", example: "田中 一郎" },
      { key: "introducerName", label: "紹介者（お繋ぎした人）", example: "紀平 篤志" },
      { key: "memberName", label: "お繋ぎ先のメンバー", example: "山田 花子" },
      { key: "receptionUrl", label: "ご紹介の受付ページのURL", example: "https://app.example.com/otsunagi/guest/xxx" },
      { key: "expiresLabel", label: "有効期限", example: "2024年7月29日(月)" },
    ],
  },
  {
    emailKey: "otsunagi_guest_reminder",
    label: "日程選択のお願い（外部の人向け）",
    category: "oneonone",
    triggerDescription: "日程の準備ができて2日後・7日後になっても、外部の人が日時を選んでいないとき（メールアドレスがわかっている外部の人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{memberName}}さんとの1to1の日時を、お選びください",
    bodyText: `{{guestName}} さん

{{introducerName}}さんのご紹介による、{{memberName}}さんとの1to1の日時が、まだ選ばれていないようです。
お手数ですが、下記のページから、ご都合のよい日時をお選びください。

▼ こちらから
{{receptionUrl}}

※ このご案内の有効期限は、{{expiresLabel}}です。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "外部の人", example: "田中 一郎" },
      { key: "introducerName", label: "紹介者（お繋ぎした人）", example: "紀平 篤志" },
      { key: "memberName", label: "お繋ぎ先のメンバー", example: "山田 花子" },
      { key: "receptionUrl", label: "ご紹介の受付ページのURL", example: "https://app.example.com/otsunagi/guest/xxx" },
      { key: "expiresLabel", label: "有効期限", example: "2024年7月29日(月)" },
    ],
  },
  {
    emailKey: "otsunagi_introducer_confirmed",
    label: "お繋ぎの日程確定のお知らせ（紹介者向け）",
    category: "oneonone",
    triggerDescription: "お繋ぎした1to1の日時が確定したとき（紹介者に送信。紹介者は1to1に参加しないため、カレンダーへの登録はしません）",
    enabled: true,
    subject: "【{{appTitle}}】お繋ぎした{{memberName}}さんと{{guestName}}さんの1to1が、決まりました",
    bodyText: `{{introducerName}} さん

お繋ぎいただいた、{{memberName}}さんと{{guestName}}さんの1to1の日時が決まりました。

📅 {{dateRange}}

※ {{introducerName}}さんは、この1to1には参加しません（カレンダーへの登録は、していません）。
経過は、下記のページでいつでもご確認いただけます。

▼ お繋ぎの状況
{{detailUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "introducerName", label: "紹介者（お繋ぎした人）", example: "紀平 篤志" },
      { key: "memberName", label: "お繋ぎ先のメンバー", example: "山田 花子" },
      { key: "guestName", label: "外部の人", example: "田中 一郎" },
      { key: "dateRange", label: "確定した日時", example: "2024年7月15日(月) 10:00〜11:00" },
      { key: "detailUrl", label: "お繋ぎの画面のURL", example: "https://app.example.com/otsunagi/xxx" },
    ],
  },
  {
    emailKey: "otsunagi_introducer_declined",
    label: "お繋ぎが見送られたお知らせ（紹介者向け）",
    category: "oneonone",
    triggerDescription: "お繋ぎ先のメンバーが、お繋ぎを見送ったとき（紹介者に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{memberName}}さんと{{guestName}}さんのお繋ぎは、今回は見送りになりました",
    bodyText: `{{introducerName}} さん

お繋ぎいただいた、{{memberName}}さんと{{guestName}}さんの1to1は、{{memberName}}さんの都合により、今回は見送りになりました。
せっかくのご紹介でしたが、ご了承ください。

▼ お繋ぎの状況
{{detailUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "introducerName", label: "紹介者（お繋ぎした人）", example: "紀平 篤志" },
      { key: "memberName", label: "お繋ぎ先のメンバー", example: "山田 花子" },
      { key: "guestName", label: "外部の人", example: "田中 一郎" },
      { key: "detailUrl", label: "お繋ぎの画面のURL", example: "https://app.example.com/otsunagi/xxx" },
    ],
  },

  // ============================================================
  // スケジューラー（1to1予約）
  // ============================================================
  {
    emailKey: "scheduler_booking_guest",
    label: "1to1予約確認（予約者向け）",
    category: "oneonone",
    triggerDescription: "スケジューラーから1to1の予約が確定したとき（予約したゲスト本人に送信）",
    enabled: true,
    subject: "【予約確定】{{dateRange}} {{hostName}}さんとのミーティング",
    bodyText: `{{guestName}} さん

{{hostName}}さんとの「{{displayTitle}}」の予約が確定しました。

▼ 日時
{{dateRange}}

{{conferenceInfo}}

▼ 予約の管理（キャンセル等）
{{cancellationUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "guestName", label: "予約者名", example: "山田 太郎" },
      { key: "hostName", label: "ホスト名（申込者）", example: "紀平 篤志" },
      { key: "displayTitle", label: "スケジューラーのタイトル", example: "1on1 ミーティング" },
      { key: "dateRange", label: "予約日時", example: "2024年7月15日(月) 10:00〜11:00" },
      { key: "conferenceInfo", label: "会議URL情報", example: "📹 Google Meet: https://meet.google.com/xxx" },
      { key: "cancellationUrl", label: "キャンセルURL", example: "https://app.example.com/book/confirmation/xxx" },
    ],
  },
  {
    emailKey: "scheduler_booking_host",
    label: "1to1予約通知（ホスト向け）",
    category: "oneonone",
    triggerDescription: "スケジューラーから1to1の予約が確定したとき（ホスト＝申込者に送信）",
    enabled: true,
    subject: "【予約通知】{{dateRange}} {{guestName}}さんが予約しました",
    bodyText: `{{hostName}} さん

{{guestName}}さん（{{guestEmail}}）から「{{displayTitle}}」の予約が入りました。

▼ 日時
{{dateRange}}

{{conferenceInfo}}
{{guestMessageBlock}}

▼ 予約詳細
{{bookingUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "hostName", label: "ホスト名（申込者）", example: "紀平 篤志" },
      { key: "guestName", label: "予約者名", example: "山田 太郎" },
      { key: "guestEmail", label: "予約者メール", example: "yamada@example.com" },
      { key: "displayTitle", label: "スケジューラーのタイトル", example: "1on1 ミーティング" },
      { key: "dateRange", label: "予約日時", example: "2024年7月15日(月) 10:00〜11:00" },
      { key: "conferenceInfo", label: "会議URL情報", example: "📹 Google Meet: https://meet.google.com/xxx" },
      { key: "guestMessageBlock", label: "予約者メッセージ（ある場合のみ表示）", example: "💬 メッセージ：よろしくお願いします" },
      { key: "bookingUrl", label: "予約詳細URL", example: "https://app.example.com/scheduler/bookings/xxx" },
    ],
  },

  // ============================================================
  // カード発注
  // ============================================================
  {
    emailKey: "card_order_company",
    label: "カード発注通知（カード会社向け）",
    category: "card",
    triggerDescription: "メンバーがカードを発注したとき（カード会社宛に送信）",
    enabled: true,
    subject: "【{{appTitle}}】カード作成のご注文：{{memberName}}様",
    bodyText: `カード作成のご注文が届きました

▼ 注文プラン
{{planName}}　¥{{planPrice}}

▼ 会員情報
{{memberTableText}}

▼ USP（強み）
{{skillsText}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "注文者名", example: "山田 太郎" },
      { key: "planName", label: "プラン名", example: "スタンダードプラン" },
      { key: "planPrice", label: "価格（数字）", example: "15000" },
      { key: "memberTableText", label: "会員情報（自動生成テキスト）", example: "お名前: 山田 太郎\nメール: yamada@example.com" },
      { key: "skillsText", label: "USP一覧（自動生成テキスト）", example: "・⭐ リスク判断力" },
      { key: "characterLabel", label: "キャラクター", example: "ライオン" },
    ],
  },
  {
    emailKey: "card_order_confirm",
    label: "カード発注確認（注文者向け）",
    category: "card",
    triggerDescription: "メンバーがカードを発注したとき（注文者本人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】カード作成のご注文を承りました",
    bodyText: `{{thankYouMessage}}

{{memberName}} 様
以下の内容でご注文を承りました。

▼ 注文プラン
{{planName}}　¥{{planPrice}}

▼ キャラクター
{{characterLabel}}

▼ USP（強み）
{{skillsText}}

ご不明な点は {{companyName}} までお問い合わせください。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "注文者名", example: "山田 太郎" },
      { key: "planName", label: "プラン名", example: "スタンダードプラン" },
      { key: "planPrice", label: "価格（数字）", example: "15000" },
      { key: "thankYouMessage", label: "サンクスメッセージ", example: "ご注文ありがとうございました。" },
      { key: "companyName", label: "カード会社名", example: "株式会社〇〇" },
      { key: "skillsText", label: "USP一覧（自動生成テキスト）", example: "・⭐ リスク判断力" },
      { key: "characterLabel", label: "キャラクター", example: "ライオン" },
      { key: "orderAddress", label: "カード記載住所", example: "東京都渋谷区..." },
      { key: "orderPhone", label: "カード記載電話番号", example: "03-0000-0000" },
    ],
  },

  // ============================================================
  // 協働（人脈レイヤー）
  // ============================================================
  {
    emailKey: "collab_intro_request",
    label: "紹介依頼通知",
    category: "collab",
    triggerDescription: "協働マップの人脈レイヤーで、自分の人脈に紹介依頼が届いたとき（持ち主に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{requesterName}}さんから紹介の依頼が届きました",
    bodyText: `{{ownerName}} さん

{{requesterName}}さんが、あなたの人脈「{{contactName}}」さんに興味を持ち、紹介を依頼しています。

紹介できそうであれば、{{requesterName}}さんに直接ご連絡ください。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "ownerName", label: "人脈の持ち主名", example: "山田 太郎" },
      { key: "requesterName", label: "依頼者名", example: "紀平 篤志" },
      { key: "contactName", label: "人脈の名前", example: "鈴木 一郎" },
    ],
  },
  {
    emailKey: "collab_reaction_message",
    label: "リアクションメッセージ通知",
    category: "collab",
    triggerDescription: "活動タイムラインの投稿に「紹介できそう」「私も参加したい」でリアクション＋メッセージが送られたとき（投稿者・関係者に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{reactorName}}さんから「{{reactionLabel}}」のメッセージが届きました",
    bodyText: `{{recipientName}} さん

{{reactorName}}さんが、以下の活動投稿に「{{reactionLabel}}」でリアクションし、メッセージを送ってくれました。

▼ 投稿内容
{{postBody}}

▼ {{reactorName}}さんからのメッセージ
{{reactionMessage}}

アプリのホーム画面から詳細を確認できます。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "recipientName", label: "宛先メンバー名", example: "山田 太郎" },
      { key: "reactorName", label: "リアクションした人の名前", example: "紀平 篤志" },
      { key: "reactionLabel", label: "リアクションの種類", example: "紹介できそう" },
      { key: "postBody", label: "投稿内容", example: "鈴木さんと1to1をしました！" },
      { key: "reactionMessage", label: "添えられたメッセージ", example: "ぜひ紹介させてください！" },
    ],
  },
  {
    emailKey: "collab_team_invite",
    label: "協働チーム招待通知",
    category: "collab",
    triggerDescription: "協働チーム（緩いチーム／パワーチーム）に新しいメンバーとして招待されたとき（招待された本人に送信）",
    enabled: true,
    subject: "【{{appTitle}}】{{inviterName}}さんから「{{teamName}}」への招待が届きました",
    bodyText: `{{inviteeName}} さん

{{inviterName}}さんから、{{teamTypeLabel}}「{{teamName}}」への参加に招待されました。

アプリの協働マップから、参加するかどうかを選べます。

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "inviteeName", label: "招待された人の名前", example: "山田 太郎" },
      { key: "inviterName", label: "招待した人の名前", example: "紀平 篤志" },
      { key: "teamName", label: "チーム名", example: "新規開拓チーム" },
      { key: "teamTypeLabel", label: "チーム種別", example: "パワーチーム" },
    ],
  },
  {
    emailKey: "enishi_search_notice",
    label: "ご縁さがしの検索が終わったとき（結果のお知らせ）",
    category: "collab",
    triggerDescription: "「私のご縁」「人脈をさがす」の検索を裏で実行して、結果が出たとき（うまくいかなかったときも、このメールでお知らせします）",
    enabled: true,
    subject: "【{{appTitle}}】{{subject}}",
    bodyText: `{{memberName}}さん

{{message}}

こちらから、結果を開けます。
{{resultUrl}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "memberName", label: "検索した人の名前", example: "山田 太郎" },
      { key: "subject", label: "件名（結果が出た／うまくいかなかった）", example: "🔎 検索が終わりました" },
      { key: "message", label: "お知らせの文面（検索の名前と件数）", example: "「人脈検索：社労士」の結果が出ました（12件）。" },
      { key: "resultUrl", label: "結果を開くURL", example: "https://example.com/enishi/history/abc" },
    ],
  },
  {
    emailKey: "enishi_search_admin_alert",
    label: "ご縁さがしの検索の失敗が多いとき（システム管理者向け）",
    category: "collab",
    triggerDescription: "裏で実行した検索（私のご縁・人脈をさがす）で、AIの照合に失敗した束が多かったとき（システム管理者に送信。1回の検索につき1通）",
    enabled: true,
    subject: "【{{appTitle}}】ご縁さがしの検索で、AIの照合の失敗が多く出ています",
    bodyText: `{{adminName}} さん

裏で実行した検索で、AIの照合に失敗した束が多く出ました。AIの利用回数の上限や、応答の遅れなどが続いていないか、ご確認ください。

▼ 状況
・検索の種類：{{searchMode}}
・検索した人：{{memberName}}さん
・失敗した束：{{failedBatches}} / {{totalBatches}}（失敗した束は、1回だけ自動でやり直しています）
・検索の結果：{{outcome}}
・失敗の理由：{{causes}}
・発生した時刻：{{occurredAt}}
・検索ジョブのID：{{jobId}}

---
{{appTitle}}`,
    availableVars: [
      { key: "appTitle", label: "アプリ名", example: "白樺クエスト" },
      { key: "adminName", label: "管理者名", example: "山田 太郎" },
      { key: "searchMode", label: "検索の種類", example: "私のご縁" },
      { key: "memberName", label: "検索した人の名前", example: "佐藤 花子" },
      { key: "failedBatches", label: "失敗した束の数", example: "3" },
      { key: "totalBatches", label: "束の数（全体）", example: "14" },
      { key: "outcome", label: "検索の結果（結果は出た／最後まで終えられなかった）", example: "一部の候補が照合されないまま、結果を出しました" },
      { key: "causes", label: "失敗の理由（数つき）", example: "時間切れ（AIの応答が遅い）：3束" },
      { key: "occurredAt", label: "発生した時刻", example: "2026年11月2日 10:30" },
      { key: "jobId", label: "検索ジョブのID", example: "abc123" },
    ],
  },
  {
    emailKey: "admin_broadcast",
    label: "運営からのお知らせ（管理画面から配信）",
    category: "broadcast",
    triggerDescription: "管理ダッシュボードの「お知らせ配信」から配信したとき（件名・本文は配信のたびに文面を選んで作成します）",
    enabled: true,
    subject: "{{subject}}",
    bodyText: `{{body}}`,
    availableVars: [
      { key: "subject", label: "件名（配信時の文面）", example: "あなたにおすすめの使い方" },
      { key: "body", label: "本文（配信時の文面）", example: "山田 太郎さん ..." },
    ],
  },
];

export const EMAIL_DEFAULTS_MAP = new Map<string, EmailDefault>(
  EMAIL_DEFAULTS.map((d) => [d.emailKey, d])
);

export const CATEGORY_LABELS: Record<EmailDefault["category"], string> = {
  auth: "認証",
  usp: "USP",
  meeting: "ミーティング",
  oneonone: "1to1",
  card: "カード発注",
  scheduler: "スケジューラー",
  collab: "協働",
  broadcast: "お知らせ配信",
};
