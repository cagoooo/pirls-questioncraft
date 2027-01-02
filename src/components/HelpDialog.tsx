"use client";

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { PillBtn } from '@/components/Neo';
import {
  BookOpen,
  Lightbulb,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Sparkles,
  FileText,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { GEMINI_SKILL_SHARE_URL, GEMINI_SKILL_TOAST } from '@/lib/geminiSkill';
import { trackGuideClick } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';

/**
 * 操作使用步驟 Dialog — 2026-12-26 全面重設計：
 * - 寬版互動式分步導覽（桌機左步驟清單＋右聚焦卡片，告別超長垂直文字牆）
 * - 支援一鍵啟動「🔦 互動聚光燈導覽」與「📖 填入範例短文試玩」
 * - 內容同步更新至最新功能（快速 5 題、Chrome 畫面擷取、全螢幕教室投影 QR、段落編號、閱讀引導與答案依據）
 */

interface Step {
  emoji: string;
  shortTitle: string;
  title: string;
  summary: string;
  highlights: string[];
  tip: string;
  /** 步驟主色：bg-peach / bg-sage / bg-sky / bg-lemon / bg-rose */
  color: string;
}

const STEPS: Step[] = [
  {
    emoji: '📷',
    shortTitle: '提供素材',
    title: '上傳課文照片、擷取畫面，或直接貼上文章',
    summary: '支援多元教材輸入，不用自己重打課文，30 秒準備好素材！',
    highlights: [
      '上傳 1～4 張課本、講義或學習單照片，也能直接 Ctrl+V 貼上截圖',
      '電腦版 Chrome 可點「擷取分頁／視窗畫面」直接框選電子書文章',
      '沒有圖片也能切到「貼上文本」，或點「📖 試試範例短文」一鍵體驗',
    ],
    tip: '圖片越清晰、文字越端正，AI 辨識課文與排版就越準確；純文章建議 200～1000 字效果最好。',
    color: 'bg-peach',
  },
  {
    emoji: '⚙️',
    shortTitle: '選擇規格',
    title: '挑題數（5／8／10 題）、語言與適讀年級',
    summary: '依據課堂時間與學生程度自由調整，還能讓 AI 先把艱深文章改寫成適合該年級的讀本！',
    highlights: [
      '快速 5 題（課堂暖身）、標準 8 題（四層次各 2 題）、延伸 10 題（加強提取與推論）',
      '題目語言可選「繁體中文」或「English（英文出題、中文閱讀引導）」',
      '「適讀年級」支援國小一年級～國中九年級，改寫後的文章與題目自動對齊',
    ],
    tip: '想帶低中年級讀長文時，先選對應年級，AI 會把句子改短、難詞換淺白再出題。',
    color: 'bg-sage',
  },
  {
    emoji: '🚀',
    shortTitle: '登入並生成',
    title: '登入 Google 帳號，一鍵生成 PIRLS 四層次題組',
    summary: '免申請 API 金鑰！用任意 Google 帳號登入即可使用每天 3 次免費共用額度。',
    highlights: [
      '完成中間「我不是機器人」小框，再點珊瑚紅大按鈕即可開始生成',
      'AI 約 15～25 秒完成四層次選擇題、干擾選項、閱讀引導與答案依據',
      '若每天 3 次用完，可點「✨ Gemini 技能」一鍵加入自己帳號（免下載免金鑰），或免費裝「Chrome 擴充套件」無限出題',
    ],
    tip: '出題失敗不會扣除當日次數；學生作答完全不需要登入 Google 帳號。',
    color: 'bg-sky',
  },
  {
    emoji: '📋',
    shortTitle: '檢視題目',
    title: '核對「答案依據」，放心派給學生練習',
    summary: '每題同時附上只給老師看的「答案依據」與給學生看的「閱讀引導」。',
    highlights: [
      '展開題目卡可一眼對照四層次徽章、綠底正解與原文依據（只有老師看得到）',
      '「閱讀引導」絕不直接洩漏答案，而是提示學生回到第幾段找關鍵線索',
      '支援老師點「▶ 開始線上測驗」先用學生視角實際試寫一遍',
    ],
    tip: 'AI 出題難免偶有疏漏，派題前花 30 秒掃過每題的「答案依據」最安心！',
    color: 'bg-lemon',
  },
  {
    emoji: '💾',
    shortTitle: '匯出與派測',
    title: '全螢幕投影教室 QR，或匯出 PaGamO／LoiLoNote',
    summary: '一鍵把題組帶進課堂！不管是線上即時測驗還是各平台題庫都能直接接軌。',
    highlights: [
      '按「分享線上測驗」取得 QR Code，支援「🖥️ 全螢幕投影」讓全班三秒掃碼',
      '學生作答頁支援電腦左右雙欄閱讀、自動段落編號、字體放大與鍵盤快速作答',
      '一鍵匯出教師講義 PDF、LoiLoNote、PaGamO（一般題／題組）、Wayground、Kahoot、Wordwall',
    ],
    tip: '臨時測驗連結 60 分鐘後自動失效；全班交卷成績會在「老師專用儀表板」保留 7 天。',
    color: 'bg-rose',
  },
];

interface HelpDialogProps {
  /** 自訂觸發按鈕；不傳則用預設 lemon「📖 使用說明」 */
  trigger?: React.ReactNode;
  /** 點擊「啟動互動聚光燈導覽」時觸發 */
  onStartTour?: () => void;
  /** 點擊「填入範例短文試玩」時觸發 */
  onTrySample?: () => void;
}

/**
 * localStorage key — 維持 v1，不重複打擾已看過的老老師，但新老師與手動點擊都能享用新版互動教學
 */
const STORAGE_KEY = 'pirls_quickstart_seen_v1';
const AUTO_OPEN_DELAY_MS = 700;

export function HelpDialog({ trigger, onStartTour, onTrySample }: HelpDialogProps) {
  const [open, setOpen] = React.useState(false);
  const [activeStep, setActiveStep] = React.useState(0);
  const { toast } = useToast();

  // 首次訪問自動彈出 — 之後關掉就再也不會自動彈，但仍可從 TopNav 按鈕手動打開
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const seen = window.localStorage.getItem(STORAGE_KEY);
      if (!seen) {
        timer = setTimeout(() => {
          if (!document.querySelector('[role="dialog"][data-state="open"]')) setOpen(true);
        }, AUTO_OPEN_DELAY_MS);
      }
    } catch {
      // localStorage 不可用時略過
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, []);

  const markSeen = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {
      // ignore
    }
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setActiveStep(0);
    } else {
      markSeen();
    }
  };

  const handleLaunchTour = () => {
    markSeen();
    setOpen(false);
    // 等 Dialog 退場動畫結束後再啟動聚光燈，畫面更流暢
    setTimeout(() => {
      onStartTour?.();
    }, 180);
  };

  const handleQuickSample = () => {
    markSeen();
    setOpen(false);
    setTimeout(() => {
      onTrySample?.();
    }, 150);
  };

  const current = STEPS[activeStep];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <PillBtn color="bg-lemon" sm aria-label="開啟使用說明">
            <BookOpen className="h-4 w-4" />
            <span className="font-extrabold">使用說明</span>
          </PillBtn>
        )}
      </DialogTrigger>
      <DialogContent
        className={cn(
          'max-w-[960px] w-[calc(100vw-1.5rem)] max-h-[90vh] overflow-y-auto',
          'border-neo shadow-neo-xl rounded-[28px] bg-card text-ink p-5 sm:p-7 lg:p-8'
        )}
      >
        {/* 頂部標題＋一鍵聚光燈導覽 CTA */}
        <DialogHeader className="space-y-2.5 text-left">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div className="inline-flex w-fit items-center gap-2 bg-lemon border-neo rounded-full px-3.5 py-1 text-xs sm:text-sm font-extrabold shadow-neo-sm">
              <Sparkles className="h-3.5 w-3.5" />
              新手快速上手指南 · 5 步驟搞定
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onStartTour && (
                <button
                  type="button"
                  onClick={handleLaunchTour}
                  className="inline-flex items-center gap-1.5 rounded-full border-neo bg-coral hover:bg-coral text-white px-4 py-1.5 text-sm font-extrabold shadow-neo-sm neo-press hover:-translate-y-0.5 transition-all whitespace-nowrap shrink-0"
                >
                  <Compass className="h-4 w-4 shrink-0" />
                  啟動互動聚光燈導覽
                </button>
              )}
              {onTrySample && (
                <button
                  type="button"
                  onClick={handleQuickSample}
                  className="inline-flex items-center gap-1.5 rounded-full border-neo bg-sage/75 hover:bg-sage text-ink px-4 py-1.5 text-sm font-extrabold shadow-neo-sm neo-press hover:-translate-y-0.5 transition-all whitespace-nowrap shrink-0"
                >
                  <FileText className="h-4 w-4 shrink-0" />
                  先用範例短文試玩
                </button>
              )}
            </div>
          </div>
          <DialogTitle className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink leading-tight">
            一分鐘把任何文章變成 PIRLS 閱讀理解題組
          </DialogTitle>
          <DialogDescription className="text-sm sm:text-base text-ink-soft leading-relaxed">
            點選左方任一步驟查看重點，或直接按「啟動互動聚光燈導覽」，讓我帶你在畫面上實際走一遍！
          </DialogDescription>
        </DialogHeader>

        {/* 主體：桌機左步驟導覽＋右詳細教學卡；手機上方步驟膠囊＋下方詳細卡片 */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)] gap-4 lg:gap-6 items-stretch">
          {/* 左側步驟選單（手機為水平可點五顆步驟膠囊） */}
          <div
            className="flex md:flex-col gap-2 overflow-x-auto md:overflow-visible pb-1 md:pb-0"
            role="tablist"
            aria-label="使用教學步驟"
          >
            {STEPS.map((s, idx) => {
              const isSelected = idx === activeStep;
              return (
                <button
                  key={s.shortTitle}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveStep(idx)}
                  className={cn(
                    'shrink-0 md:shrink flex items-center gap-3 rounded-[16px] border-neo px-3.5 py-2.5 md:p-3.5 text-left transition-all',
                    isSelected
                      ? 'bg-ink text-cream shadow-neo-sm -translate-y-0.5 md:translate-y-0 md:translate-x-1'
                      : 'bg-cream hover:bg-cream-deep text-ink'
                  )}
                >
                  <span
                    className={cn(
                      'shrink-0 w-9 h-9 rounded-xl border-neo flex items-center justify-center text-base font-extrabold',
                      s.color,
                      'text-ink'
                    )}
                  >
                    {s.emoji}
                  </span>
                  <div className="min-w-0">
                    <div
                      className={cn(
                        'text-xs font-mono font-extrabold leading-none',
                        isSelected ? 'text-lemon' : 'text-muted-foreground'
                      )}
                    >
                      STEP 0{idx + 1}
                    </div>
                    <div className="text-sm sm:text-base font-extrabold leading-snug mt-0.5 whitespace-nowrap md:whitespace-normal">
                      {s.shortTitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 右側聚焦教學卡片 */}
          <div
            key={activeStep}
            role="tabpanel"
            className="rounded-[22px] border-neo bg-cream p-5 sm:p-6 lg:p-7 shadow-neo-sm flex flex-col justify-between gap-5 animate-in fade-in-25 duration-200 min-w-0"
          >
            <div className="space-y-4">
              {/* 步驟標頭 */}
              <div className="flex items-start gap-3.5">
                <div
                  className={cn(
                    'shrink-0 w-14 h-14 rounded-2xl border-neo shadow-neo-sm flex items-center justify-center text-3xl',
                    current.color
                  )}
                  aria-hidden="true"
                >
                  {current.emoji}
                </div>
                <div className="min-w-0">
                  <span className="inline-flex items-center rounded-full bg-card border-neo px-2.5 py-0.5 text-xs font-extrabold text-ink">
                    步驟 {activeStep + 1} / {STEPS.length} · {current.shortTitle}
                  </span>
                  <h3 className="mt-1.5 text-xl sm:text-2xl font-extrabold text-ink leading-snug">
                    {current.title}
                  </h3>
                </div>
              </div>

              <p className="text-base text-ink-soft leading-relaxed">{current.summary}</p>

              {/* 三條清晰操作重點 */}
              <ul className="space-y-2.5 bg-card rounded-[18px] border-neo p-4 shadow-neo-sm">
                {current.highlights.map((item, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm sm:text-base leading-relaxed text-ink">
                    <CheckCircle2 className="h-5 w-5 text-sage-deep shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              {/* 該步驟專屬小撇步 */}
              <div className="rounded-[16px] border border-dashed border-ink/50 bg-lemon/45 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-start gap-2.5 flex-1 min-w-[14rem]">
                  <Lightbulb className="h-5 w-5 text-ink shrink-0 mt-0.5" />
                  <p className="text-sm sm:text-base text-ink leading-relaxed m-0">
                    <b>老師小撇步：</b>
                    {current.tip}
                  </p>
                </div>
                {activeStep === 2 && (
                  <a
                    href={GEMINI_SKILL_SHARE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      trackGuideClick('hero', 'skill');
                      toast({ ...GEMINI_SKILL_TOAST });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border-neo bg-sage hover:bg-sage/90 px-3.5 py-1.5 text-sm font-extrabold text-ink no-underline shadow-neo-sm neo-press whitespace-nowrap shrink-0"
                  >
                    ✨ 一鍵加入 Gemini 技能 →
                  </a>
                )}
              </div>
            </div>

            {/* 步驟切換按鈕列 */}
            <div className="pt-3 border-t border-line flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => setActiveStep((s) => Math.max(0, s - 1))}
                disabled={activeStep === 0}
                className="h-11 px-4 rounded-full border-neo bg-card hover:bg-cream-deep text-sm sm:text-base font-extrabold text-ink shadow-neo-sm neo-press disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                上一步
              </button>

              {activeStep < STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setActiveStep((s) => Math.min(STEPS.length - 1, s + 1))}
                  className="h-11 px-4 sm:px-5 rounded-full border-neo bg-coral hover:bg-coral text-white text-sm sm:text-base font-extrabold shadow-neo-sm neo-press inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span>
                    下一步
                    <span className="hidden sm:inline">：{STEPS[activeStep + 1].shortTitle}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleOpenChange(false)}
                  className="h-11 px-5 sm:px-6 rounded-full border-neo bg-sage-deep hover:bg-sage-deep/90 text-white text-sm sm:text-base font-extrabold shadow-neo-sm neo-press inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    開始出題！
                    <span className="hidden sm:inline">（關閉指南）</span>
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 底部說明提示列 */}
        <div className="mt-4 pt-3 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-muted-foreground">
          <span>💡 之後隨時點右上角「📖 使用說明」就能重新打開這份指南或啟動互動導覽</span>
          <span>有建議歡迎點「💬 使用回饋」告訴阿凱老師</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
