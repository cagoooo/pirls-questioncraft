// src/app/quiz/page.tsx
// 路線 B：原本動態路由 /quiz/[quizId] 改成 /quiz?id=xxx 的 query string 版本，
// 因為 GitHub Pages 純靜態主機不支援動態路由 deep link。
"use client";

import React, { useEffect, useState, FormEvent, Suspense, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { QuizView } from '@/components/QuizView';
import type { GeneratePirlsQuestionsOutput } from '@/lib/api';
import {
  Loader2,
  AlertCircle,
  BookOpen,
  Users,
  Hash,
  User,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  ShieldCheck,
  FileText,
  Image as ImageIcon,
  RotateCcw,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { PirlsLogo } from '@/components/PirlsLogo';
import { NeoCard, Star, Spark, Squiggle, PIRLS_LEVEL_META, type PirlsLevel } from '@/components/Neo';
import { useToast } from '@/hooks/use-toast';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getSharedQuiz } from '@/lib/api';
import { loadQuizProgress, clearQuizProgress, type SavedQuizProgress } from '@/lib/quizSession';
import { cn } from '@/lib/utils';

interface QuizData {
  questionsOutput: GeneratePirlsQuestionsOutput;
  imageFilesDataURIs: string[];
  inputText?: string;
}

export interface StudentInfo {
  class: string;
  seatNumber: string;
  name: string;
}

type ProgressCallback = (progress: number, message: string) => void;

const PIRLS_LEVEL_ORDER: PirlsLevel[] = [
  'locate & retrieve',
  'make straightforward inferences',
  'interpret & integrate',
  'evaluate & critique',
];

function QuizTopBrandBar({
  rightSlot,
  wide = false,
}: {
  rightSlot?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <header className={cn('w-full mx-auto', wide ? 'max-w-[min(1680px,96vw)]' : 'max-w-[min(1640px,95vw)]')}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-card border-neo rounded-[22px] md:rounded-full shadow-neo">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-cream border-neo flex items-center justify-center p-1 shadow-neo-sm shrink-0">
            <PirlsLogo className="w-full h-full" />
          </div>
          <div className="min-w-0">
            <div className="text-base sm:text-lg font-extrabold leading-tight text-ink flex items-center gap-2 flex-wrap">
              <span>PIRLS 閱讀理解線上測驗</span>
              <span className="hidden sm:inline-flex items-center bg-lemon border-neo rounded-full px-3 py-0.5 text-sm font-extrabold leading-tight">
                學生作答專區
              </span>
            </div>
            <p className="text-sm text-muted-foreground mt-0.5 truncate">
              桃園市石門國小 · QuestionCraft PRO
            </p>
          </div>
        </div>
        {rightSlot && <div className="flex items-center gap-2 flex-wrap max-w-full">{rightSlot}</div>}
      </div>
    </header>
  );
}

function QuizEntryFooter() {
  return (
    <footer className="w-full max-w-[min(1640px,95vw)] mx-auto mt-5 lg:mt-6">
      <div className="bg-ink text-cream rounded-[22px] px-5 sm:px-7 py-4 flex flex-col sm:flex-row justify-between items-center gap-3 text-center sm:text-left">
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex w-9 h-9 rounded-xl bg-cream border border-cream/30 items-center justify-center p-1 shrink-0">
            <PirlsLogo className="w-full h-full" />
          </div>
          <div className="text-sm sm:text-base">
            <span className="font-extrabold">PIRLS QuestionCraft PRO</span>
            <span className="hidden xl:inline opacity-75"> · 閱讀理解四層次線上測驗系統</span>
          </div>
        </div>
        <div className="text-sm opacity-90 flex flex-wrap items-center justify-center gap-x-1.5">
          <span>
            Made with <span aria-label="愛心" className="inline-block mx-0.5">❤️</span> by{' '}
            <a
              href="https://cagoooo.github.io/Akai/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold underline decoration-dotted underline-offset-4 hover:text-lemon transition-colors"
            >
              阿凱老師
            </a>
          </span>
          <span className="hidden sm:inline opacity-65 whitespace-nowrap">· 桃園市龍潭區石門國民小學</span>
        </div>
      </div>
    </footer>
  );
}

function SharedQuizPageInner() {
  const searchParams = useSearchParams();
  const quizId = searchParams?.get('id') ?? undefined;

  const [quizData, setQuizData] = useState<QuizData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [studentClass, setStudentClass] = useState('');
  const [studentSeatNumber, setStudentSeatNumber] = useState('');
  const [studentName, setStudentName] = useState('');
  const [isStudentInfoSubmitted, setIsStudentInfoSubmitted] = useState(false);

  // 從 localStorage 還原上次的班級（座號/姓名不記，同 iPad 給不同學生用避免誤帶）
  useEffect(() => {
    try {
      const lastClass = localStorage.getItem('pirls_last_class');
      if (lastClass) setStudentClass(lastClass);
    } catch { /* localStorage 不可用就略過 */ }
  }, []);
  const [formError, setFormError] = useState<string | null>(null);

  // 上次在這台裝置沒寫完的進度（頁面被關掉／重新整理）
  const [savedProgress, setSavedProgress] = useState<SavedQuizProgress | null>(null);
  const [resumeProgress, setResumeProgress] = useState<SavedQuizProgress | null>(null);

  const handleResume = () => {
    if (!savedProgress) return;
    setStudentClass(savedProgress.studentInfo.class);
    setStudentSeatNumber(savedProgress.studentInfo.seatNumber);
    setStudentName(savedProgress.studentInfo.name);
    setResumeProgress(savedProgress);
    setSavedProgress(null);
    setIsStudentInfoSubmitted(true);
  };

  const handleDiscardSaved = () => {
    if (quizId) clearQuizProgress(quizId);
    setSavedProgress(null);
  };

  const [isGeneratingQuizResultsPdf, setIsGeneratingQuizResultsPdf] = useState(false);
  const [fileGenerationProgress, setFileGenerationProgress] = useState(0);
  const [fileGenerationMessage, setFileGenerationMessage] = useState('');

  const { toast } = useToast();

  useEffect(() => {
    if (!quizId) {
      setError('無效的測驗連結（缺少 id 參數）。');
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setIsLoading(true);
      setError(null);
      setQuizData(null);
      try {
        const data = await getSharedQuiz(quizId);
        if (cancelled) return;
        const count = data?.questionsOutput?.questions?.length ?? 0;
        setSavedProgress(count > 0 ? loadQuizProgress(quizId, count) : null);
        setQuizData(data);
      } catch (err: any) {
        if (cancelled) return;
        setError(err?.message ?? '無法載入測驗，連結可能已失效或不存在。');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [quizId]);

  const pirlsDistribution = useMemo(() => {
    const counts: Partial<Record<PirlsLevel, number>> = {};
    for (const q of quizData?.questionsOutput?.questions ?? []) {
      const lvl = q.pirlsLevel as PirlsLevel;
      counts[lvl] = (counts[lvl] ?? 0) + 1;
    }
    return PIRLS_LEVEL_ORDER.filter((lvl) => (counts[lvl] ?? 0) > 0).map((lvl) => ({
      level: lvl,
      count: counts[lvl] ?? 0,
      meta: PIRLS_LEVEL_META[lvl],
    }));
  }, [quizData]);

  const handleStudentInfoSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (!studentClass.trim() || !studentSeatNumber.trim() || !studentName.trim()) {
      setFormError('請填寫所有欄位：班級、座號、姓名。');
      toast({
        title: '資訊未完整',
        description: '請填寫所有欄位：班級、座號、姓名。',
        variant: 'destructive',
      });
      return;
    }
    // 把班級存起來，下次同班同學進來自動帶（座號/姓名不存）
    try { localStorage.setItem('pirls_last_class', studentClass.trim()); } catch { /* ignore */ }
    setIsStudentInfoSubmitted(true);
  };

  const handleShowQuizResultsPdfProgress = (show: boolean) => {
    setIsGeneratingQuizResultsPdf(show);
  };

  const handleUpdateQuizResultsPdfProgress: ProgressCallback = (progress, message) => {
    setFileGenerationProgress(progress);
    setFileGenerationMessage(message);
  };

  // ===== 載入中 =====
  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col justify-between px-3 sm:px-6 lg:px-10 py-4 sm:py-6">
        <QuizTopBrandBar />
        <main className="flex-1 flex items-center justify-center py-8">
          <NeoCard className="w-full max-w-2xl p-8 sm:p-12 text-center relative overflow-hidden">
            <div aria-hidden className="hidden sm:block absolute -top-10 -right-10 w-36 h-36 rounded-full bg-lemon/50 pointer-events-none" />
            <div aria-hidden className="hidden sm:block absolute -bottom-12 -left-10 w-36 h-36 rounded-full bg-sky/40 pointer-events-none" />
            <div className="relative z-10 flex flex-col items-center space-y-5">
              <div className="w-20 h-20 rounded-3xl bg-lemon border-neo flex items-center justify-center text-4xl shadow-neo animate-pirls-spin">
                🧠
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-ink">正在準備你的測驗…</h1>
              <p className="text-base sm:text-lg text-ink-soft max-w-md">
                請稍等一下下，馬上就會載入文章和題目囉！
              </p>
            </div>
          </NeoCard>
        </main>
        <QuizEntryFooter />
      </div>
    );
  }

  // ===== 載入失敗 =====
  if (error) {
    return (
      <div className="min-h-screen flex flex-col justify-between px-3 sm:px-6 lg:px-10 py-4 sm:py-6">
        <QuizTopBrandBar />
        <main className="flex-1 flex items-center justify-center py-8">
          <NeoCard className="w-full max-w-2xl p-6 sm:p-10 space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-rose/50 border-neo flex items-center justify-center shrink-0 shadow-neo-sm">
                <AlertCircle className="h-7 w-7 text-destructive" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-destructive">無法載入這份測驗</h1>
                <p className="text-sm sm:text-base text-muted-foreground mt-1">請確認老師給的網址是否完整，或請老師重新分享連結</p>
              </div>
            </div>
            <Alert variant="destructive" className="border-neo rounded-[16px] bg-rose/15">
              <AlertCircle className="h-5 w-5" />
              <AlertTitle className="text-base font-extrabold">錯誤訊息</AlertTitle>
              <AlertDescription className="text-base mt-1">{error}</AlertDescription>
            </Alert>
            <Button
              asChild
              className="w-full h-14 text-lg font-extrabold border-neo rounded-full bg-coral hover:bg-coral text-white shadow-neo neo-press"
            >
              <Link href="/">返回首頁</Link>
            </Button>
          </NeoCard>
        </main>
        <QuizEntryFooter />
      </div>
    );
  }

  // ===== 上次沒寫完，詢問接著作答 =====
  if (quizData && !isStudentInfoSubmitted && savedProgress) {
    const total = savedProgress.answers.length;
    const answered = savedProgress.answers.filter((a) => a !== null).length;
    const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
    const s = savedProgress.studentInfo;
    const quizTitle = quizData.questionsOutput?.title || 'PIRLS 閱讀理解測驗';

    return (
      <div className="min-h-screen flex flex-col justify-between px-3 sm:px-6 lg:px-10 py-4 sm:py-6">
        <QuizTopBrandBar
          rightSlot={
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lemon border-neo px-3.5 py-1.5 text-sm font-extrabold shadow-neo-sm">
              📌 偵測到未完成的作答紀錄
            </span>
          }
        />
        <main className="flex-1 flex items-center py-5 sm:py-8">
          <div className="w-full max-w-[min(1640px,95vw)] mx-auto grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] gap-6 xl:gap-10 items-stretch">
            {/* 左欄：上次進度摘要卡 */}
            <NeoCard className="p-6 sm:p-8 lg:p-10 xl:p-12 relative overflow-hidden flex flex-col justify-between bg-card">
              <div aria-hidden className="hidden md:block absolute -top-12 -right-12 w-48 h-48 rounded-full bg-lemon/50 pointer-events-none" />
              <div aria-hidden className="hidden md:block absolute -bottom-16 left-10 w-40 h-40 rounded-full bg-sage/35 pointer-events-none" />
              <Star size={24} color="#F2DC83" className="hidden md:block absolute top-8 right-12 animate-pirls-bob" />

              <div className="relative z-10 space-y-5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-lemon border-neo px-4 py-1.5 text-sm sm:text-base font-extrabold shadow-neo-sm">
                  📌 上次還沒寫完
                </span>
                <div>
                  <p className="text-sm sm:text-base font-bold text-muted-foreground mb-1">測驗名稱</p>
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold leading-snug text-ink">
                    {quizTitle}
                  </h1>
                </div>

                {/* 學生身分與進度 */}
                <div className="rounded-[20px] bg-cream border-neo p-5 sm:p-6 shadow-neo-sm space-y-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-sky border-neo px-3.5 py-1 text-sm sm:text-base font-extrabold">
                      班級：{s.class}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-sage border-neo px-3.5 py-1 text-sm sm:text-base font-extrabold tabular-nums">
                      座號：{s.seatNumber} 號
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-peach border-neo px-3.5 py-1 text-sm sm:text-base font-extrabold">
                      姓名：{s.name}
                    </span>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between items-baseline">
                      <span className="text-base sm:text-lg font-bold text-ink">目前作答進度</span>
                      <span className="text-xl sm:text-2xl font-extrabold text-sage-deep tabular-nums">
                        {answered} / {total} 題（{pct}%）
                      </span>
                    </div>
                    <div className="h-4 rounded-full border-neo bg-card overflow-hidden">
                      <div
                        className="h-full bg-sage-deep transition-[width] duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <p className="relative z-10 mt-6 text-sm sm:text-base text-ink-soft">
                💡 剛剛不小心關掉網頁或重新整理也沒關係，你寫過的答案都幫你留著！
              </p>
            </NeoCard>

            {/* 右欄：選擇操作卡 */}
            <NeoCard className="p-6 sm:p-8 lg:p-10 xl:p-12 flex flex-col justify-center space-y-6 bg-card">
              <div className="space-y-2">
                <h2 className="text-2xl sm:text-3xl lg:text-[2rem] font-extrabold text-ink">
                  請問這是你本人嗎？
                </h2>
                <p className="text-base sm:text-lg text-ink-soft leading-relaxed">
                  如果是 <b>{s.name}</b> 同學，直接點橘色按鈕就能從上次停下的題目繼續作答！
                </p>
              </div>

              <div className="flex flex-col gap-4">
                <Button
                  type="button"
                  onClick={handleResume}
                  className="w-full h-14 sm:h-16 lg:h-[4.25rem] text-lg sm:text-xl lg:text-2xl border-neo rounded-full bg-coral hover:bg-coral text-white font-extrabold shadow-neo neo-press hover:-translate-y-0.5 hover:shadow-neo-lg transition-all"
                >
                  🚀 是我，接著作答
                  <ArrowRight className="ml-2 h-6 w-6" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleDiscardSaved}
                  className="w-full h-12 sm:h-14 text-base sm:text-lg border-neo rounded-full font-extrabold bg-cream hover:bg-cream-deep shadow-neo-sm neo-press"
                >
                  <RotateCcw className="mr-2 h-5 w-5" />
                  不是我，換我重新填資料
                </Button>
              </div>

              <div className="rounded-2xl bg-cream border border-line px-4 py-3.5 text-sm sm:text-base text-ink-soft">
                ⚠️ 如果這台電腦或平板是上一位同學剛用完，請選「不是我」，系統會清掉上一位同學未寫完的作答，讓你重新開始。
              </div>
            </NeoCard>
          </div>
        </main>
        <QuizEntryFooter />
      </div>
    );
  }

  // ===== 學生報到頁（填寫班級、座號、姓名）=====
  if (quizData && !isStudentInfoSubmitted) {
    const quizTitle = quizData.questionsOutput?.title || 'PIRLS 閱讀理解線上測驗';
    const questionCount = quizData.questionsOutput?.questions?.length ?? 0;
    const imageCount = quizData.imageFilesDataURIs?.length ?? 0;
    const hasText = Boolean(quizData.inputText && quizData.inputText.trim().length > 0);
    const hadRememberedClass = !!studentClass;

    const materialLabel =
      imageCount > 0 ? `圖片 ${imageCount} 張` : hasText ? '文章閱讀' : '題目作答';

    return (
      <div className="min-h-screen flex flex-col justify-between px-3 sm:px-6 lg:px-10 py-4 sm:py-6">
        <QuizTopBrandBar
          rightSlot={
            <>
              {questionCount > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky/60 border-neo px-3.5 py-1.5 text-sm font-extrabold shadow-neo-sm tabular-nums">
                  <BookOpen className="h-4 w-4 shrink-0" />
                  共 {questionCount} 題
                </span>
              )}
              <span className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-sage/55 border-neo px-3.5 py-1.5 text-sm font-extrabold shadow-neo-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                進度自動保存
              </span>
            </>
          }
        />

        <main className="flex-1 flex items-center py-4 sm:py-6 lg:py-7">
          <div className="w-full max-w-[min(1640px,95vw)] mx-auto grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-5 sm:gap-6 xl:gap-10 items-stretch">
            {/* 左欄：測驗導覽與任務簡報卡 */}
            <NeoCard className="p-5 sm:p-8 lg:p-9 xl:p-11 relative overflow-hidden flex flex-col justify-between bg-card min-w-0">
              {/* 柔和裝飾色塊（桌機顯示，不搶文字可讀性） */}
              <div aria-hidden className="hidden md:block absolute -top-14 -right-14 w-56 h-56 rounded-full bg-peach/45 pointer-events-none" />
              <div aria-hidden className="hidden md:block absolute -bottom-16 right-16 w-40 h-40 rounded-full bg-sky/40 pointer-events-none" />
              <div aria-hidden className="hidden md:block absolute top-16 right-44 w-16 h-16 rounded-full bg-sage/45 pointer-events-none" />
              <Star size={26} color="#F2DC83" className="hidden md:block absolute top-8 right-10 animate-pirls-bob pointer-events-none" />
              <Spark size={20} color="#3D2E1E" className="hidden lg:block absolute top-28 right-8 animate-pirls-bob [animation-delay:0.6s] pointer-events-none" />

              <div className="relative z-10 space-y-5 lg:space-y-6">
                {/* 標題區塊 */}
                <div className="space-y-3">
                  <span className="inline-flex items-center gap-2 rounded-full bg-lemon border-neo px-4 py-1.5 text-sm sm:text-base font-extrabold shadow-neo-sm">
                    <Sparkles className="h-4 w-4" />
                    即將進行閱讀挑戰
                  </span>
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl xl:text-[2.75rem] font-extrabold leading-[1.2] tracking-tight text-ink break-words">
                    <span className="relative inline">
                      {quizTitle}
                    </span>
                  </h1>
                  <Squiggle color="#E89B7B" className="opacity-90" />
                </div>

                {/* 三格重點資訊卡 */}
                <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5 xl:gap-4">
                  <div className="rounded-[18px] border-neo bg-sky/45 px-3 py-3 sm:p-4 xl:p-5 shadow-neo-sm min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-ink-soft flex items-center gap-1 whitespace-nowrap">
                      <span>📝</span> 測驗題數
                    </div>
                    <div className="mt-1.5 text-lg sm:text-2xl xl:text-3xl font-extrabold text-ink tabular-nums whitespace-nowrap">
                      {questionCount} <span className="text-sm sm:text-base font-bold">題</span>
                    </div>
                  </div>
                  <div className="rounded-[18px] border-neo bg-sage/45 px-3 py-3 sm:p-4 xl:p-5 shadow-neo-sm min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-ink-soft flex items-center gap-1 whitespace-nowrap">
                      {imageCount > 0 ? <ImageIcon className="h-3.5 w-3.5 shrink-0" /> : <FileText className="h-3.5 w-3.5 shrink-0" />}
                      閱讀素材
                    </div>
                    <div className="mt-1.5 text-base sm:text-xl xl:text-2xl font-extrabold text-ink leading-tight whitespace-nowrap">
                      {materialLabel}
                    </div>
                  </div>
                  <div className="rounded-[18px] border-neo bg-peach/55 px-3 py-3 sm:p-4 xl:p-5 shadow-neo-sm min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-ink-soft flex items-center gap-1 whitespace-nowrap">
                      <span>💡</span> 答題回饋
                    </div>
                    <div className="mt-1.5 text-base sm:text-xl xl:text-2xl font-extrabold text-ink leading-tight whitespace-nowrap">
                      即時引導
                    </div>
                  </div>
                </div>

                {/* PIRLS 四層次題型分布 */}
                {pirlsDistribution.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-sm sm:text-base font-extrabold text-ink-soft">
                      🎯 本次涵蓋的 PIRLS 閱讀理解層次
                    </p>
                    <div className="flex flex-wrap gap-2 sm:gap-2.5">
                      {pirlsDistribution.map(({ level, count, meta }) => (
                        <span
                          key={level}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border-neo px-3.5 py-1.5 text-sm sm:text-base font-extrabold text-ink shadow-neo-sm',
                            meta.bg
                          )}
                        >
                          <span aria-hidden>{meta.emoji}</span>
                          <span>{meta.label}</span>
                          <span className="rounded-full bg-card/85 px-2.5 py-0.5 text-xs sm:text-sm font-extrabold tabular-nums">
                            {count} 題
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 底部作答小提醒（手機收斂隱藏以讓報到表單一屏可見，平板與桌機完整顯示） */}
              <div className="hidden md:block relative z-10 mt-6 lg:mt-8 rounded-[20px] bg-cream border-neo p-4 sm:p-5 shadow-neo-sm">
                <p className="text-base font-extrabold text-ink mb-2.5 flex items-center gap-1.5">
                  <span>🎒</span> 作答前小提醒
                </p>
                <ul className="space-y-2 text-sm sm:text-base text-ink-soft leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="shrink-0 w-7 h-7 rounded-full bg-peach border-neo text-sm font-extrabold text-ink flex items-center justify-center">1</span>
                    <span>作答時可以隨時對照閱讀文本找線索，電腦版會左右並排顯示更好讀！</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="shrink-0 w-7 h-7 rounded-full bg-sage border-neo text-sm font-extrabold text-ink flex items-center justify-center">2</span>
                    <span>每一題選好答案後，都會立刻出現「閱讀引導」幫助你理解文章</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="shrink-0 w-7 h-7 rounded-full bg-sky border-neo text-sm font-extrabold text-ink flex items-center justify-center">3</span>
                    <span>寫到一半不小心關掉網頁也不怕，系統會自動幫你把進度存起來</span>
                  </li>
                </ul>
              </div>
            </NeoCard>

            {/* 右欄：學生身分填寫表單卡 */}
            <NeoCard className="p-6 sm:p-8 lg:p-10 xl:p-12 flex flex-col justify-center bg-card min-w-0">
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-peach/65 border-neo px-3.5 py-1 text-sm font-extrabold shadow-neo-sm">
                  ✏️ STEP 1 · 報到入場
                </span>
                <h2 className="text-2xl sm:text-3xl lg:text-[2.1rem] font-extrabold text-ink leading-tight pt-1">
                  請填寫你的身分資訊
                </h2>
                <p className="text-sm sm:text-base lg:text-lg text-ink-soft leading-relaxed">
                  填好班級、座號和姓名，按下開始就能馬上作答囉！
                </p>
              </div>

              <form onSubmit={handleStudentInfoSubmit} className="mt-6 lg:mt-8 space-y-5 lg:space-y-6">
                {/* 班級 */}
                <div className="space-y-2">
                  <Label htmlFor="studentClass" className="text-base sm:text-lg font-extrabold text-ink flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-sky/70 border-neo">
                      <Users className="h-4 w-4 text-ink" />
                    </span>
                    <span>班級</span>
                    {hadRememberedClass && (
                      <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-sage/35 border border-sage-deep/50 px-3 py-0.5 text-xs sm:text-sm font-bold text-sage-deep">
                        ✓ 已記住上次的班級
                      </span>
                    )}
                  </Label>
                  <Input
                    id="studentClass"
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value)}
                    placeholder="例如：三年一班"
                    className="h-14 lg:h-16 rounded-2xl border-[2px] border-ink bg-cream/75 focus-visible:bg-white px-5 text-lg md:text-lg lg:text-xl font-bold text-ink placeholder:text-muted-foreground/70 shadow-neo-sm focus-visible:shadow-neo focus-visible:ring-0 focus-visible:ring-offset-0 transition-all"
                    autoFocus={!hadRememberedClass}
                    required
                  />
                </div>

                {/* 座號 + 姓名 同列 */}
                <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)] gap-4 lg:gap-5">
                  <div className="space-y-2 min-w-0">
                    <Label htmlFor="studentSeatNumber" className="text-base sm:text-lg font-extrabold text-ink flex items-center gap-2">
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-sage/70 border-neo">
                        <Hash className="h-4 w-4 text-ink" />
                      </span>
                      <span>座號</span>
                    </Label>
                    <Input
                      id="studentSeatNumber"
                      value={studentSeatNumber}
                      onChange={(e) => setStudentSeatNumber(e.target.value)}
                      placeholder="01"
                      className="h-14 lg:h-16 rounded-2xl border-[2px] border-ink bg-cream/75 focus-visible:bg-white px-4 text-xl md:text-xl lg:text-2xl font-extrabold text-center tabular-nums text-ink placeholder:text-muted-foreground/70 shadow-neo-sm focus-visible:shadow-neo focus-visible:ring-0 focus-visible:ring-offset-0 transition-all"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={3}
                      autoFocus={hadRememberedClass}
                      required
                    />
                  </div>
                  <div className="space-y-2 min-w-0">
                    <Label htmlFor="studentName" className="text-base sm:text-lg font-extrabold text-ink flex items-center gap-2">
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-peach/80 border-neo">
                        <User className="h-4 w-4 text-ink" />
                      </span>
                      <span>姓名</span>
                    </Label>
                    <Input
                      id="studentName"
                      value={studentName}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="例如：王小明"
                      className="h-14 lg:h-16 rounded-2xl border-[2px] border-ink bg-cream/75 focus-visible:bg-white px-5 text-lg md:text-lg lg:text-xl font-bold text-ink placeholder:text-muted-foreground/70 shadow-neo-sm focus-visible:shadow-neo focus-visible:ring-0 focus-visible:ring-offset-0 transition-all"
                      required
                    />
                  </div>
                </div>

                {formError && (
                  <Alert variant="destructive" className="border-neo rounded-2xl bg-rose/20">
                    <AlertCircle className="h-5 w-5" />
                    <AlertTitle className="font-extrabold">請先確認資料</AlertTitle>
                    <AlertDescription className="text-base">{formError}</AlertDescription>
                  </Alert>
                )}

                <Button
                  type="submit"
                  className="w-full h-14 sm:h-16 lg:h-[4.25rem] text-xl lg:text-2xl group border-neo rounded-full bg-coral hover:bg-coral text-white font-extrabold shadow-neo neo-press hover:-translate-y-0.5 hover:shadow-neo-lg transition-all"
                >
                  <span className="text-2xl mr-1">🚀</span>
                  開始測驗
                  <ArrowRight className="ml-2 h-6 w-6 transition-transform group-hover:translate-x-1" />
                </Button>

                <div className="flex items-center justify-center gap-2 rounded-2xl bg-cream border border-line px-4 py-3 text-sm sm:text-base text-ink-soft text-center">
                  <ShieldCheck className="h-5 w-5 text-sage-deep shrink-0" />
                  <span>你的姓名與分數只會給老師看，不會對外公開</span>
                </div>
              </form>
            </NeoCard>
          </div>
        </main>

        <QuizEntryFooter />
      </div>
    );
  }

  // ===== 學生正式作答／結果／結束畫面 =====
  if (quizData && isStudentInfoSubmitted) {
    const studentInfo: StudentInfo = {
      class: studentClass,
      seatNumber: studentSeatNumber,
      name: studentName,
    };
    const quizTitle = quizData.questionsOutput?.title;

    return (
      <div className="min-h-screen px-3 sm:px-6 lg:px-8 py-3 sm:py-4 flex flex-col">
        {/* 精簡單列頂部列：學校標誌 + 測驗名稱 + 學生身分膠囊（手機兩行不截斷題名，桌機單列省空間） */}
        <header className="w-full max-w-[min(1680px,96vw)] mx-auto mb-3 sm:mb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 px-4 sm:px-6 py-2.5 bg-card border-neo rounded-[20px] md:rounded-full shadow-neo">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-cream border-neo flex items-center justify-center p-1 shadow-neo-sm shrink-0">
                <PirlsLogo className="w-full h-full" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl lg:text-2xl font-extrabold text-ink leading-tight truncate">
                  {quizTitle || 'PIRLS 線上測驗'}
                </h1>
                <p className="hidden sm:block text-sm text-muted-foreground leading-tight">
                  石門國小 · PIRLS 閱讀理解線上測驗
                </p>
              </div>
            </div>

            {/* 學生身分卡：班級 / 座號 / 姓名 三欄式分類 */}
            <div className="inline-flex flex-wrap sm:flex-nowrap items-stretch rounded-2xl sm:rounded-full border-neo bg-card overflow-hidden text-sm lg:text-base shadow-neo-sm self-start sm:self-auto max-w-full shrink-0">
              <div className="px-3 sm:px-4 py-1.5 flex items-center gap-1.5 border-r-[1.5px] border-ink bg-sky">
                <span className="text-ink/75 font-bold">班級</span>
                <span className="font-extrabold text-ink">{studentInfo.class}</span>
              </div>
              <div className="px-3 sm:px-4 py-1.5 flex items-center gap-1.5 border-r-[1.5px] border-ink bg-sage">
                <span className="text-ink/75 font-bold">座號</span>
                <span className="font-extrabold text-ink tabular-nums">{studentInfo.seatNumber}</span>
              </div>
              <div className="px-3 sm:px-4 py-1.5 flex items-center gap-1.5 bg-peach">
                <span className="text-ink/75 font-bold">姓名</span>
                <span className="font-extrabold text-ink">{studentInfo.name}</span>
              </div>
            </div>
          </div>
        </header>

        <main className="w-full max-w-[min(1680px,96vw)] mx-auto flex-1">
          {isGeneratingQuizResultsPdf && (
            <Card className="w-full border-neo shadow-neo rounded-[20px] mb-5">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center text-lg sm:text-xl font-extrabold">
                  <Loader2 className="mr-3 h-6 w-6 animate-spin" />
                  結果 PDF 處理中…
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-2">
                <div className="h-3.5 bg-cream border-neo rounded-full overflow-hidden">
                  <div className="h-full bg-coral transition-[width] duration-300" style={{ width: `${fileGenerationProgress}%` }} />
                </div>
                <p className="text-sm sm:text-base text-muted-foreground text-center">
                  {fileGenerationMessage} ({Math.round(fileGenerationProgress)}%)
                </p>
              </CardContent>
            </Card>
          )}
          <QuizView
            questionsOutput={quizData.questionsOutput}
            imageFiles={[]}
            imageFilesDataURIs={quizData.imageFilesDataURIs}
            inputText={quizData.inputText}
            studentInfo={studentInfo}
            quizId={quizId}
            onExitQuiz={() => { /* 結束畫面由 QuizView 自己顯示 */ }}
            endScreen
            initialProgress={resumeProgress ?? undefined}
            toast={toast}
            showFileGenerationProgress={handleShowQuizResultsPdfProgress}
            updateFileGenerationProgress={handleUpdateQuizResultsPdfProgress}
            isGeneratingQuizResultsPdf={isGeneratingQuizResultsPdf}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col justify-between px-3 sm:px-6 lg:px-10 py-4 sm:py-6">
      <QuizTopBrandBar />
      <main className="flex-1 flex items-center justify-center py-8">
        <NeoCard className="w-full max-w-xl p-8 text-center space-y-5">
          <p className="text-lg font-bold text-ink-soft">無法載入測驗內容，請確認連結是否正確或稍後再試。</p>
          <Button asChild className="h-12 px-8 text-base font-extrabold border-neo rounded-full bg-coral hover:bg-coral text-white shadow-neo-sm">
            <Link href="/">返回首頁</Link>
          </Button>
        </NeoCard>
      </main>
      <QuizEntryFooter />
    </div>
  );
}

export default function SharedQuizPage() {
  // useSearchParams 在 static export 必須包 Suspense
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-screen bg-background">
          <Loader2 className="h-12 w-12 text-primary animate-spin" />
        </div>
      }
    >
      <SharedQuizPageInner />
    </Suspense>
  );
}
