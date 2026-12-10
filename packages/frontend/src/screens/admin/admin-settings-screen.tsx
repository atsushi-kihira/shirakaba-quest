// =============================================================
// 管理画面 — アプリ設定（用語カスタマイズ含む）
// =============================================================
import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Save, Upload, RotateCcw, ImageIcon, Trash2, Plus, Loader2, Check, Pencil } from "lucide-react";
import { api, API_BASE_URL } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";
import { THEME_OPTIONS, type AppTheme } from "@/hooks/use-settings";

type AppSettings = {
  id: string;
  appTitle: string;
  appLogo: string;
  appPointName: string;
  termQuest: string;
  termUsp: string;
  termOneOnOne: string;
  termExternalGuest: string;
  termEnishi: string;
  termBusinessCommunity: string;
  termSheetMemo: string;
  timezone: string;
  characterImageKey: string | null;
  theme: AppTheme;
  externalContactMode?: "email" | "dm";
  schedulerLinkValidityHours: number;
};

type FormState = {
  appTitle: string;
  appLogo: string;
  appPointName: string;
  termQuest: string;
  termUsp: string;
  termOneOnOne: string;
  termExternalGuest: string;
  termEnishi: string;
  termBusinessCommunity: string;
  termSheetMemo: string;
  timezone: string;
  theme: AppTheme;
  externalContactMode: "email" | "dm";
  schedulerLinkValidityHours: number;
};

const SCHEDULER_LINK_VALIDITY_OPTIONS = [
  { value: 6, label: "6時間" },
  { value: 12, label: "12時間" },
  { value: 24, label: "1日" },
  { value: 72, label: "3日（既定）" },
  { value: 168, label: "1週間" },
  { value: 336, label: "2週間" },
];

const TIMEZONE_OPTIONS = [
  { value: "Asia/Tokyo",     label: "🇯🇵 日本標準時 (UTC+9)" },
  { value: "Asia/Seoul",     label: "🇰🇷 韓国標準時 (UTC+9)" },
  { value: "Asia/Shanghai",  label: "🇨🇳 中国標準時 (UTC+8)" },
  { value: "Asia/Singapore", label: "🇸🇬 シンガポール標準時 (UTC+8)" },
  { value: "Europe/London",  label: "🇬🇧 グリニッジ標準時 (UTC+0)" },
  { value: "Europe/Paris",   label: "🇫🇷 中央ヨーロッパ時間 (UTC+1)" },
  { value: "America/New_York", label: "🇺🇸 東部標準時 (UTC-5)" },
  { value: "America/Los_Angeles", label: "🇺🇸 太平洋標準時 (UTC-8)" },
  { value: "UTC",            label: "🌐 協定世界時 (UTC)" },
];

const DEFAULTS: FormState = {
  appTitle: "白樺クエスト",
  appLogo: "🃏",
  appPointName: "pt",
  termQuest: "お題",
  termUsp: "USP",
  termOneOnOne: "1to1",
  termExternalGuest: "外部ゲスト",
  termEnishi: "ご縁",
  termBusinessCommunity: "ビジネスコミュニティ",
  termSheetMemo: "もらった資料のメモ",
  timezone: "Asia/Tokyo",
  theme: "playful",
  externalContactMode: "email",
  schedulerLinkValidityHours: 72,
};

type AdminUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: number;
};

