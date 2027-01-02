// src/app/admin/page.tsx
// B.26: 老師端使用量 admin dashboard
// 2026-12-26：全面升級奶油風 Neo-brutalist 寬版大字設計（1680px），並新增珍奶贊助各入口點擊統計表
"use client";

import React, { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NeoCard, PillBtn } from '@/components/Neo';
import { BobaCupIcon } from '@/components/BobaSupport';
import {
  Loader2,
  AlertCircle,
  Lock,
  RefreshCw,
  ArrowLeft,
  TrendingUp,
  Users,
  FileText,
  AlertTriangle,
  BarChart3,
  Target,
  LogOut,
  Wallet,
} from 'lucide-react';
import { PirlsLogo } from '@/components/PirlsLogo';
import { getAdminStats, type AdminStats } from '@/lib/api';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
} from 'recharts';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'pirls-admin-key';

const PIRLS_LEVEL_LABEL: Record<string, string> = {
  'locate & retrieve': '訊息提取',
  'make straightforward inferences': '直接推論',
  'interpret & integrate': '詮釋整合',
  'evaluate & critique': '評估批判',
};

const BOBA_ENTRY_ROWS: Array<[string, string]> = [
  ['boba-nav', '首頁頂部導覽列'],
  ['boba-quota', 'AI 額度提醒卡'],
  ['boba-result', '題組生成結果卡'],
  ['boba-footer', '首頁頁尾按鈕'],
  ['boba-float', '首頁右下角浮動鈕'],
  ['boba-ext', '擴充套件安裝說明頁'],
];