export function AdminSettingsScreen() {
  const qc = useQueryClient();
  const { user } = useAuthStore();

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "app-settings"],
    queryFn: () => api.get<{ data: AppSettings }>("/admin/app-settings"),
  });

  const [form, setForm] = useState<FormState>(DEFAULTS);
  const [saved, setSaved] = useState(false);

  // キャラクター画像
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [characterPreview, setCharacterPreview] = useState<string | null>(null);
  const hasCustomCharacter = data?.data?.characterImageKey != null;

  const [uploadTs, setUploadTs] = useState<number>(0);

  const uploadCharacter = useMutation({
    mutationFn: (imageBase64: string) =>
      api.post("/admin/app-settings/character", {
        imageBase64,
        mimeType: imageBase64.startsWith("data:image/gif") ? "image/gif" : imageBase64.startsWith("data:image/png") ? "image/png" : "image/jpeg",
      }),
    onSuccess: () => {
      setUploadTs(Date.now());
      qc.invalidateQueries({ queryKey: ["admin", "app-settings"] });
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  const resetCharacter = useMutation({
    mutationFn: () => api.delete("/admin/app-settings/character"),
    onSuccess: () => {
      setCharacterPreview(null);
      qc.invalidateQueries({ queryKey: ["admin", "app-settings"] });
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const base64 = ev.target?.result as string;
      setCharacterPreview(base64);
      uploadCharacter.mutate(base64);
    };
    reader.readAsDataURL(file);
  }

  useEffect(() => {
    if (data?.data) {
      setForm({
        appTitle:     data.data.appTitle     ?? DEFAULTS.appTitle,
        appLogo:      data.data.appLogo      ?? DEFAULTS.appLogo,
        appPointName: data.data.appPointName ?? DEFAULTS.appPointName,
        termQuest:    data.data.termQuest    ?? DEFAULTS.termQuest,
        termUsp:      data.data.termUsp      ?? DEFAULTS.termUsp,
        termOneOnOne: data.data.termOneOnOne ?? DEFAULTS.termOneOnOne,
        termExternalGuest: data.data.termExternalGuest ?? DEFAULTS.termExternalGuest,
        termEnishi:   data.data.termEnishi   ?? DEFAULTS.termEnishi,
        termBusinessCommunity: data.data.termBusinessCommunity ?? DEFAULTS.termBusinessCommunity,
        termSheetMemo: data.data.termSheetMemo ?? DEFAULTS.termSheetMemo,
        timezone:     data.data.timezone     ?? DEFAULTS.timezone,
        theme:        data.data.theme        ?? DEFAULTS.theme,
        externalContactMode: data.data.externalContactMode === "dm" ? "dm" : "email",
        schedulerLinkValidityHours: data.data.schedulerLinkValidityHours ?? DEFAULTS.schedulerLinkValidityHours,
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => api.patch("/admin/app-settings", form),
    onSuccess: () => {
      setSaved(true);
      // 公開設定キャッシュも無効化して全画面に反映
      qc.invalidateQueries({ queryKey: ["settings"] });
      setTimeout(() => setSaved(false), 3000);
    },
  });

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  if (isLoading) {
    return (
      <div className="px-4 py-6 text-center" style={{ color: "var(--color-ink-400)" }}>
        読み込み中...
      </div>
    );
  }

  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-24 max-w-lg lg:max-w-6xl">
      <h1 className="text-2xl font-semibold mb-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
        ⚙️ アプリ設定
      </h1>
      <p className="text-sm mb-6" style={{ color: "var(--color-ink-500)" }}>
        アプリの表示名・ポイント単位・用語をカスタマイズできます。
      </p>

      {saved && (
        <div className="mb-4 p-3 rounded-2xl text-sm text-white"
          style={{ background: "var(--color-success)" }}>
          ✅ 設定を保存しました
        </div>
      )}

      {/* PC（lg以上）は設定のカードを2列に並べる（スマホは今まで通り1列） */}
      <div className="lg:columns-2 lg:gap-5 [&>*]:break-inside-avoid">
      {/* ---- アプリ基本設定 ---- */}
      <div className="card-paper p-6 space-y-5 mb-5">
        <h2 className="text-sm font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
          🏷️ アプリ基本設定
        </h2>

        <div className="flex gap-3">
          <div className="w-20">
            <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
              アプリロゴ
            </label>
            <input
              value={form.appLogo}
              onChange={(e) => set("appLogo", e.target.value)}
              className="w-full text-center text-3xl px-2 py-2 rounded-xl border"
              style={{ borderColor: "var(--color-paper-300)" }}
              maxLength={2}
              placeholder="🃏"
            />
            <p className="text-xs mt-1 text-center" style={{ color: "var(--color-ink-400)" }}>絵文字1文字</p>
          </div>
          <div className="flex-1">
            <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
              アプリ名
            </label>
            <input
              value={form.appTitle}
              onChange={(e) => set("appTitle", e.target.value)}
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{ borderColor: "var(--color-paper-300)" }}
              placeholder="白樺クエスト"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            ポイント単位
          </label>
          <div className="flex items-center gap-2">
            <input
              value={form.appPointName}
              onChange={(e) => set("appPointName", e.target.value)}
              className="w-32 px-3 py-2 rounded-xl border text-sm"
              style={{ borderColor: "var(--color-paper-300)" }}
              placeholder="pt"
            />
            <span className="text-sm" style={{ color: "var(--color-ink-500)" }}>
              例: &quot;100 {form.appPointName || "pt"}&quot;
            </span>
          </div>
        </div>

        {/* プレビュー */}
        <div className="p-4 rounded-2xl" style={{ background: "var(--color-paper-200)" }}>
          <p className="text-xs font-medium mb-2" style={{ color: "var(--color-ink-500)" }}>プレビュー</p>
          <div className="flex items-center gap-2">
            <span className="text-2xl">{form.appLogo || "🃏"}</span>
            <span className="font-semibold text-lg" style={{ fontFamily: "var(--font-klee)", color: "var(--color-brand)" }}>
              {form.appTitle || "白樺クエスト"}
            </span>
          </div>
          <div className="mt-2 text-sm" style={{ color: "var(--color-ink-600)" }}>
            ポイント: <strong>150 {form.appPointName || "pt"}</strong>
          </div>
        </div>
      </div>

      {/* ---- 用語カスタマイズ ---- */}
      <div className="card-paper p-6 space-y-5 mb-5">
        <div>
          <h2 className="text-sm font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
            💬 用語カスタマイズ
          </h2>
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            アプリ内で使用する専門用語を変更できます。変更はすべての画面に即時反映されます。
          </p>
        </div>

        {/* お題 */}
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            📜 クエスト／課題の呼び方
          </label>
          <input
            value={form.termQuest}
            onChange={(e) => set("termQuest", e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)" }}
            placeholder="お題"
          />
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            デフォルト: 「お題」。例: クエスト / 課題 / ミッション など
          </p>
        </div>

        {/* USP */}
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            ✨ 強みの呼び方
          </label>
          <input
            value={form.termUsp}
            onChange={(e) => set("termUsp", e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)" }}
            placeholder="USP"
          />
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            デフォルト: 「USP」。例: 強み / 価値 / スキル など
          </p>
        </div>

        {/* 1to1 */}
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            🤝 個別面談の呼び方
          </label>
          <input
            value={form.termOneOnOne}
            onChange={(e) => set("termOneOnOne", e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)" }}
            placeholder="1to1"
          />
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            デフォルト: 「1to1」。例: 1 on 1 / 面談 / ミーティング など
          </p>
        </div>

        {/* 外部ゲスト */}
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            🌐 メンバー外の相手の呼び方
          </label>
          <input
            value={form.termExternalGuest}
            onChange={(e) => set("termExternalGuest", e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)" }}
            placeholder="外部ゲスト"
          />
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            デフォルト: 「外部ゲスト」。例: ビジター / 招待者 など
          </p>
        </div>

        {/* ご縁 */}
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            🕸️ 人脈紹介機能の呼び方
          </label>
          <input
            value={form.termEnishi}
            onChange={(e) => set("termEnishi", e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)" }}
            placeholder="ご縁"
          />
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            デフォルト: 「ご縁」。例: リファーラル / 紹介 など
          </p>
        </div>

        {/* ビジネスコミュニティ */}
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            🏢 母体となるビジネスコミュニティの呼び方
          </label>
          <input
            value={form.termBusinessCommunity}
            onChange={(e) => set("termBusinessCommunity", e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)" }}
            placeholder="ビジネスコミュニティ"
          />
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            デフォルト: 「ビジネスコミュニティ」。白樺チャプターでは「BNI」を設定すると、プロフィールの入会日欄が「BNI入会日」と表示されます。
          </p>
        </div>

        {/* もらった資料のメモ */}
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            📎 「もらった資料のメモ」の呼び方
          </label>
          <input
            value={form.termSheetMemo}
            onChange={(e) => set("termSheetMemo", e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)" }}
            placeholder="もらった資料のメモ"
          />
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            デフォルト: 「もらった資料のメモ」。なかまの詳細画面や外部人脈の詳細画面で、1to1でもらった資料の内容をまとめる欄の名前です。白樺チャプターでは「略歴・GAINS・1to1資料の要約」を設定しています。
          </p>
        </div>

        {/* 用語プレビュー */}
        <div className="p-4 rounded-2xl" style={{ background: "var(--color-paper-200)" }}>
          <p className="text-xs font-medium mb-2" style={{ color: "var(--color-ink-500)" }}>用語プレビュー</p>
          <p className="text-sm" style={{ color: "var(--color-ink-700)" }}>
            「{form.termUsp || "USP"}を {form.termQuest || "お題"}に組み合わせて、{form.termOneOnOne || "1to1"}でなかまのカードを集めよう！」
          </p>
          <p className="text-sm mt-1" style={{ color: "var(--color-ink-700)" }}>
            「なかまの人脈から、新しい{form.termEnishi || "ご縁"}を見つけよう！」
          </p>
          <p className="text-sm mt-1" style={{ color: "var(--color-ink-700)" }}>
            「{form.termBusinessCommunity || "ビジネスコミュニティ"}入会日」
          </p>
        </div>
      </div>

      {/* ---- カラーテーマ ---- */}
      <div className="card-paper p-6 space-y-4 mb-5">
        <div>
          <h2 className="text-sm font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
            🎨 カラーテーマ
          </h2>
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            一般メンバー向け画面（管理ダッシュボードを除く）の色調を選べます。個別の色ではなく、全体の配色セットを切り替えます。
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {THEME_OPTIONS.map((t) => {
            const active = form.theme === t.value;
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => set("theme", t.value)}
                className="rounded-2xl p-3 text-left border transition"
                style={{
                  borderColor: active ? "var(--color-brand)" : "var(--color-paper-300)",
                  background: active ? "rgba(181,56,75,0.06)" : "var(--color-paper-50)",
                }}
              >
                <div className="flex items-center gap-1.5 mb-2">
                  {t.swatch.map((c, i) => (
                    <span key={i} className="w-5 h-5 rounded-full border" style={{ background: c, borderColor: "rgba(0,0,0,0.08)" }} />
                  ))}
                  {active && <Check size={14} className="ml-auto" style={{ color: "var(--color-brand)" }} />}
                </div>
                <p className="text-xs font-medium" style={{ color: "var(--color-ink-700)" }}>{t.label}</p>
                <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-400)" }}>{t.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* ---- 外部の方との連絡 ---- */}
      <div className="card-paper p-6 space-y-4 mb-5">
        <div>
          <h2 className="text-sm font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
            💬 {form.termExternalGuest}との連絡
          </h2>
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            {form.termExternalGuest}への案内を、メールで送るか、LINE・MessengerなどのDMでメンバーが直接送るか、主な手段を選びます。
            1to1の招待画面で、「相手にメールで案内する」が最初からオンかオフかが変わります（招待のたびに、メンバーが変えることもできます）。
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label={`${form.termExternalGuest}との連絡`}>
          {([
            { value: "email" as const, icon: "📧", label: "メール主体（初期設定）", desc: "招待のときに、相手のメールアドレスを入れて、メールで案内します" },
            { value: "dm" as const, icon: "💬", label: "DM主体", desc: "招待URLを、メンバーがLINE・Messengerなどで直接送ります。メールアドレスは入れません" },
          ]).map((o) => {
            const active = form.externalContactMode === o.value;
            return (
              <button key={o.value} type="button" role="radio" aria-checked={active} onClick={() => set("externalContactMode", o.value)}
                className="rounded-2xl p-3 text-left border transition"
                style={{
                  borderColor: active ? "var(--color-brand)" : "var(--color-paper-300)",
                  background: active ? "rgba(181,56,75,0.06)" : "var(--color-paper-50)",
                }}>
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-sm font-medium" style={{ color: "var(--color-ink-700)" }}>{o.icon} {o.label}</span>
                  {active && <Check size={14} className="ml-auto" style={{ color: "var(--color-brand)" }} />}
                </div>
                <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>{o.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* ---- タイムゾーン設定 ---- */}
      <div className="card-paper p-6 space-y-4 mb-5">
        <div>
          <h2 className="text-sm font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
            🕐 タイムゾーン設定
          </h2>
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            ミーティングの日時表示や管理画面に適用されるシステムのタイムゾーンです。
          </p>
        </div>
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            システムタイムゾーン
          </label>
          <select
            value={form.timezone}
            onChange={(e) => set("timezone", e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-100)" }}
          >
            {TIMEZONE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* ---- 日程調整のURL設定 ---- */}
      <div className="card-paper p-6 space-y-4 mb-5">
        <div>
          <h2 className="text-sm font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
            🔗 日程調整のURLの有効期間
          </h2>
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            メンバーが外部の方と共有する日程調整のURLは、恒久的なものではなく期限付きで発行されます。
            発行してからここで設定した時間が経つと自動的に無効になり、共有した相手はページを開けなくなります
            （既に確定した予約自体には影響しません）。
            1to1の公開予約URLに使われるほか、ミーティング・定例会を主催する画面で{form.termExternalGuest}用の共有URLを先に発行するときの、有効期間の初期値になります
            （作成画面では、そのつど変えることもできます）。
          </p>
        </div>
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
            有効期間
          </label>
          <select
            value={form.schedulerLinkValidityHours}
            onChange={(e) => set("schedulerLinkValidityHours", Number(e.target.value))}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-100)" }}
          >
            {SCHEDULER_LINK_VALIDITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* ---- キャラクター画像 ---- */}
      <div className="card-paper p-6 space-y-4 mb-5">
        <div>
          <h2 className="text-sm font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
            🧙 トップキャラクター画像
          </h2>
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            ログイン画面などに大きく表示されるキャラクター画像。GIFファイル（アニメーションGIF含む）・PNG・JPEGに対応。
          </p>
        </div>

        {/* プレビュー */}
        <div className="flex items-center gap-4">
          <div className="w-28 h-28 rounded-2xl overflow-hidden flex items-center justify-center shrink-0"
            style={{ background: "var(--color-paper-200)", border: "2px solid var(--color-paper-300)" }}>
            {characterPreview ? (
              <img src={characterPreview} alt="キャラクタープレビュー" className="w-full h-full object-contain" />
            ) : hasCustomCharacter ? (
              <img src={`${API_BASE_URL}/character-image?t=${uploadTs || Date.now()}`} alt="現在のキャラクター" className="w-full h-full object-contain" />
            ) : (
              <img src="/character-default.png" alt="デフォルトキャラクター" className="w-full h-full object-contain" />
            )}
          </div>
          <div className="flex flex-col gap-2 flex-1">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/gif"
              className="hidden"
              onChange={handleFileSelect}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadCharacter.isPending}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition hover:opacity-80 disabled:opacity-50"
              style={{ background: "var(--color-brand)", color: "white" }}
            >
              <Upload size={15} />
              {uploadCharacter.isPending ? "アップロード中..." : "画像を変更する"}
            </button>
            {hasCustomCharacter || characterPreview ? (
              <button
                onClick={() => resetCharacter.mutate()}
                disabled={resetCharacter.isPending}
                className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition hover:opacity-80 disabled:opacity-50"
                style={{ background: "var(--color-paper-300)", color: "var(--color-ink-700)" }}
              >
                <RotateCcw size={14} />
                デフォルトに戻す
              </button>
            ) : (
              <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>
                <ImageIcon size={12} className="inline mr-1" />
                現在はデフォルト画像を使用中
              </p>
            )}
            {uploadCharacter.isSuccess && (
              <p className="text-xs" style={{ color: "var(--color-success)" }}>✅ アップロード完了</p>
            )}
            {uploadCharacter.isError && (
              <p className="text-xs" style={{ color: "var(--color-brand)" }}>
                ❌ {uploadCharacter.error instanceof Error ? uploadCharacter.error.message : "アップロードに失敗しました"}
              </p>
            )}
          </div>
        </div>
      </div>

      </div>

      <button
        onClick={() => save.mutate()}
        disabled={save.isPending}
        className="w-full py-3 rounded-2xl font-semibold text-white transition hover:opacity-80 flex items-center justify-center gap-2 disabled:opacity-50"
        style={{ background: "var(--color-brand)" }}
      >
        <Save size={16} />
        {save.isPending ? "保存中..." : "設定を保存する"}
      </button>

      {/* ---- 管理者ユーザー管理 ---- */}
      <AdminUsersSection currentAdminId={user?.adminId ?? user?.id ?? ""} qc={qc} />
    </div>
  );
}

type AdminRoleKey = "admin" | "super_admin" | "stats";

const ROLE_LABELS: Record<string, string> = {
  admin: "管理者",
  super_admin: "スーパー管理者",
  stats: "メンバートラフィックライトレポート",
};

function RoleSelect({ value, onChange, disabled }: { value: AdminRoleKey; onChange: (v: AdminRoleKey) => void; disabled?: boolean }) {
  return (
    <>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as AdminRoleKey)}
        disabled={disabled}
        className="w-full px-3 py-2 rounded-xl border text-sm disabled:opacity-60"
        style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-100)" }}
      >
        <option value="admin">管理者</option>
        <option value="super_admin">スーパー管理者</option>
        <option value="stats">メンバートラフィックライトレポート（メンバートラフィックライトレポート・トレーニングレポートの閲覧・取り込みだけ）</option>
      </select>
      {value === "stats" && (
        <p className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>
          管理ダッシュボードの「メンバートラフィックライトレポート」と「トレーニングレポート」だけを使えます（レポートを見る・取り込む）。メンバー管理や設定など、ほかの機能は使えません。
        </p>
      )}
    </>
  );
}

/** 管理者1人ぶんの行。鉛筆ボタンで、名前・メールアドレス・権限をその場で編集できる */
function AdminUserRow({ admin, isSelf, deleting, onDelete, qc }: {
  admin: AdminUser; isSelf: boolean; deleting: boolean; onDelete: () => void; qc: ReturnType<typeof useQueryClient>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(admin.name);
  const [email, setEmail] = useState(admin.email);
  const [role, setRole] = useState<AdminRoleKey>((admin.role as AdminRoleKey) in ROLE_LABELS ? (admin.role as AdminRoleKey) : "admin");
  const [error, setError] = useState("");

  function startEdit() {
    setName(admin.name);
    setEmail(admin.email);
    setRole((admin.role as AdminRoleKey) in ROLE_LABELS ? (admin.role as AdminRoleKey) : "admin");
    setError("");
    setEditing(true);
  }

  const saveMutation = useMutation({
    mutationFn: () => api.patch(`/admin/admins/${admin.id}`, { name: name.trim(), email: email.trim(), role }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "admins"] });
      setEditing(false);
    },
    onError: (e: Error) => setError(e.message),
  });

  const changed = name.trim() !== admin.name || email.trim().toLowerCase() !== admin.email || role !== admin.role;

  if (editing) {
    return (
      <div className="p-4 rounded-2xl space-y-3" style={{ background: "var(--color-paper-200)", border: "1px solid var(--color-paper-300)" }}>
        <p className="text-xs font-semibold" style={{ color: "var(--color-ink-700)" }}>
          管理者の情報を編集{isSelf ? "（あなた）" : ""}
        </p>
        {error && (
          <p className="text-xs px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.1)", color: "var(--color-brand)" }}>
            ⚠️ {error}
          </p>
        )}
        <div>
          <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>氏名 *</label>
          <input value={name} onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-100)", fontSize: "16px" }} />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>メールアドレス *</label>
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email"
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-100)", fontSize: "16px" }} />
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>
            変更すると、次回から新しいメールアドレスでログインします。メンバーとしても同じメールアドレスを使っている場合は、メンバー画面とのつながりが外れるので、ご注意ください。
          </p>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>権限</label>
          <RoleSelect value={role} onChange={setRole} disabled={isSelf} />
          {isSelf && (
            <p className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>
              自分自身の権限は変更できません（ログインできなくなるのを防ぐためです）。
            </p>
          )}
        </div>
        <div className="flex gap-2 pt-1">
          <button onClick={() => setEditing(false)}
            className="flex-1 py-2 rounded-xl text-sm"
            style={{ background: "var(--color-paper-300)", color: "var(--color-ink-600)" }}>
            キャンセル
          </button>
          <button onClick={() => saveMutation.mutate()}
            disabled={!name.trim() || !email.trim() || !changed || saveMutation.isPending}
            className="flex-1 py-2 rounded-xl text-sm font-medium text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
            style={{ background: "var(--color-brand)" }}>
            {saveMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            保存する
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 py-2.5 px-3 rounded-2xl"
      style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>{admin.name}</p>
          <span className="text-xs px-2 py-0.5 rounded-full shrink-0"
            style={{
              background: admin.role === "super_admin" ? "rgba(181,56,75,0.1)" : admin.role === "stats" ? "rgba(99,102,241,0.12)" : "var(--color-paper-200)",
              color: admin.role === "super_admin" ? "var(--color-brand)" : "var(--color-ink-500)",
            }}>
            {ROLE_LABELS[admin.role] ?? admin.role}
          </span>
          {isSelf && (
            <span className="text-xs px-2 py-0.5 rounded-full shrink-0"
              style={{ background: "rgba(90,140,92,0.1)", color: "var(--color-success)" }}>
              あなた
            </span>
          )}
        </div>
        <p className="text-xs mt-0.5 truncate" style={{ color: "var(--color-ink-400)" }}>{admin.email}</p>
      </div>
      <button onClick={startEdit}
        className="p-1.5 rounded-lg transition hover:opacity-70 shrink-0"
        style={{ color: "var(--color-ink-500)" }} title="編集" aria-label={`${admin.name}さんの情報を編集`}>
        <Pencil size={15} />
      </button>
      {!isSelf && (
        <button onClick={onDelete} disabled={deleting}
          className="p-1.5 rounded-lg transition hover:opacity-70 disabled:opacity-40 shrink-0"
          style={{ color: "var(--color-brand)" }} title="削除" aria-label={`${admin.name}さんを削除`}>
          <Trash2 size={15} />
        </button>
      )}
    </div>
  );
}

// ================================================================
// 管理者ユーザー管理セクション
// ================================================================
function AdminUsersSection({ currentAdminId, qc }: { currentAdminId: string; qc: ReturnType<typeof useQueryClient> }) {
  const [showForm, setShowForm] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "super_admin" | "stats">("admin");
  const [formError, setFormError] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "admins"],
    queryFn: () => api.get<{ data: AdminUser[] }>("/admin/admins"),
  });
  const admins = data?.data ?? [];

  const addMutation = useMutation({
    mutationFn: () => api.post("/admin/admins", { email: newEmail.trim(), name: newName.trim(), role: newRole }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "admins"] });
      setNewEmail("");
      setNewName("");
      setNewRole("admin");
      setShowForm(false);
      setFormError("");
    },
    onError: (e: Error) => setFormError(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/admins/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "admins"] }),
  });

  return (
    <div className="card-paper p-6 space-y-4 mt-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
            👮 管理者ユーザー
          </h2>
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
            管理ダッシュボードにログインできるアカウントを管理します。
          </p>
        </div>
        <button
          onClick={() => { setShowForm((v) => !v); setFormError(""); }}
          className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl font-medium transition hover:opacity-80"
          style={{ background: "var(--color-brand)", color: "white" }}
        >
          <Plus size={13} />
          追加
        </button>
      </div>

      {/* 追加フォーム */}
      {showForm && (
        <div className="p-4 rounded-2xl space-y-3" style={{ background: "var(--color-paper-200)" }}>
          <p className="text-xs font-semibold" style={{ color: "var(--color-ink-700)" }}>新しい管理者を追加</p>
          {formError && (
            <p className="text-xs px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.1)", color: "var(--color-brand)" }}>
              ⚠️ {formError}
            </p>
          )}
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>氏名 *</label>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="山田 太郎"
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-100)", fontSize: "16px" }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>メールアドレス *</label>
            <input
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="admin@example.com"
              type="email"
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-100)", fontSize: "16px" }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>権限</label>
            <RoleSelect value={newRole} onChange={setNewRole} />
          </div>
          <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>
            ※ 登録後、そのメールアドレスでOTPログインが可能になります。
          </p>
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => { setShowForm(false); setFormError(""); }}
              className="flex-1 py-2 rounded-xl text-sm"
              style={{ background: "var(--color-paper-300)", color: "var(--color-ink-600)" }}
            >
              キャンセル
            </button>
            <button
              onClick={() => addMutation.mutate()}
              disabled={!newEmail.trim() || !newName.trim() || addMutation.isPending}
              className="flex-1 py-2 rounded-xl text-sm font-medium text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
              style={{ background: "var(--color-brand)" }}
            >
              {addMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              追加する
            </button>
          </div>
        </div>
      )}

      {/* 管理者一覧 */}
      {isLoading ? (
        <div className="flex justify-center py-4">
          <Loader2 size={20} className="animate-spin" style={{ color: "var(--color-brand)" }} />
        </div>
      ) : admins.length === 0 ? (
        <p className="text-sm text-center py-4" style={{ color: "var(--color-ink-400)" }}>管理者が登録されていません</p>
      ) : (
        <div className="space-y-2">
          {admins.map((admin) => (
            <AdminUserRow
              key={admin.id}
              admin={admin}
              isSelf={admin.id === currentAdminId}
              deleting={deleteMutation.isPending}
              qc={qc}
              onDelete={() => {
                if (window.confirm(`「${admin.name}」を管理者から削除しますか？`)) {
                  deleteMutation.mutate(admin.id);
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