export default function AdminPage() {
  const [adminKey, setAdminKey] = useState<string>('');
  const [authed, setAuthed] = useState(false);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [reloadSignal, setReloadSignal] = useState(0);

  // 載入 sessionStorage 內已有的 key
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (saved) {
      setAdminKey(saved);
      setAuthed(true);
    }
  }, []);

  // 已驗證 → fetch
  useEffect(() => {
    if (!authed || !adminKey) return;
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    (async () => {
      try {
        const data = await getAdminStats(adminKey);
        if (!cancelled) setStats(data);
      } catch (e: any) {
        if (cancelled) return;
        setError(e?.message ?? '載入失敗');
        if ((e?.message ?? '').includes('未授權') || (e?.message ?? '').includes('403')) {
          sessionStorage.removeItem(STORAGE_KEY);
          setAuthed(false);
          setAdminKey('');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authed, adminKey, reloadSignal]);

  const handleLogin = (e: FormEvent) => {
    e.preventDefault();
    if (!adminKey.trim()) return;
    sessionStorage.setItem(STORAGE_KEY, adminKey.trim());
    setAuthed(true);
  };

  const handleLogout = () => {
    sessionStorage.removeItem(STORAGE_KEY);
    setAuthed(false);
    setAdminKey('');
    setStats(null);
  };

  // ---- 計算衍生指標 ----
  const derived = useMemo(() => {
    if (!stats) return null;
    const totalGen = stats.totals.imageGen + stats.totals.textGen;
    const totalFail = stats.totals.imageGenFailed + stats.totals.textGenFailed;
    const failRate = totalGen + totalFail > 0 ? (totalFail / (totalGen + totalFail)) * 100 : 0;
    const successRate = 100 - failRate;

    const chartData = stats.dailyStats.map((d) => ({
      date: d.date.slice(5),
      圖片: d['generate-images'] ?? 0,
      文字: d['generate-text'] ?? 0,
      失敗: (d['generate-images-failed'] ?? 0) + (d['generate-text-failed'] ?? 0),
      交卷: d['submit-quiz'] ?? 0,
    }));

    const pieData = [
      { name: '成功', value: totalGen, color: '#5E9968' },
      { name: '失敗', value: totalFail, color: '#D9534F' },
    ];

    const radarData = stats.pirlsBreakdown.map((b) => ({
      level: PIRLS_LEVEL_LABEL[b.level] ?? b.level,
      accuracy: Math.round(b.accuracy),
      fullMark: 100,
    }));

    return { totalGen, totalFail, failRate, successRate, chartData, pieData, radarData };
  }, [stats]);

  // ---- 登入畫面 ----
  if (!authed) {
    return (
      <div className="min-h-screen flex flex-col justify-between px-4 sm:px-8 py-6 text-ink">
        <header className="w-full max-w-[min(1440px,95vw)] mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-card border-neo rounded-[22px] md:rounded-full shadow-neo">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-cream border-neo p-1 shadow-neo-sm shrink-0">
                <PirlsLogo className="w-full h-full" />
              </div>
              <div>
                <div className="text-base sm:text-lg font-extrabold leading-tight">QuestionCraft PRO · 管理後台</div>
                <p className="text-sm text-muted-foreground">石門國小 · 使用量與額度監控</p>
              </div>
            </div>
            <Link href="/">
              <PillBtn color="bg-cream" sm>
                <ArrowLeft className="h-4 w-4" />
                <span>返回首頁</span>
              </PillBtn>
            </Link>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center py-8">
          <NeoCard className="w-full max-w-xl p-6 sm:p-10 space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-lemon border-neo shadow-neo-sm flex items-center justify-center shrink-0">
                <Lock className="h-7 w-7 text-ink" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-ink">管理員驗證入口</h1>
                <p className="text-sm sm:text-base text-ink-soft mt-0.5">輸入 Admin Key 查看 30 天使用量、共用額度與點擊統計</p>
              </div>
            </div>

            {error && (
              <Alert variant="destructive" className="border-neo rounded-2xl bg-rose/20">
                <AlertCircle className="h-5 w-5" />
                <AlertTitle className="font-extrabold">驗證失敗</AlertTitle>
                <AlertDescription className="text-base">{error}</AlertDescription>
              </Alert>
            )}

            <form onSubmit={handleLogin} className="space-y-5">
              {/* a11y: 隱形 username 欄滿足瀏覽器密碼管理器規範 */}
              <input
                type="text"
                name="username"
                autoComplete="username"
                value="admin"
                readOnly
                aria-hidden="true"
                tabIndex={-1}
                style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px' }}
              />
              <div className="space-y-2">
                <Label htmlFor="key" className="text-base sm:text-lg font-extrabold text-ink">
                  Admin Key
                </Label>
                <Input
                  id="key"
                  type="password"
                  value={adminKey}
                  onChange={(e) => setAdminKey(e.target.value)}
                  placeholder="請輸入管理員密碼"
                  autoComplete="current-password"
                  className="h-14 rounded-2xl border-[2px] border-ink bg-cream/80 focus-visible:bg-white px-5 text-lg md:text-lg font-bold shadow-neo-sm focus-visible:ring-0"
                  required
                />
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Key 由阿凱老師保管。輸入後只暫存於 sessionStorage，關閉分頁就會清除。
                </p>
              </div>
              <Button
                type="submit"
                className="w-full h-14 text-lg font-extrabold border-neo rounded-full bg-coral hover:bg-coral text-white shadow-neo neo-press"
              >
                進入統計後台
              </Button>
            </form>
          </NeoCard>
        </main>

        <footer className="w-full max-w-[min(1440px,95vw)] mx-auto text-center text-sm text-muted-foreground">
          Made with <span aria-label="愛心">❤️</span> by{' '}
          <a href="https://cagoooo.github.io/Akai/" target="_blank" rel="noopener noreferrer" className="font-bold underline decoration-dotted underline-offset-4 text-ink">
            阿凱老師
          </a>{' '}
          · 桃園市龍潭區石門國民小學
        </footer>
      </div>
    );
  }

  // ---- 已驗證 → 寬版管理後台 ----
  const quotaPct =
    stats?.quotaPool && stats.quotaPool.budgetTwd > 0
      ? Math.min(100, (stats.quotaPool.spentTwd / stats.quotaPool.budgetTwd) * 100)
      : 0;

  return (
    <div className="min-h-screen px-4 sm:px-6 lg:px-8 py-5 sm:py-7 text-ink">
      <div className="w-full max-w-[min(1680px,96vw)] mx-auto space-y-6">
        {/* 頂部導覽列 */}
        <header className="flex flex-wrap items-center justify-between gap-4 px-5 sm:px-7 py-4 bg-card border-neo rounded-[24px] md:rounded-full shadow-neo">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-cream border-neo p-1 shadow-neo-sm shrink-0">
              <PirlsLogo className="w-full h-full" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-ink leading-tight truncate">
                使用量與額度管理總覽
              </h1>
              <p className="text-sm sm:text-base text-muted-foreground mt-0.5">
                過去 30 天出題統計・共用額度池・引導與珍奶按鈕成效
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <PillBtn
              color="bg-sky"
              sm
              onClick={() => setReloadSignal((s) => s + 1)}
              disabled={isLoading}
            >
              <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} />
              <span>重新整理</span>
            </PillBtn>
            <PillBtn color="bg-peach" sm onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
              <span>登出</span>
            </PillBtn>
            <Link href="/">
              <PillBtn color="bg-card" sm>
                <ArrowLeft className="h-4 w-4" />
                <span>回首頁</span>
              </PillBtn>
            </Link>
          </div>
        </header>

        {isLoading && !stats && (
          <NeoCard className="p-12 flex flex-col items-center justify-center gap-4">
            <Loader2 className="h-12 w-12 text-coral animate-spin" />
            <p className="text-lg font-bold text-ink-soft">正在讀取過去 30 天統計資料…</p>
          </NeoCard>
        )}

        {error && (
          <Alert variant="destructive" className="border-neo rounded-[20px] bg-rose/20 p-5">
            <AlertCircle className="h-5 w-5" />
            <AlertTitle className="text-lg font-extrabold">讀取失敗</AlertTitle>
            <AlertDescription className="text-base mt-1">{error}</AlertDescription>
          </Alert>
        )}

        {stats && derived && (
          <>
            {/* KPI 卡片列 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
              <NeoCard shadow="md" className="p-5 sm:p-6 bg-card">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm sm:text-base font-extrabold text-ink-soft">30 天出題總次數</span>
                  <span className="w-10 h-10 rounded-xl bg-sky/70 border-neo flex items-center justify-center shrink-0">
                    <TrendingUp className="h-5 w-5 text-ink" />
                  </span>
                </div>
                <div className="mt-3 text-3xl sm:text-4xl font-extrabold tabular-nums text-ink">
                  {derived.totalGen}
                </div>
                <p className="mt-2 text-sm sm:text-base text-muted-foreground">
                  圖片 <b className="text-ink tabular-nums">{stats.totals.imageGen}</b>・文字 <b className="text-ink tabular-nums">{stats.totals.textGen}</b>
                </p>
              </NeoCard>

              <NeoCard shadow="md" className="p-5 sm:p-6 bg-card">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm sm:text-base font-extrabold text-ink-soft">AI 生成成功率</span>
                  <span className="w-10 h-10 rounded-xl bg-sage/75 border-neo flex items-center justify-center shrink-0">
                    <AlertTriangle className="h-5 w-5 text-ink" />
                  </span>
                </div>
                <div
                  className={cn(
                    'mt-3 text-3xl sm:text-4xl font-extrabold tabular-nums',
                    derived.successRate >= 95
                      ? 'text-sage-deep'
                      : derived.successRate >= 85
                        ? 'text-amber-600'
                        : 'text-destructive'
                  )}
                >
                  {derived.successRate.toFixed(1)}%
                </div>
                <p className="mt-2 text-sm sm:text-base text-muted-foreground">
                  30 天內失敗 <b className="text-ink tabular-nums">{derived.totalFail}</b> 次
                </p>
              </NeoCard>

              <NeoCard shadow="md" className="p-5 sm:p-6 bg-card">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm sm:text-base font-extrabold text-ink-soft">累計學生作答</span>
                  <span className="w-10 h-10 rounded-xl bg-lemon border-neo flex items-center justify-center shrink-0">
                    <Users className="h-5 w-5 text-ink" />
                  </span>
                </div>
                <div className="mt-3 text-3xl sm:text-4xl font-extrabold tabular-nums text-ink">
                  {stats.totalSubmissions}
                </div>
                <p className="mt-2 text-sm sm:text-base text-muted-foreground">所有時間累計交卷份數</p>
              </NeoCard>

              <NeoCard shadow="md" className="p-5 sm:p-6 bg-card">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm sm:text-base font-extrabold text-ink-soft">學生平均答對率</span>
                  <span className="w-10 h-10 rounded-xl bg-peach border-neo flex items-center justify-center shrink-0">
                    <Target className="h-5 w-5 text-ink" />
                  </span>
                </div>
                <div className="mt-3 text-3xl sm:text-4xl font-extrabold tabular-nums text-ink">
                  {stats.avgAccuracy !== null ? `${stats.avgAccuracy.toFixed(1)}%` : '—'}
                </div>
                <p className="mt-2 text-sm sm:text-base text-muted-foreground">
                  30 天內分享 <b className="text-ink tabular-nums">{stats.totals.shares}</b> 次線上測驗
                </p>
              </NeoCard>
            </div>

            {/* 本月共用額度池 */}
            {stats.quotaPool && (
              <NeoCard className="p-6 sm:p-7 bg-lemon/35 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-11 h-11 rounded-2xl bg-lemon border-neo shadow-neo-sm flex items-center justify-center shrink-0">
                      <Wallet className="h-5 w-5 text-ink" />
                    </span>
                    <div>
                      <p className="text-sm sm:text-base font-bold text-ink-soft">
                        本月共用額度池（{stats.quotaPool.month}，依 token 數估算）
                      </p>
                      <h2
                        className={cn(
                          'text-2xl sm:text-3xl font-extrabold tabular-nums',
                          stats.quotaPool.allowed ? 'text-ink' : 'text-destructive'
                        )}
                      >
                        NT${stats.quotaPool.spentTwd.toFixed(1)} / NT${stats.quotaPool.budgetTwd.toFixed(0)}
                        <span className="ml-2 text-base sm:text-lg font-bold text-ink-soft">
                          （{Math.round(quotaPct)}%）
                        </span>
                      </h2>
                    </div>
                  </div>
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full border-neo px-4 py-1.5 text-sm sm:text-base font-extrabold shadow-neo-sm',
                      stats.quotaPool.allowed ? 'bg-sage text-ink' : 'bg-rose text-ink'
                    )}
                  >
                    {stats.quotaPool.allowed ? '✅ 額度正常供應中' : '🌙 已達本月上限，改引導擴充套件'}
                  </span>
                </div>

                <div className="h-4 w-full rounded-full border-neo bg-card overflow-hidden">
                  <div
                    className={cn('h-full transition-[width] duration-500', stats.quotaPool.allowed ? 'bg-sage-deep' : 'bg-destructive')}
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
                <p className="text-sm sm:text-base text-ink-soft">
                  本月 AI 呼叫 <b className="text-ink tabular-nums">{stats.quotaPool.calls}</b> 次・下個月 1 日（台北時間）自動歸零・實際費用以 Google 帳單為準
                </p>
              </NeoCard>
            )}

            {/* 引導點擊統計 ＋ 珍奶贊助按鈕點擊統計（桌機雙欄並排） */}
            {stats.guideClicks && (() => {
              const gc = stats.guideClicks!;
              const guideRows: [string, string][] = [
                ['daily', '今天 3 次用完的引導卡'],
                ['pool', '本月共用額度用完的引導卡'],
                ['last-one', '剩最後 1 次的提醒'],
                ['banner', '首頁精簡橫幅'],
                ['hero', '首頁大螢幕介紹卡'],
              ];
              const n = (src: string, t: string) => gc[`guide-${src}-${t}`] ?? 0;
              const guideTotal = guideRows.reduce(
                (sum, [src]) =>
                  sum + n(src, 'store') + n(src, 'review') + n(src, 'install') + n(src, 'skill') + n(src, 'skill-guide'),
                0
              );
              const bobaOpenTotal = BOBA_ENTRY_ROWS.reduce((sum, [src]) => sum + n(src, 'open'), 0);
              const bobaGoTotal = BOBA_ENTRY_ROWS.reduce((sum, [src]) => sum + n(src, 'bobame'), 0);

              return (
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-6 items-stretch">
                  {/* 擴充套件／Gemini 技能引導點擊 */}
                  <NeoCard className="p-6 flex flex-col justify-between min-w-0">
                    <div>
                      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                        <div>
                          <h2 className="text-xl sm:text-2xl font-extrabold text-ink">
                            🧩 擴充套件／Gemini 技能引導點擊
                          </h2>
                          <p className="text-sm sm:text-base text-muted-foreground mt-0.5">過去 30 天匿名次數</p>
                        </div>
                        <span className="rounded-full bg-sky/60 border-neo px-4 py-1 text-base font-extrabold tabular-nums">
                          共 {guideTotal} 次
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-sm sm:text-base">
                          <thead>
                            <tr className="border-b-[1.5px] border-ink text-left text-ink-soft">
                              <th className="py-2.5 pr-3 font-extrabold">出現位置</th>
                              <th className="py-2.5 px-2 font-extrabold text-right whitespace-nowrap">加到 Chrome</th>
                              <th className="py-2.5 px-2 font-extrabold text-right whitespace-nowrap">五星好評</th>
                              <th className="py-2.5 px-2 font-extrabold text-right whitespace-nowrap">安裝說明</th>
                              <th className="py-2.5 px-2 font-extrabold text-right whitespace-nowrap">一鍵裝技能</th>
                              <th className="py-2.5 pl-2 font-extrabold text-right whitespace-nowrap">下載器／教學</th>
                            </tr>
                          </thead>
                          <tbody>
                            {guideRows.map(([src, label]) => (
                              <tr key={src} className="border-b border-line hover:bg-cream/70">
                                <td className="py-3 pr-3 font-bold text-ink">{label}</td>
                                <td className="py-3 px-2 text-right tabular-nums">{n(src, 'store')}</td>
                                <td className="py-3 px-2 text-right tabular-nums">{n(src, 'review')}</td>
                                <td className="py-3 px-2 text-right tabular-nums">{n(src, 'install')}</td>
                                <td className="py-3 px-2 text-right tabular-nums">{n(src, 'skill')}</td>
                                <td className="py-3 pl-2 text-right tabular-nums">{n(src, 'skill-guide')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground mt-4">
                      只記錄按鈕點擊次數；實際商店安裝與評分請看 Chrome 開發人員資訊主頁。
                    </p>
                  </NeoCard>

                  {/* 珍奶贊助各入口點擊統計 */}
                  <NeoCard className="p-6 flex flex-col justify-between min-w-0 bg-cream/40">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                        <div className="flex items-center gap-2.5">
                          <BobaCupIcon size={34} />
                          <div>
                            <h2 className="text-xl sm:text-2xl font-extrabold text-ink">珍奶贊助按鈕成效</h2>
                            <p className="text-sm sm:text-base text-muted-foreground">過去 30 天・看哪顆按鈕最有效</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-lemon border-neo px-3.5 py-1 text-sm sm:text-base font-extrabold tabular-nums">
                            開窗 {bobaOpenTotal}
                          </span>
                          <span className="rounded-full bg-peach border-neo px-3.5 py-1 text-sm sm:text-base font-extrabold tabular-nums">
                            前往 BobaMe {bobaGoTotal}
                          </span>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-sm sm:text-base">
                          <thead>
                            <tr className="border-b-[1.5px] border-ink text-left text-ink-soft">
                              <th className="py-2.5 pr-3 font-extrabold">按鈕位置</th>
                              <th className="py-2.5 px-3 font-extrabold text-right whitespace-nowrap">打開說明窗</th>
                              <th className="py-2.5 pl-3 font-extrabold text-right whitespace-nowrap">前往 BobaMe</th>
                            </tr>
                          </thead>
                          <tbody>
                            {BOBA_ENTRY_ROWS.map(([src, label]) => {
                              const opened = n(src, 'open');
                              const went = n(src, 'bobame');
                              return (
                                <tr key={src} className="border-b border-line hover:bg-card/80">
                                  <td className="py-3 pr-3 font-bold text-ink">{label}</td>
                                  <td className="py-3 px-3 text-right tabular-nums font-semibold">{opened}</td>
                                  <td className="py-3 pl-3 text-right tabular-nums font-extrabold text-sage-deep">{went}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground mt-4">
                      只記匿名點擊次數，不記是誰點；實際收到贊助以 BobaMe 後台與 Google Chat 通知為準。
                    </p>
                  </NeoCard>
                </div>
              );
            })()}

            {/* 30 天每日活動折線圖 */}
            <NeoCard className="p-6 sm:p-7">
              <div className="mb-4">
                <h2 className="text-xl sm:text-2xl font-extrabold text-ink flex items-center gap-2">
                  <BarChart3 className="h-6 w-6 text-coral" /> 30 天每日活動趨勢
                </h2>
                <p className="text-sm sm:text-base text-muted-foreground mt-0.5">圖片／文字出題、失敗次數、學生交卷份數</p>
              </div>
              <ResponsiveContainer width="100%" height={320}>
                <AreaChart data={derived.chartData}>
                  <defs>
                    <linearGradient id="colImg" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6B9DCF" stopOpacity={0.75} />
                      <stop offset="100%" stopColor="#6B9DCF" stopOpacity={0.1} />
                    </linearGradient>
                    <linearGradient id="colTxt" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#5E9968" stopOpacity={0.75} />
                      <stop offset="100%" stopColor="#5E9968" stopOpacity={0.1} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5DBC8" />
                  <XAxis dataKey="date" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Area type="monotone" dataKey="圖片" stackId="1" stroke="#6B9DCF" fill="url(#colImg)" />
                  <Area type="monotone" dataKey="文字" stackId="1" stroke="#5E9968" fill="url(#colTxt)" />
                  <Area type="monotone" dataKey="失敗" stackId="2" stroke="#D9534F" fill="#D9534F" fillOpacity={0.3} />
                  <Area type="monotone" dataKey="交卷" stackId="3" stroke="#E89B7B" fill="#E89B7B" fillOpacity={0.35} />
                </AreaChart>
              </ResponsiveContainer>
            </NeoCard>

            {/* 成敗餅圖 ＋ PIRLS 雷達 */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {derived.totalGen + derived.totalFail > 0 && (
                <NeoCard className="p-6">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-ink">成功 vs 失敗</h2>
                  <p className="text-sm sm:text-base text-muted-foreground mt-0.5 mb-4">30 天出題成敗比例</p>
                  <ResponsiveContainer width="100%" height={270}>
                    <PieChart>
                      <Pie
                        data={derived.pieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={95}
                        dataKey="value"
                        label={({ name, value, percent }) => `${name} ${value} (${(percent! * 100).toFixed(0)}%)`}
                      >
                        {derived.pieData.map((d, i) => (
                          <Cell key={i} fill={d.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </NeoCard>
              )}

              {derived.radarData.length > 0 && (
                <NeoCard className="p-6">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-ink">PIRLS 四層次答對率</h2>
                  <p className="text-sm sm:text-base text-muted-foreground mt-0.5 mb-4">所有學生作答聚合</p>
                  <ResponsiveContainer width="100%" height={270}>
                    <RadarChart data={derived.radarData}>
                      <PolarGrid />
                      <PolarAngleAxis dataKey="level" />
                      <PolarRadiusAxis angle={90} domain={[0, 100]} />
                      <Radar name="答對率" dataKey="accuracy" stroke="#6B9DCF" fill="#A8C8E8" fillOpacity={0.6} />
                      <Tooltip formatter={(v: any) => `${v}%`} />
                    </RadarChart>
                  </ResponsiveContainer>
                </NeoCard>
              )}
            </div>

            {/* 30 天詳細統計表 */}
            <NeoCard className="p-6 sm:p-7">
              <h2 className="text-xl sm:text-2xl font-extrabold text-ink flex items-center gap-2 mb-4">
                <FileText className="h-6 w-6 text-coral" /> 30 天每日詳細數字
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm sm:text-base">
                  <thead>
                    <tr className="border-b-[1.5px] border-ink text-left text-ink-soft">
                      <th className="py-3 px-3 font-extrabold">日期</th>
                      <th className="py-3 px-3 text-right font-extrabold">圖片出題</th>
                      <th className="py-3 px-3 text-right font-extrabold">文字出題</th>
                      <th className="py-3 px-3 text-right font-extrabold">失敗</th>
                      <th className="py-3 px-3 text-right font-extrabold">分享測驗</th>
                      <th className="py-3 px-3 text-right font-extrabold">學生交卷</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...stats.dailyStats].reverse().map((d) => {
                      const fails = (d['generate-images-failed'] ?? 0) + (d['generate-text-failed'] ?? 0);
                      const total = (d['generate-images'] ?? 0) + (d['generate-text'] ?? 0) + fails;
                      if (total === 0 && (d['share-quiz'] ?? 0) === 0 && (d['submit-quiz'] ?? 0) === 0) return null;
                      return (
                        <tr key={d.date} className="border-b border-line hover:bg-cream/80">
                          <td className="py-3 px-3 font-mono font-bold text-ink">{d.date}</td>
                          <td className="py-3 px-3 text-right tabular-nums font-semibold text-sky-deep">{d['generate-images'] ?? 0}</td>
                          <td className="py-3 px-3 text-right tabular-nums font-semibold text-sage-deep">{d['generate-text'] ?? 0}</td>
                          <td className="py-3 px-3 text-right tabular-nums font-bold text-destructive">{fails || ''}</td>
                          <td className="py-3 px-3 text-right tabular-nums">{d['share-quiz'] ?? 0}</td>
                          <td className="py-3 px-3 text-right tabular-nums font-semibold text-coral">{d['submit-quiz'] ?? 0}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {stats.dailyStats.every((d) => Object.keys(d).filter((k) => k !== 'date').length === 0) && (
                  <p className="text-center text-base text-muted-foreground py-8">過去 30 天還沒有資料</p>
                )}
              </div>
            </NeoCard>
          </>
        )}
      </div>
    </div>
  );
}
