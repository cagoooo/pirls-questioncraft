"use client";

import Link from 'next/link';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Accordion } from '@/components/ui/accordion';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Textarea } from '@/components/ui/textarea';
import { PirlsLogo } from '@/components/PirlsLogo';
import { FileUpload } from '@/components/FileUpload';
import { QuestionCard } from '@/components/QuestionCard';
import { QuizView } from '@/components/QuizView';
import { TurnstileGate } from '@/components/TurnstileGate';
import { ShareDialog } from '@/components/ShareDialog';
import { HelpDialog } from '@/components/HelpDialog';
import { SpotlightTour, type TourStep } from '@/components/SpotlightTour';
import { BobaCupIcon, BobaFloatingButton, BobaSupportDialog, type BobaSource } from '@/components/BobaSupport';
import {
  ExtensionGuideCard,
  ExtensionBanner,
  LastOneHint,
  localGuideMessage,
  quotaGuideKind,
  GEMINI_SKILL_SHARE_URL,
  GEMINI_SKILL_TOAST,
  type QuotaGuide,
} from '@/components/ExtensionGuideCard';
import { NeoCard, PillBtn, Star, Squiggle, Spark, PIRLS_LEVEL_META, type PirlsLevel } from '@/components/Neo';
import {
  generatePirlsQuestions,
  generatePirlsQuestionsFromText,
  getMyQuota,
  trackGuideClick,
  type MyQuota,
  type DailyQuotaMeta,
  createSharedQuiz,
  rememberTeacherKey,
  buildDashboardUrl,
} from '@/lib/api';
import type { GeneratePirlsQuestionsOutput, GradeId, QuestionMode } from '@/lib/api';
import GRADE_LEVELS from '@/lib/gradeLevels.json';
import { exportPIRLStoPDF } from '@/lib/generatePdf';
import { PlatformExportDialog } from '@/components/PlatformExportDialog';
import type { ReadingSource } from '@/lib/generateReadingPdf';
import { exportPIRLStoExcel } from '@/lib/generateExcel';
import { exportPIRLStoPaGamO } from '@/lib/generatePaGamOExcel';
import { exportPIRLStoPaGamOQuizGroup, type PaGamOQuizGroupData } from '@/lib/generatePaGamOQuizGroupExcel';
import { useToast } from '@/hooks/use-toast';
import {
  isAuthConfigured,
  isGoogleUser,
  loginErrorMessage,
  onUserChange,
  signInWithGoogle,
  signOutGoogle,
  type User,
} from '@/lib/firebase-client';
import { AlertCircle, Loader2, MessageSquareHeart, FileText, Image as ImageIcon, Sparkles, Star as StarIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

type ProgressCallback = (progress: number, message: string) => void;
type InputMode = 'image' | 'text';

/** 模擬 AI 出題進度條 — 邏輯與原本相同 */
function simulateProgress(
  fromPercent: number,
  updateProgress: (progress: number, message: string) => void,
  isImageMode: boolean
): () => void {
  const stages = isImageMode
    ? [
        { until: 50, msg: '🔍 AI 正在辨識圖片中的文字...' },
        { until: 62, msg: '📝 AI 正在校正錯字、重組成完整文章...' },
        { until: 72, msg: '💭 AI 正在理解文章主旨與脈絡...' },
        { until: 82, msg: '🎯 AI 正在設計 PIRLS 四層次題目...' },
        { until: 90, msg: '✏️ AI 正在撰寫干擾選項與閱讀引導...' },
        { until: 95, msg: '⚖️ AI 正在校對題目層次平衡...' },
        { until: 96, msg: '✨ 即將完成，最後潤飾中...' },
      ]
    : [
        { until: 55, msg: '💭 AI 正在閱讀並理解文章...' },
        { until: 68, msg: '🧠 AI 正在分析 PIRLS 四層次架構...' },
        { until: 78, msg: '🎯 AI 正在設計選擇題與選項...' },
        { until: 86, msg: '✏️ AI 正在撰寫干擾選項與閱讀引導...' },
        { until: 92, msg: '⚖️ AI 正在校對題目層次平衡...' },
        { until: 95, msg: '✨ 即將完成，最後潤飾中...' },
        { until: 96, msg: '✨ 即將完成，最後潤飾中...' },
      ];

  const totalDurationMs = 22000;
  const start = Date.now();
  let lastShown = fromPercent;

  const id = setInterval(() => {
    const elapsed = Date.now() - start;
    const ratio = Math.min(elapsed / totalDurationMs, 1);
    const eased = 1 - Math.pow(1 - ratio, 2.2);
    const progress = Math.min(fromPercent + (96 - fromPercent) * eased, 96);
    if (progress > lastShown) {
      lastShown = progress;
      const stage = stages.find((s) => progress < s.until) ?? stages[stages.length - 1];
      updateProgress(progress, stage.msg);
    }
  }, 200);

  return () => clearInterval(id);
}

// 分享內容需低於後端 900 KiB 上限，預留題目 JSON 的空間
const SHARE_IMAGE_BUDGET_CHARS = 760 * 1024;
const SHARE_COMPRESS_STEPS: Array<[number, number]> = [
  [1600, 0.85], [1280, 0.8], [1024, 0.75], [860, 0.7], [720, 0.65], [600, 0.6],
];

/** 逐步降解析度直到所有圖片總量放得進分享上限；仍放不下回傳 null */
const compressImagesForShare = async (files: File[]): Promise<string[] | null> => {
  for (const [maxSize, quality] of SHARE_COMPRESS_STEPS) {
    const uris = await Promise.all(files.map((file) => resizeImage(file, maxSize, quality)));
    if (uris.reduce((sum, u) => sum + u.length, 0) <= SHARE_IMAGE_BUDGET_CHARS) return uris;
  }
  return null;
};

const resizeImage = (file: File, maxSize: number = 1600, quality: number = 0.85): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      if (!e.target?.result) {
        return reject(new Error("FileReader did not return a result."));
      }
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > height) {
          if (width > maxSize) { height *= maxSize / width; width = maxSize; }
        } else {
          if (height > maxSize) { width *= maxSize / height; height = maxSize; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Failed to get canvas 2D context.'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = (err) => reject(err);
      img.src = e.target.result as string;
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
};

/** v0.4.4：三種題數與 PIRLS 四層次分配（與後端提示詞一致） */
const QUESTION_MODES: Record<QuestionMode, { n: number; tag: string; d: string; dist: [string, number, string][] }> = {
  '5-questions': {
    n: 5, tag: '暖身・短文', d: '提取 2・推論 1・詮釋 1・評估 1',
    dist: [['訊息提取', 2, 'bg-sky/50'], ['直接推論', 1, 'bg-sage/50'], ['詮釋整合', 1, 'bg-lemon/70'], ['評估批判', 1, 'bg-peach/70']],
  },
  '8-questions': {
    n: 8, tag: '四層次各 2 題', d: '提取 2・推論 2・詮釋 2・評估 2',
    dist: [['訊息提取', 2, 'bg-sky/50'], ['直接推論', 2, 'bg-sage/50'], ['詮釋整合', 2, 'bg-lemon/70'], ['評估批判', 2, 'bg-peach/70']],
  },
  '10-questions': {
    n: 10, tag: '加強提取推論', d: '提取 3・推論 3・詮釋 2・評估 2',
    dist: [['訊息提取', 3, 'bg-sky/50'], ['直接推論', 3, 'bg-sage/50'], ['詮釋整合', 2, 'bg-lemon/70'], ['評估批判', 2, 'bg-peach/70']],
  },
};

/** 2026-12-26：給第一次造訪、手邊還沒準備課文的老師「一鍵體驗」用的精選四段短文 */
const SAMPLE_READING_PASSAGE = `山丘上的小小圖書角

小鎮後方的山丘上，有一棵已經活了一百年的大樟樹。每天下午放學時，樹下的長木椅總是擠滿等公車的小學生，但大家常常只低頭踢石子，覺得等車的時間又長又無聊。

四年級的小安發現這件事後，回家把看過的十本繪本和自然小百科整理進一個防水木箱，並在木箱蓋子上畫了一隻戴眼鏡的貓頭鷹，寫著：「等車免費看，看完放回原位，也歡迎交換你喜歡的書！」隔天一早，他和爸爸一起把木箱固定在大樟樹旁的長椅邊。

第一個星期，木箱裡原本只有十本書，到了月底竟然變成了二十八本。有人放進了恐龍百科，有人留下手寫的書籤，上面寫著：「這本故事超好笑，推薦給下一位同學！」原本安靜的公車站牌下，開始常常聽見孩子們討論故事劇情的笑聲。

後來一場大雨淋濕了木箱的角落，大家擔心書會受潮。小安和幾位同學週末相約，用家裡多出來的透明瓦楞板替木箱加裝了一頂小小的斜屋頂。小安看著重新變得乾爽的圖書角，心裡想著：原來分享一本書，不只趕走了無聊，還讓整個山丘變得更溫暖了。`;

/** 2026-12-26：網站端聚光燈跟隨式互動導覽步驟 */
const HOME_TOUR_STEPS: TourStep[] = [
  {
    selector: '[data-tour="step1-upload"]',
    badge: 'STEP 01 · 素材',
    title: '先提供課文照片或文章',
    desc: '可上傳 1～4 張照片、用電腦 Chrome 直接擷取網頁畫面、貼上文章，或按「📖 試試範例短文」一鍵體驗！',
    color: 'bg-peach',
    block: 'center',
  },
  {
    selector: '[data-tour="step2-settings"]',
    badge: 'STEP 02 · 規格',
    title: '挑選題數、語言與適讀年級',
    desc: '支援快速 5 題、標準 8 題與延伸 10 題；選一～九年級還能先幫你把艱深文章改寫成該年級看得懂的版本！',
    color: 'bg-sage',
    block: 'center',
  },
  {
    selector: '[data-tour="step3-login"]',
    badge: 'STEP 03 · 登入',
    title: '登入 Google 帳號（每天免費 3 次）',
    desc: '免申請金鑰，任意 Google 帳號登入即可使用共用額度出題；派給學生作答時，學生完全不需要登入！',
    color: 'bg-lemon',
    block: 'center',
  },
  {
    selector: '[data-tour="step4-generate"]',
    badge: 'STEP 04 · 出題',
    title: '一鍵生成 PIRLS 四層次題組',
    desc: '按下大按鈕約 20 秒就能產出題目、閱讀引導與老師專屬「答案依據」，還能全螢幕投影教室 QR 或一鍵匯出 PaGamO！',
    color: 'bg-coral',
    block: 'center',
  },
  {
    selector: '[data-tour="step5-nav"]',
    badge: 'STEP 05 · 工具列',
    title: '隨時回看教學或裝擴充套件',
    desc: '想無限次數出題可點「✨ Gemini 技能」一鍵加入自己帳號（免下載免金鑰），或免費安裝「🧩 Chrome 擴充套件」；隨時點「📖 使用說明」就能重開指南或導覽！',
    color: 'bg-sky',
    block: 'start',
  },
];

export default function PIRLSQuestionCraftPage() {
  const [inputMode, setInputMode] = useState<InputMode>('image');
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [inputText, setInputText] = useState('');
  const [questionMode, setQuestionMode] = useState<QuestionMode>('8-questions');
  const [languageMode, setLanguageMode] = useState<'zh-TW' | 'en'>('zh-TW');
  // 依年級改寫：'' = 照原文出題；'1'～'6' = 先改寫成該年級的文章再出題
  const [grade, setGrade] = useState<GradeId | ''>('');
  const [resultGrade, setResultGrade] = useState<GradeId | ''>('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isGeneratingExcel, setIsGeneratingExcel] = useState(false);
  const [isGeneratingPaGamO, setIsGeneratingPaGamO] = useState(false);
  const [isGeneratingPaGamOQuizGroup, setIsGeneratingPaGamOQuizGroup] = useState(false);
  const [isGeneratingQuizResultsPdf, setIsGeneratingQuizResultsPdf] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingMessage, setLoadingMessage] = useState('');
  const [generatedQuestionsOutput, setGeneratedQuestionsOutput] = useState<GeneratePirlsQuestionsOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  // v0.4.0：共用次數用完時改顯示「改用 Chrome 擴充套件＋五星好評」引導卡
  const [quotaGuide, setQuotaGuide] = useState<QuotaGuide | null>(null);
  const [readingSource, setReadingSource] = useState<ReadingSource>({ text: '', images: [] });

  const [fileGenerationProgress, setFileGenerationProgress] = useState(0);
  const [fileGenerationMessage, setFileGenerationMessage] = useState('');
  const [isQuizActive, setIsQuizActive] = useState(false);

  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [isBobaDialogOpen, setIsBobaDialogOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [bobaSource, setBobaSource] = useState<BobaSource>('boba-nav');
  const openBobaDialog = useCallback((source: BobaSource) => {
    setBobaSource(source);
    trackGuideClick(source, 'open');
    setIsBobaDialogOpen(true);
  }, []);
  const [isSharingQuiz, setIsSharingQuiz] = useState(false);
  const [currentShareLink, setCurrentShareLink] = useState('');
  const [currentDashboardLink, setCurrentDashboardLink] = useState('');

  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);

  const { toast } = useToast();

  // ===== Google 登入（2026-11-15 起 AI 出題必須登入；學生作答頁不受影響） =====
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  useEffect(() => onUserChange((u) => { setAuthUser(u); setAuthReady(true); }), []);
  const isLoggedIn = isGoogleUser(authUser);

  // v0.4.1：登入後查今天還剩幾次（只查不扣），出題成功後由回應更新
  const [myQuota, setMyQuota] = useState<MyQuota | null>(null);
  useEffect(() => {
    if (!isLoggedIn) { setMyQuota(null); return; }
    let alive = true;
    void getMyQuota().then((q) => { if (alive) setMyQuota(q); });
    return () => { alive = false; };
  }, [isLoggedIn, authUser?.uid]);

  const handleGoogleLogin = useCallback(async () => {
    if (!isAuthConfigured()) {
      toast({ title: '登入功能尚未設定', description: '請稍後再試，或聯絡石門國小資訊組。', variant: 'destructive' });
      return;
    }
    setIsSigningIn(true);
    try {
      const u = await signInWithGoogle();
      if (!u) return; // App 內建瀏覽器：已提醒，視為取消
      setAuthUser(u);
      toast({ title: '登入成功', description: `歡迎，${u.displayName || u.email}！現在可以開始出題了。` });
    } catch (e) {
      toast({ title: '登入沒有完成', description: loginErrorMessage(e), variant: 'destructive' });
    } finally {
      setIsSigningIn(false);
    }
  }, [toast]);

  const handleGoogleLogout = useCallback(async () => {
    await signOutGoogle().catch(() => {});
    setAuthUser(null);
  }, []);

  const resultsSectionRef = useRef<HTMLDivElement>(null);
  const loadingSectionRef = useRef<HTMLDivElement>(null);
  const generateButtonRef = useRef<HTMLButtonElement>(null);
  const fileProgressSectionRef = useRef<HTMLDivElement>(null);
  const textInputAreaRef = useRef<HTMLDivElement>(null);
  const [currentYear, setCurrentYear] = useState<number | null>(null);

  const [preparedPaGamOData, setPreparedPaGamOData] = useState<PaGamOQuizGroupData | null>(null);

  useEffect(() => { setCurrentYear(new Date().getFullYear()); }, []);

  useEffect(() => {
    if ((isGeneratingPdf || isGeneratingExcel || isGeneratingPaGamO || isGeneratingPaGamOQuizGroup) && fileProgressSectionRef.current) {
      const timer = setTimeout(() => {
        fileProgressSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [isGeneratingPdf, isGeneratingExcel, isGeneratingPaGamO, isGeneratingPaGamOQuizGroup]);

  useEffect(() => {
    if (isGeneratingQuizResultsPdf && fileProgressSectionRef.current) {
      const timer = setTimeout(() => {
        fileProgressSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [isGeneratingQuizResultsPdf]);

  useEffect(() => {
    if (inputMode === 'text' && textInputAreaRef.current) {
      const timer = setTimeout(() => {
        textInputAreaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [inputMode]);

  useEffect(() => {
    if (preparedPaGamOData) {
      try {
        exportPIRLStoPaGamOQuizGroup(preparedPaGamOData, toast, fileProgressCallback);
      } catch (e: any) {
        toast({
          title: 'PaGamO 題組檔案生成失敗',
          description: e.message || '無法生成檔案，請稍後再試。',
          variant: 'destructive',
        });
        setFileGenerationMessage(`PaGamO 題組檔案生成失敗: ${e.message || '未知錯誤'}`);
        setFileGenerationProgress(0);
      } finally {
        setPreparedPaGamOData(null);
        setIsGeneratingPaGamOQuizGroup(false);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preparedPaGamOData, toast]);

  const handleModeChange = (newMode: InputMode) => {
    setInputMode(newMode);
    if (newMode === 'image') setInputText(''); else setImageFiles([]);
    setGeneratedQuestionsOutput(null);
    setError(null);
    setIsQuizActive(false);
    setCurrentShareLink('');
  };

  const handleImageFilesChange = useCallback((files: File[]) => {
    setImageFiles(files);
    setInputText('');
    setGeneratedQuestionsOutput(null);
    setError(null);
    setIsQuizActive(false);
    setCurrentShareLink('');
    if (files.length > 0 && generateButtonRef.current) {
      const timer = setTimeout(() => {
        generateButtonRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, []);

  const handleInputTextChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputText(e.target.value);
    setImageFiles([]);
    setGeneratedQuestionsOutput(null);
    setError(null);
    setIsQuizActive(false);
    setCurrentShareLink('');
  }, []);

  const handleUseSamplePassage = useCallback(() => {
    setInputMode('text');
    setImageFiles([]);
    setInputText(SAMPLE_READING_PASSAGE);
    setGeneratedQuestionsOutput(null);
    setError(null);
    setIsQuizActive(false);
    setCurrentShareLink('');
    toast({
      title: '已填入範例短文《山丘上的小小圖書角》',
      description: '現在可直接選題數與年級，按下方大按鈕體驗 AI 生成 PIRLS 題組！',
    });
  }, [toast]);

  const handleGenerateQuestions = useCallback(async () => {
    if (!isGoogleUser(authUser)) {
      toast({
        title: '請先用 Google 帳號登入',
        description: 'AI 出題需要登入，每位老師每天最多可生成 3 次。按下方「使用 Google 帳號登入」即可。',
        variant: 'destructive',
      });
      void handleGoogleLogin();
      return;
    }
    const isReady = (inputMode === 'image' && imageFiles.length > 0) || (inputMode === 'text' && inputText.trim().length > 0);
    if (!isReady) {
      toast({
        title: inputMode === 'image' ? '沒有圖片' : '沒有文字',
        description: inputMode === 'image' ? '請先上傳至少一張圖片。' : '在文字區塊中輸入或貼上內容。',
        variant: 'destructive',
      });
      return;
    }
    setIsLoading(true);
    setError(null);
    setQuotaGuide(null);
    setGeneratedQuestionsOutput(null);
    setIsQuizActive(false);
    setCurrentShareLink('');
    setTimeout(() => {
      loadingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);

    const updateDisplayProgress = (progress: number, message: string) => {
      setLoadingMessage(message);
      setLoadingProgress(progress);
    };

    updateDisplayProgress(8, '✨ 準備開始處理...');
    let cancelSimProgress: (() => void) | null = null;
    let quotaAfter: DailyQuotaMeta | null = null;
    const onQuota = (q: DailyQuotaMeta) => {
      quotaAfter = q;
      setMyQuota((prev) => ({ poolAvailable: prev?.poolAvailable ?? true, ...q }));
    };
    try {
      let result: GeneratePirlsQuestionsOutput | null = null;
      if (inputMode === 'image') {
        updateDisplayProgress(12, '📷 正在壓縮圖片以加速上傳...');
        const photoDataUris: string[] = [];
        for (let i = 0; i < imageFiles.length; i++) {
          const uri = await resizeImage(imageFiles[i]);
          photoDataUris.push(uri);
          const pct = 12 + ((i + 1) / imageFiles.length) * 18;
          updateDisplayProgress(pct, `📷 已處理 ${i + 1}/${imageFiles.length} 張圖片...`);
        }
        if (photoDataUris.length === 0) throw new Error('無法處理圖片，請確認檔案是否正確。');
        updateDisplayProgress(32, grade ? `🎒 正在辨識文章並改寫成${gradeLabel(grade)}的版本...` : '🚀 正在上傳圖片至 AI 伺服器...');
        cancelSimProgress = simulateProgress(35, updateDisplayProgress, true);
        result = await generatePirlsQuestions({ photoDataUris, questionMode, languageMode, grade: grade || undefined, turnstileToken }, onQuota);
        cancelSimProgress();
        cancelSimProgress = null;
        if (result?.articleContent) setInputText(result.articleContent);
      } else {
        updateDisplayProgress(15, '📝 正在打包文章內容...');
        await new Promise((r) => setTimeout(r, 200));
        updateDisplayProgress(30, grade ? `🎒 正在把文章改寫成${gradeLabel(grade)}的版本...` : '🚀 正在傳送至 AI 伺服器...');
        cancelSimProgress = simulateProgress(32, updateDisplayProgress, !!grade);
        result = await generatePirlsQuestionsFromText({ text: inputText, questionMode, languageMode, grade: grade || undefined, turnstileToken }, onQuota);
        cancelSimProgress();
        cancelSimProgress = null;
      }

      if (result && result.questions && result.questions.length > 0) {
        updateDisplayProgress(100, '題目已成功生成！');
        setGeneratedQuestionsOutput(result);
        setResultGrade(grade);
        // 改寫過的文章和原文／原圖不同：學生端一律用改寫後的文字，不放原圖
        setReadingSource(grade
          ? { text: result.articleContent, images: [] }
          : { text: inputMode === 'text' ? inputText : result.articleContent, images: inputMode === 'image' ? [...imageFiles] : [] });
        toast({
          title: '成功！',
          description: (() => {
            const q = quotaAfter as DailyQuotaMeta | null;
            if (!q) return 'PIRLS 題目已生成。';
            return q.dailyRemaining > 0
              ? `PIRLS 題目已生成。今天還可以出題 ${q.dailyRemaining} 次。`
              : 'PIRLS 題目已生成。今天的共用次數用完了，想再出題可以一鍵加入 Gemini 技能或改用 Chrome 擴充套件。';
          })(),
          className: 'bg-sage border-sage-deep text-ink',
        });
        setTurnstileResetSignal(s => s + 1);
        setTimeout(() => {
          resultsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      } else {
        throw new Error('APP未能成功生成題目或有效內容。');
      }
    } catch (err: any) {
      const errorMessage = err.message || '發生未知錯誤，請稍後再試。';
      const guideKind = quotaGuideKind(err?.code);
      if (guideKind) {
        setQuotaGuide({
          kind: guideKind,
          message: errorMessage,
          extensionUrl: err.extensionUrl,
          reviewUrl: err.reviewUrl,
          skillUrl: err.skillUrl,
        });
        setMyQuota((prev) => prev && (guideKind === 'pool' ? { ...prev, poolAvailable: false } : { ...prev, dailyRemaining: 0 }));
        toast({
          title: guideKind === 'pool' ? '本月共用額度用完了' : '今天的共用次數用完了',
          description: '可以一鍵加入 Gemini 技能或改用 Chrome 擴充套件繼續出題，說明在下方。',
        });
      } else {
        setError(errorMessage);
        toast({ title: '生成失敗', description: `${errorMessage}（這次沒有扣掉今天的出題次數）`, variant: 'destructive' });
        // v0.4.4：後端已把這次的次數退回，重新查一次讓登入列的數字正確
        if (isGoogleUser(authUser)) void getMyQuota().then((q) => { if (q) setMyQuota(q); });
      }
      updateDisplayProgress(loadingProgress, '處理時發生錯誤');
      setTurnstileResetSignal(s => s + 1);
    } finally {
      if (cancelSimProgress) cancelSimProgress();
      setIsLoading(false);
    }
  }, [inputMode, imageFiles, inputText, toast, questionMode, languageMode, grade, loadingProgress, turnstileToken, authUser, handleGoogleLogin]);

  // 改寫過的題組：學生讀的是改寫後的文章，不是原文或原圖
  const isRewritten = !!resultGrade && !!generatedQuestionsOutput;
  const studentText = isRewritten ? generatedQuestionsOutput!.articleContent : inputText;
  const studentImages = isRewritten ? [] : imageFiles;

  const fileProgressCallback: ProgressCallback = (progress, message) => {
    setFileGenerationProgress(progress);
    setFileGenerationMessage(message);
  };

  const updateProgressCallback: ProgressCallback = (progress, message) => {
    setFileGenerationProgress(progress);
    setFileGenerationMessage(message);
  };

  const handleDownloadPdf = async () => {
    if (!generatedQuestionsOutput) {
      toast({ title: '無法下載 PDF', description: '請先生成題目。', variant: 'destructive' });
      return;
    }
    if (inputMode === 'image' && imageFiles.length === 0 && (!inputText || inputText.trim().length === 0)) {
      toast({ title: '無法下載 PDF', description: '請確認已上傳圖片或輸入文字以匯出包含文本的 PDF。', variant: 'destructive' });
      return;
    }
    if (inputMode === 'text' && inputText.trim().length === 0) {
      toast({ title: '無法下載 PDF', description: '文本內容為空，無法生成 PDF。', variant: 'destructive' });
      return;
    }
    setIsGeneratingPdf(true);
    setFileGenerationProgress(0);
    setFileGenerationMessage('正在初始化 PDF 產生程序...');
    setTimeout(() => fileProgressSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
    try {
      await exportPIRLStoPDF({
        questionsOutput: generatedQuestionsOutput,
        imageFiles: inputMode === 'image' ? studentImages : [],
        inputText: studentText,
        showToast: toast,
        updateProgressCallback,
      });
    } catch (pdfError: any) {
      toast({ title: 'PDF 生成失敗', description: pdfError.message || '無法生成 PDF 檔案，請稍後再試。', variant: 'destructive' });
      setFileGenerationMessage(`PDF 生成失敗: ${pdfError.message || '未知錯誤'}`);
      setFileGenerationProgress(0);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadExcel = async () => {
    if (!generatedQuestionsOutput) { toast({ title: '無法下載', description: '請先生成題目。', variant: 'destructive' }); return; }
    setIsGeneratingExcel(true);
    setFileGenerationProgress(0);
    setFileGenerationMessage('正在初始化檔案產生程序...');
    setTimeout(() => fileProgressSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
    try {
      await exportPIRLStoExcel(generatedQuestionsOutput, toast, fileProgressCallback);
    } catch (excelError: any) {
      toast({ title: '檔案生成失敗', description: excelError.message || '無法生成檔案，請稍後再試。', variant: 'destructive' });
      setFileGenerationMessage(`檔案生成失敗: ${excelError.message || '未知錯誤'}`);
      setFileGenerationProgress(0);
    } finally {
      setIsGeneratingExcel(false);
    }
  };

  const handleDownloadPaGamO = async () => {
    if (!generatedQuestionsOutput) { toast({ title: '無法下載', description: '請先生成題目。', variant: 'destructive' }); return; }
    setIsGeneratingPaGamO(true);
    setFileGenerationProgress(0);
    setFileGenerationMessage('正在初始化 PaGamO 檔案產生程序...');
    setTimeout(() => fileProgressSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
    try {
      await exportPIRLStoPaGamO(generatedQuestionsOutput, toast, fileProgressCallback);
    } catch (paGamOError: any) {
      toast({ title: 'PaGamO 檔案生成失敗', description: paGamOError.message || '無法生成檔案，請稍後再試。', variant: 'destructive' });
      setFileGenerationMessage(`PaGamO 檔案生成失敗: ${paGamOError.message || '未知錯誤'}`);
      setFileGenerationProgress(0);
    } finally {
      setIsGeneratingPaGamO(false);
    }
  };

  const handleDownloadPaGamOQuizGroup = () => {
    if (!generatedQuestionsOutput || !generatedQuestionsOutput.title || !generatedQuestionsOutput.articleContent) {
      toast({ title: '無法下載題組', description: '請先生成題目。生成的結果似乎不完整。', variant: 'destructive' });
      return;
    }
    setIsGeneratingPaGamOQuizGroup(true);
    setFileGenerationProgress(0);
    setFileGenerationMessage('正在準備 PaGamO 題組資料...');
    setTimeout(() => fileProgressSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
    try {
      setFileGenerationMessage('資料準備完成，等待下載觸發...');
      setFileGenerationProgress(75);
      setPreparedPaGamOData({
        questionsOutput: generatedQuestionsOutput,
        articleContent: generatedQuestionsOutput.articleContent,
        articleTitle: generatedQuestionsOutput.title,
      });
    } catch (paGamOError: any) {
      toast({ title: 'PaGamO 題組資料準備失敗', description: paGamOError.message || '無法準備檔案資料，請稍後再試。', variant: 'destructive' });
      setFileGenerationMessage(`PaGamO 題組資料準備失敗: ${paGamOError.message || '未知錯誤'}`);
      setFileGenerationProgress(0);
      setIsGeneratingPaGamOQuizGroup(false);
    }
  };

  const handleStartQuiz = () => {
    if (generatedQuestionsOutput && (imageFiles.length > 0 || inputText.trim().length > 0)) {
      setIsQuizActive(true);
      setTimeout(() => resultsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } else {
      toast({ title: '無法開始測驗', description: '請先提供內容 (圖片或文字) 並成功生成題目。', variant: 'destructive' });
    }
  };

  const handleExitQuiz = () => setIsQuizActive(false);

  const handleShowQuizResultsPdfProgress = (show: boolean) => setIsGeneratingQuizResultsPdf(show);
  const handleUpdateQuizResultsPdfProgress: ProgressCallback = (progress, message) => {
    setFileGenerationProgress(progress);
    setFileGenerationMessage(message);
  };

  const handleShareQuiz = async () => {
    if (!generatedQuestionsOutput || (imageFiles.length === 0 && inputText.trim().length === 0)) {
      toast({ title: "無法分享", description: "請先生成題目並上傳圖片或輸入文字。", variant: "destructive" });
      return;
    }
    setIsSharingQuiz(true);
    setCurrentShareLink('');
    setCurrentDashboardLink('');
    setIsShareDialogOpen(true);
    try {
      let imageFilesDataURIs: string[] = [];
      let sharedText = isRewritten ? studentText : inputMode === 'text' ? inputText : '';
      if (inputMode === 'image' && !isRewritten) {
        const fitted = await compressImagesForShare(imageFiles);
        if (fitted) {
          imageFilesDataURIs = fitted;
        } else {
          sharedText = generatedQuestionsOutput.articleContent;
          toast({ title: '圖片太大，改用文字分享', description: '原圖總量超過分享上限，學生端將顯示 AI 辨識出的文章文字。' });
        }
      }
      const { quizId, teacherKey } = await createSharedQuiz({
        questionsOutput: generatedQuestionsOutput,
        imageFilesDataURIs,
        inputText: sharedText,
      });
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
      const newShareLink = `${window.location.origin}${basePath}/quiz/?id=${quizId}`;
      setCurrentShareLink(newShareLink);
      if (teacherKey) {
        rememberTeacherKey(quizId, teacherKey);
        setCurrentDashboardLink(buildDashboardUrl(window.location.origin, basePath, quizId, teacherKey));
      }
      toast({ title: "臨時分享連結已生成", description: "連結已顯示在分享視窗中。", className: 'bg-sage border-sage-deep text-ink' });
    } catch (shareError: any) {
      setCurrentShareLink('');
      setCurrentDashboardLink('');
      toast({ title: "分享失敗", description: `無法生成臨時分享連結: ${shareError.message || '未知錯誤'}`, variant: "destructive" });
    } finally {
      setIsSharingQuiz(false);
    }
  };

  const handleCopyShareLink = () => {
    if (!currentShareLink) { toast({ title: "無連結可複製", description: "請先生成分享連結。", variant: "destructive" }); return; }
    navigator.clipboard.writeText(currentShareLink).then(() => {
      toast({ title: "連結已複製", description: "臨時分享連結已複製到剪貼簿。", className: 'bg-sage border-sage-deep text-ink' });
    }).catch(() => {
      toast({ title: "複製失敗", description: "無法複製連結，請手動複製。", variant: "destructive" });
    });
  };

  const isAnyDownloading = isGeneratingPdf || isGeneratingExcel || isGeneratingPaGamO || isGeneratingPaGamOQuizGroup || isGeneratingQuizResultsPdf;
  const ready = (inputMode === 'image' && imageFiles.length > 0) || (inputMode === 'text' && inputText.trim().length > 0);

  // 結果頁四層次分布計算
  const distribution = generatedQuestionsOutput
    ? generatedQuestionsOutput.questions.reduce<Record<string, number>>((acc, q) => {
        acc[q.pirlsLevel] = (acc[q.pirlsLevel] || 0) + 1;
        return acc;
      }, {})
    : {};

  return (
    <div className="min-h-screen px-5 sm:px-9 pt-7 pb-20 text-ink">
      <div className="max-w-[min(1560px,94vw)] mx-auto">

        {/* ===== Top Nav ===== */}
        <nav data-tour="step5-nav" className="flex justify-between items-center gap-3 px-5 sm:px-[22px] py-3.5 bg-card border-neo rounded-[28px] md:rounded-full shadow-neo flex-wrap">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-cream border-neo flex items-center justify-center p-1 overflow-hidden shrink-0">
              <PirlsLogo className="w-full h-full" />
            </div>
            <div className="min-w-0">
              <div className="text-base font-extrabold leading-tight flex items-center gap-1.5 flex-wrap">
                QuestionCraft
                <span className="bg-lemon border-neo rounded-md px-2 py-px text-[0.8125rem] leading-tight font-extrabold">PRO</span>
              </div>
              <div className="text-[0.875rem] text-muted-foreground mt-0.5">石門國小 · PIRLS 閱讀理解四層次出題助手</div>
            </div>
          </div>
          <div className="flex gap-2 flex-wrap max-w-full">
            <HelpDialog onStartTour={() => setIsTourOpen(true)} onTrySample={handleUseSamplePassage} />
            <Link href="/extension/" title="Chrome 擴充套件（已上架 Chrome 商店）：截圖、讀全文出題，一鍵送到 PaGamO">
              <PillBtn color="bg-sky" sm className="!px-3.5">
                <span aria-hidden>🧩</span>
                <span className="font-extrabold whitespace-nowrap"><span className="hidden sm:inline">Chrome </span>擴充套件</span>
              </PillBtn>
            </Link>
            <a
              href={GEMINI_SKILL_SHARE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                trackGuideClick('hero', 'skill');
                toast({ ...GEMINI_SKILL_TOAST });
              }}
              title="點開自動跳轉至 Gemini，免下載 ZIP、免上傳、免金鑰，一鍵加入成為老師自己的出題技能"
            >
              <PillBtn color="bg-sage" sm className="!px-3.5">
                <span aria-hidden>✨</span>
                <span className="font-extrabold whitespace-nowrap">Gemini 技能</span>
              </PillBtn>
            </a>
            <a
              href="https://cagoooo.github.io/Akai/?wish=1"
              target="_blank"
              rel="noopener noreferrer"
              title="開啟許願池後，請選「使用回饋」並為這個工具評分（⭐ 1-5 顆星）"
              aria-label="使用回饋與星星評分"
            >
              <PillBtn color="bg-peach" sm className="!gap-1.5 !px-3.5">
                <MessageSquareHeart className="h-4 w-4 shrink-0" />
                <span className="font-extrabold whitespace-nowrap">使用回饋</span>
                <span className="hidden sm:inline-flex items-center gap-0.5 ml-0.5 text-amber-500">
                  <StarIcon className="h-3 w-3 fill-current" strokeWidth={2.2} />
                  <StarIcon className="h-3 w-3 fill-current" strokeWidth={2.2} />
                  <StarIcon className="h-3 w-3 fill-current" strokeWidth={2.2} />
                </span>
              </PillBtn>
            </a>
            <PillBtn
              color="bg-lemon"
              sm
              className="!gap-1.5 !px-3.5"
              onClick={() => openBobaDialog('boba-nav')}
              aria-label="請阿凱老師喝杯珍珠奶茶（贊助說明）"
              title="免費額度由阿凱老師自費維持，歡迎請喝珍奶補血"
            >
              <BobaCupIcon size={20} />
              <span className="font-extrabold whitespace-nowrap">請喝珍奶</span>
            </PillBtn>
          </div>
        </nav>

        {/* ===== Hero ===== */}
        {!isQuizActive && (
          <NeoCard className="mt-6 px-7 sm:px-12 py-9 sm:py-11 relative overflow-hidden">
            {/* 裝飾色塊 */}
            <div aria-hidden className="hidden md:block absolute -top-12 -right-12 w-60 h-60 rounded-full bg-peach opacity-55 pointer-events-none" />
            <div aria-hidden className="hidden md:block absolute -bottom-16 right-[90px] w-[150px] h-[150px] rounded-full bg-sky opacity-50 pointer-events-none" />
            <div aria-hidden className="hidden md:block absolute top-12 right-[220px] w-[70px] h-[70px] rounded-full bg-sage opacity-60 pointer-events-none" />
            <div aria-hidden className="hidden md:block absolute top-[130px] right-[90px] w-[26px] h-[26px] rounded-full bg-ink pointer-events-none" />
            {/* 手繪裝飾 */}
            <Star size={28} color="#F2DC83" className="hidden md:block absolute top-9 right-[280px] animate-pirls-bob" />
            <Star size={20} color="#F0A6B5" className="hidden md:block absolute bottom-20 right-[260px] animate-pirls-bob [animation-delay:0.5s]" />
            <Spark size={22} color="#3D2E1E" className="hidden md:block absolute top-[200px] right-12 animate-pirls-bob [animation-delay:0.8s]" />

            <div className="relative z-[2] 2xl:grid 2xl:grid-cols-[minmax(0,1fr)_26rem] 2xl:items-center 2xl:gap-8">
              <div className="max-w-[52rem]">
                <span className="inline-flex items-center gap-2 bg-cream border-neo rounded-full px-3.5 py-1.5 text-sm font-bold mb-5">
                  <Sparkles className="h-3.5 w-3.5" />
                  AI 自動出題 · 三步驟完成
                </span>
                <h1 className="m-0 font-extrabold tracking-tight leading-[1.05] text-[2.5rem] sm:text-[3.25rem] md:text-[3.75rem]">
                  把任何文章，<br />
                  變成
                  <span
                    className="relative inline-block px-1.5"
                    style={{ background: 'linear-gradient(180deg, transparent 60%, #F5C9A8 60%)' }}
                  >
                    會讀得懂
                    <Squiggle color="#E89B7B" className="absolute -bottom-2.5 left-2" />
                  </span>
                  的題目。
                </h1>
                <p className="mt-4 text-[1rem] sm:text-[1.125rem] leading-[1.7] text-ink-soft max-w-[42rem]">
                  上傳一張課文照片或貼上一段文字，AI 會依據 PIRLS 國際閱讀素養架構，自動為您設計選擇題、干擾選項與詳細解析。
                </p>
                <div className="flex gap-2.5 mt-6 sm:mt-7 flex-wrap">
                  {[
                    { n: 1, t: '提供素材', c: 'bg-peach' },
                    { n: 2, t: '選擇規格', c: 'bg-sage' },
                    { n: 3, t: '一鍵生成', c: 'bg-sky' },
                  ].map((s) => (
                    <div
                      key={s.n}
                      className="flex items-center gap-2.5 bg-card border-neo rounded-full pl-2 pr-4 py-2 text-sm font-bold shadow-neo-sm"
                    >
                      <div className={cn('w-7 h-7 rounded-full border-neo flex items-center justify-center font-extrabold text-sm', s.c)}>
                        {s.n}
                      </div>
                      {s.t}
                    </div>
                  ))}
                  {!generatedQuestionsOutput && !isLoading && (
                    <button
                      type="button"
                      onClick={() => setIsTourOpen(true)}
                      className="inline-flex items-center gap-1.5 bg-lemon hover:bg-lemon/85 border-neo rounded-full px-4 py-2 text-sm font-extrabold text-ink shadow-neo-sm neo-press hover:-translate-y-0.5 transition-all whitespace-nowrap shrink-0"
                    >
                      <span aria-hidden>🔦</span> 互動聚光燈導覽
                    </button>
                  )}
                </div>
              </div>

              {/* 大螢幕（≥1536px）：右側放 Chrome 擴充套件 ＋ 一鍵 Gemini 技能介紹卡 */}
              <div className="hidden 2xl:flex flex-col gap-3 w-full bg-card border-neo rounded-[22px] shadow-neo-lg p-5 text-ink">
                <div className="flex flex-col gap-2.5">
                  <span className="self-start inline-flex items-center gap-1.5 bg-sky border-neo rounded-full px-3 py-0.5 text-xs font-extrabold">
                    🧩 Chrome 擴充套件・已上架商店
                  </span>
                  <div className="text-[1.2rem] font-extrabold leading-snug">
                    在任何網頁截圖或讀全文，<br />一分鐘變 PIRLS 題組
                  </div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-sm font-semibold text-ink-soft">
                    <span>📷 電子書／PDF 截圖出題</span>
                    <span>📖 網頁新聞一鍵讀全文</span>
                    <span>🚀 一鍵送到 PaGamO</span>
                    <span>🔄 商店安裝自動更新</span>
                  </div>
                  <Link
                    href="/extension/"
                    onClick={() => trackGuideClick('hero', 'install')}
                    className="self-start inline-flex items-center gap-1.5 bg-lemon border-neo rounded-full px-4 py-1.5 text-sm font-extrabold text-ink no-underline shadow-neo-sm neo-press hover:-translate-y-px hover:shadow-neo whitespace-nowrap"
                  >
                    免費加到 Chrome・看說明 →
                  </Link>
                </div>

                <div className="border-t border-dashed border-ink/35 pt-3 flex flex-col gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 bg-sage border-neo rounded-full px-2.5 py-0.5 text-xs font-extrabold">
                      ✨ Gemini 技能・免下載免金鑰
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-ink-soft m-0">
                    不用下載 ZIP 或上傳檔案，點分享連結自動跳轉，立刻變成老師自己的 Gemini 出題技能！
                  </p>
                  <a
                    href={GEMINI_SKILL_SHARE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      trackGuideClick('hero', 'skill');
                      toast({ ...GEMINI_SKILL_TOAST });
                    }}
                    className="self-start inline-flex items-center gap-1.5 bg-sage border-neo rounded-full px-4 py-1.5 text-sm font-extrabold text-ink no-underline shadow-neo-sm neo-press hover:-translate-y-px hover:shadow-neo whitespace-nowrap"
                  >
                    ✨ 一鍵加入我的 Gemini →
                  </a>
                </div>
              </div>
            </div>
          </NeoCard>
        )}

        {/* v0.4.1：筆電寬度（768～1535px）看得到的擴充套件精簡介紹；大螢幕已有右側卡片、手機平板不能裝 */}
        {!isQuizActive && !generatedQuestionsOutput && !isLoading && <ExtensionBanner className="mt-5" />}

        {/* ===== Workflow：Upload + Settings（idle 階段） ===== */}
        {!isQuizActive && !generatedQuestionsOutput && !isLoading && (
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1.32fr)_minmax(0,1fr)] gap-5 xl:gap-7">
            {/* Upload card */}
            <NeoCard data-tour="step1-upload" className="p-6 flex flex-col">
              <div className="flex justify-between items-center flex-wrap gap-3 mb-5">
                <div>
                  <div className="text-[0.8125rem] font-extrabold tracking-[0.15em] text-muted-foreground mb-1">STEP 01</div>
                  <div className="text-[1.4375rem] font-extrabold">提供素材</div>
                </div>
                {/* TabPills */}
                <div className="inline-flex bg-cream border-neo rounded-full p-1">
                  {([
                    { id: 'image', l: '上傳圖片', icon: <ImageIcon className="h-4 w-4" /> },
                    { id: 'text', l: '貼上文本', icon: <FileText className="h-4 w-4" /> },
                  ] as const).map(t => (
                    <button
                      key={t.id}
                      onClick={() => handleModeChange(t.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition-colors',
                        inputMode === t.id ? 'bg-ink text-cream' : 'bg-transparent text-ink hover:bg-cream-deep'
                      )}
                    >
                      {t.icon} {t.l}
                    </button>
                  ))}
                </div>
              </div>

              {inputMode === 'image' ? (
                <div className="space-y-3">
                  <FileUpload
                    onFilesSelected={handleImageFilesChange}
                    isLoading={isLoading || isAnyDownloading}
                  />
                  {imageFiles.length === 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-dashed border-ink/40 bg-cream/70 px-4 py-2.5">
                      <span className="text-sm font-bold text-ink-soft">手邊剛好沒有課文照片？先用內建短文試玩看看！</span>
                      <button
                        type="button"
                        onClick={handleUseSamplePassage}
                        disabled={isLoading || isAnyDownloading}
                        className="inline-flex items-center gap-1.5 rounded-full border-neo bg-lemon hover:bg-lemon/80 px-3.5 py-1.5 text-sm font-extrabold text-ink shadow-neo-sm neo-press transition-all whitespace-nowrap shrink-0"
                      >
                        <span>📖</span> 試試範例短文 →
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div ref={textInputAreaRef} className="flex-1 flex flex-col">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink-soft">貼上 200～1000 字文章效果最好</span>
                    <button
                      type="button"
                      onClick={handleUseSamplePassage}
                      disabled={isLoading || isAnyDownloading}
                      className="inline-flex items-center gap-1.5 rounded-full border-neo bg-lemon hover:bg-lemon/80 px-3.5 py-1.5 text-sm font-extrabold text-ink shadow-neo-sm neo-press transition-all whitespace-nowrap shrink-0"
                    >
                      <span>📖</span> 填入範例短文試試看
                    </button>
                  </div>
                  <Textarea
                    placeholder="請在此貼上您想出題的文章內容…"
                    value={inputText}
                    onChange={handleInputTextChange}
                    className="w-full flex-1 min-h-[260px] md:min-h-[380px] bg-cream border-[2px] border-ink rounded-[18px] p-4 text-[1rem] leading-[1.75] text-ink resize-y focus-visible:ring-0 focus-visible:ring-offset-0"
                    disabled={isLoading}
                  />
                  <div className="mt-2.5 flex justify-between text-sm text-muted-foreground">
                    <span>支援 PDF / Word / 網頁複製貼上</span>
                    <span className="font-mono">{inputText.length} 字</span>
                  </div>
                </div>
              )}
            </NeoCard>

            {/* Settings */}
            <div data-tour="step2-settings" className="flex flex-col gap-4">
              <SettingCard
                step="02"
                title="題組數量"
                emoji="🧩"
                color="bg-sage"
                value={questionMode}
                onChange={(v) => !isLoading && setQuestionMode(v as QuestionMode)}
                disabled={isLoading || isAnyDownloading}
                options={[
                  { id: '5-questions', t: '快速 5 題', tag: QUESTION_MODES['5-questions'].tag, d: QUESTION_MODES['5-questions'].d },
                  { id: '8-questions', t: '標準 8 題', tag: QUESTION_MODES['8-questions'].tag, d: QUESTION_MODES['8-questions'].d },
                  { id: '10-questions', t: '延伸 10 題', tag: QUESTION_MODES['10-questions'].tag, d: QUESTION_MODES['10-questions'].d },
                ]}
              />
              <SettingCard
                step="03"
                title="題目語言"
                emoji="🌏"
                color="bg-sky"
                value={languageMode}
                onChange={(v) => !isLoading && setLanguageMode(v as 'zh-TW' | 'en')}
                disabled={isLoading || isAnyDownloading}
                options={[
                  { id: 'zh-TW', t: '繁體中文', d: '完整中文呈現' },
                  { id: 'en', t: 'English', d: '英文題幹與選項，解析中文' },
                ]}
              />
              <GradeCard
                value={grade}
                onChange={(v) => !isLoading && setGrade(v)}
                disabled={isLoading || isAnyDownloading}
              />
            </div>
          </div>
        )}

        {/* ===== Google 登入 ===== */}
        {!isQuizActive && !generatedQuestionsOutput && !isLoading && (
          <div
            data-tour="step3-login"
            className={cn(
              'mt-5 flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between',
              'px-4 py-4 sm:px-5 rounded-[18px] border-[1.5px] border-ink shadow-neo-sm',
              isLoggedIn ? 'bg-white' : 'bg-lemon/60'
            )}
          >
            {isLoggedIn ? (
              <>
                <p className="text-base leading-6 min-w-0 break-words">
                  ✅ 已登入：<strong>{authUser?.displayName || authUser?.email}</strong>
                  {authUser?.email && authUser?.displayName ? <span className="text-muted-foreground">（{authUser.email}）</span> : null}
                  {myQuota && (
                    <span
                      className={cn(
                        'ml-2 inline-flex items-center gap-1 rounded-full border-[1.5px] border-ink px-2.5 py-0.5 text-sm font-extrabold align-middle whitespace-nowrap',
                        myQuota.dailyRemaining > 0 && myQuota.poolAvailable ? 'bg-sage' : 'bg-coral/20'
                      )}
                    >
                      🔢 今天還可以出題 {myQuota.poolAvailable ? myQuota.dailyRemaining : 0} / {myQuota.dailyLimit} 次
                    </span>
                  )}
                </p>
                <button
                  type="button"
                  onClick={handleGoogleLogout}
                  className="shrink-0 whitespace-nowrap px-4 py-2 rounded-full border-[1.5px] border-ink bg-white text-sm font-bold hover:-translate-y-0.5 transition-transform"
                >
                  登出
                </button>
              </>
            ) : (
              <>
                <p className="text-base leading-6 min-w-0">
                  🔒 <strong>請先用 Google 帳號登入才能出題</strong>
                  <span className="block text-sm text-muted-foreground">任何 Google 帳號都可以，每位老師每天最多 3 次；學生作答不需要登入。</span>
                </p>
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={isSigningIn || !authReady}
                  className="shrink-0 whitespace-nowrap px-5 py-3 rounded-full border-[1.5px] border-ink bg-coral text-white text-base font-extrabold shadow-neo-sm hover:-translate-y-0.5 transition-transform disabled:opacity-60"
                >
                  {isSigningIn ? '登入中…' : '使用 Google 帳號登入'}
                </button>
              </>
            )}
          </div>
        )}

        {/* ===== Turnstile ===== */}
        {!isQuizActive && !generatedQuestionsOutput && !isLoading && (
          <div className="mt-5">
            <TurnstileGate onToken={setTurnstileToken} resetSignal={turnstileResetSignal} />
          </div>
        )}

        {!isQuizActive && !generatedQuestionsOutput && !isLoading && (
          <div className="mt-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 px-4 py-4 sm:px-5 rounded-[20px] border-[1.5px] border-ink bg-lemon/60 shadow-neo-sm">
            <div className="flex items-start gap-3 min-w-0">
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-ink" />
              <div className="min-w-0">
                <div className="text-base font-extrabold text-ink leading-snug">請珍惜 AI 出題額度</div>
                <p className="mt-1 text-sm sm:text-base leading-relaxed text-ink-soft">
                  題組生成會消耗阿凱老師自費維持的共用 Gemini API 額度。需用 Google 帳號登入，每位老師每天最多可免費生成 <b>3 次</b>（台北時間午夜重置），請確認素材與題數後再產生，避免只是測試或連續重複生成。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openBobaDialog('boba-quota')}
              aria-label="請阿凱老師喝杯珍珠奶茶（贊助說明）"
              className={cn(
                'group shrink-0 inline-flex items-center justify-center gap-2.5 self-start lg:self-center',
                'px-5 py-3 rounded-full border-neo bg-card text-ink text-sm sm:text-base font-extrabold',
                'shadow-neo-sm neo-press hover:-translate-y-0.5 hover:shadow-neo hover:bg-cream transition-all whitespace-nowrap'
              )}
            >
              <span className="inline-flex transition-transform duration-200 group-hover:rotate-[-10deg] group-hover:scale-110">
                <BobaCupIcon size={26} />
              </span>
              <span>好用嗎？請阿凱老師喝珍奶</span>
            </button>
          </div>
        )}

        {/* v0.4.1：還沒按出題就先知道今天用完／本月額度用完 → 直接顯示引導卡；剩最後 1 次 → 先輕輕提醒 */}
        {!isQuizActive && !generatedQuestionsOutput && !isLoading && isLoggedIn && myQuota && !quotaGuide && (
          (!myQuota.poolAvailable || myQuota.dailyRemaining === 0) ? (
            <ExtensionGuideCard
              className="mt-5"
              guide={{
                kind: myQuota.poolAvailable ? 'daily' : 'pool',
                message: localGuideMessage(myQuota.poolAvailable ? 'daily' : 'pool', myQuota.dailyLimit),
              }}
            />
          ) : myQuota.dailyRemaining === 1 ? (
            <LastOneHint className="mt-5" />
          ) : null
        )}

        {/* v0.4.4：產出前再確認一次題數與 PIRLS 四層次分配 */}
        {!isQuizActive && !generatedQuestionsOutput && !isLoading && (
          <div className="mt-5 flex flex-wrap items-center gap-2 px-4 py-3 rounded-[18px] border-[1.5px] border-ink bg-white shadow-neo-sm">
            <span className="text-base font-extrabold mr-1">📋 即將產生 {QUESTION_MODES[questionMode].n} 題：</span>
            {QUESTION_MODES[questionMode].dist.map(([label, n, color]) => (
              <span key={label} className={cn('inline-flex items-center gap-1 rounded-full border-[1.5px] border-ink px-2.5 py-0.5 text-sm font-bold', color)}>
                {label} <b className="tabular-nums">{n}</b> 題
              </span>
            ))}
            <span className="text-sm text-muted-foreground">（可在上方「題組數量」改成 5／8／10 題）</span>
          </div>
        )}

        {/* ===== CTA：大型珊瑚紅生成按鈕 ===== */}
        {!isQuizActive && !generatedQuestionsOutput && !isLoading && (
          <button
            data-tour="step4-generate"
            ref={generateButtonRef}
            onClick={handleGenerateQuestions}
            disabled={!ready || isLoading || isAnyDownloading}
            className={cn(
              'mt-6 w-full px-4 sm:px-6 py-4 sm:py-6 rounded-[24px] border-neo shadow-neo-lg',
              'flex items-center justify-center gap-2.5 sm:gap-3 whitespace-nowrap',
              'text-lg sm:text-[1.3125rem] md:text-[1.4375rem] font-extrabold transition-all',
              'hover:-translate-y-0.5 hover:shadow-neo-xl active:translate-y-1 active:shadow-neo-none',
              ready && !isLoading
                ? 'bg-coral text-white cursor-pointer'
                : 'bg-muted text-muted-foreground cursor-not-allowed'
            )}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-6 w-6 animate-spin shrink-0" />
                <span>處理中，請稍候…</span>
              </>
            ) : ready ? (
              <>
                <span className="text-xl sm:text-[1.65rem] shrink-0">🚀</span>
                <span>開始生成 PIRLS 四層次題目</span>
              </>
            ) : (
              <>
                <span className="text-xl sm:text-[1.65rem] shrink-0">🚀</span>
                <span>
                  請先提供素材<span className="hidden sm:inline">（上傳圖片或貼上文本）</span>
                </span>
              </>
            )}
          </button>
        )}

        {/* ===== Loading Bar ===== */}
        {isLoading && (
          <div ref={loadingSectionRef} className="mt-6">
            <NeoCard className="p-6 flex flex-col">
              <div className="flex items-center gap-3.5 mb-4">
                <div
                  className="w-12 h-12 rounded-2xl bg-lemon border-neo flex items-center justify-center text-2xl shadow-neo-sm animate-pirls-spin"
                  aria-hidden
                >
                  🧠
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[1.125rem] font-extrabold">AI 努力思考中…</div>
                  <div className="text-[0.875rem] text-muted-foreground mt-0.5 truncate">{loadingMessage}</div>
                </div>
                <div className="font-mono text-[1.4375rem] font-extrabold tabular-nums">{Math.round(loadingProgress)}%</div>
              </div>
              <div className="h-3.5 bg-cream border-neo rounded-full overflow-hidden">
                <div
                  className="h-full transition-[width] duration-300 ease-out"
                  style={{
                    width: `${loadingProgress}%`,
                    background: 'linear-gradient(90deg, #F5C9A8, #E89B7B)',
                    borderRight: loadingProgress < 100 ? '1.5px solid #3D2E1E' : 'none',
                  }}
                />
              </div>
            </NeoCard>
          </div>
        )}

        {/* ===== Error ===== */}
        {quotaGuide && !isLoading && (
          <div className="mt-6">
            <ExtensionGuideCard guide={quotaGuide} />
          </div>
        )}

        {error && !isLoading && (
          <div className="mt-6">
            <Alert variant="destructive" className="border-[1.5px] border-ink rounded-[18px] shadow-neo-sm">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>錯誤</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        )}

        {/* ===== Result section ===== */}
        {generatedQuestionsOutput && !isLoading && (
          <section ref={resultsSectionRef} className="mt-6 flex flex-col gap-5">
            {/* File generation progress */}
            {isAnyDownloading && (
              <NeoCard ref={fileProgressSectionRef} className="p-6">
                <div className="flex items-center gap-3 mb-3">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <div className="font-extrabold text-base">檔案處理中…</div>
                  <div className="ml-auto font-mono font-extrabold tabular-nums">{Math.round(fileGenerationProgress)}%</div>
                </div>
                <div className="h-3 bg-cream border-neo rounded-full overflow-hidden">
                  <div
                    className="h-full transition-[width] duration-300 ease-out bg-coral"
                    style={{ width: `${fileGenerationProgress}%` }}
                  />
                </div>
                <p className="text-sm text-muted-foreground mt-2">{fileGenerationMessage}</p>
              </NeoCard>
            )}

            {!isQuizActive && (
              <>
                {/* Result header：四層次分布 */}
                <NeoCard className="p-6 flex flex-col">
                  <div className="flex justify-between items-center flex-wrap gap-4">
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-2 bg-sage/55 border-neo rounded-full px-3 py-1 text-sm font-extrabold mb-2.5">
                        <span>✓</span> 已生成 {generatedQuestionsOutput.questions.length} 題
                      </span>
                      <div className="text-[1.3125rem] sm:text-[1.5625rem] font-extrabold truncate">
                        {generatedQuestionsOutput.title || 'AI 自動生成題組'}
                      </div>
                      <div className="text-[0.875rem] text-muted-foreground mt-1">
                        由 AI 自動分析文章內容生成 · 涵蓋 PIRLS 四層次
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openBobaDialog('boba-result')}
                      aria-label="請阿凱老師喝杯珍珠奶茶（贊助說明）"
                      className={cn(
                        'group inline-flex items-center gap-2 px-4 py-2.5 rounded-full border-neo',
                        'bg-lemon/80 hover:bg-lemon text-ink text-sm sm:text-base font-extrabold',
                        'shadow-neo-sm neo-press hover:-translate-y-0.5 hover:shadow-neo transition-all shrink-0 whitespace-nowrap'
                      )}
                    >
                      <span className="inline-flex transition-transform duration-200 group-hover:rotate-[-10deg] group-hover:scale-110">
                        <BobaCupIcon size={24} />
                      </span>
                      <span>
                        <span className="hidden sm:inline">省下出題時間了嗎？</span>請喝珍奶
                      </span>
                    </button>
                  </div>
                  <div className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-3">
                    {(Object.keys(PIRLS_LEVEL_META) as PirlsLevel[]).map((k) => {
                      const m = PIRLS_LEVEL_META[k];
                      return (
                        <div key={k} className="bg-cream border-neo rounded-[14px] px-3.5 py-3 flex items-center gap-2.5">
                          <div className={cn('w-9 h-9 rounded-[10px] border-neo flex items-center justify-center text-base', m.bg)}>
                            {m.emoji}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[0.8125rem] text-muted-foreground font-bold">{m.label}</div>
                            <div className="text-[1.1875rem] font-extrabold font-mono tabular-nums">
                              {distribution[k] || 0}
                              <span className="text-[0.8125rem] text-muted-foreground ml-0.5">題</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </NeoCard>

                {/* Action bar */}
                {isRewritten && (
                  <NeoCard className="p-5">
                    <details>
                      <summary className="cursor-pointer font-extrabold text-[1.0625rem] flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 bg-lemon border-neo rounded-full px-3 py-1 text-sm">🎒 {gradeLabel(resultGrade)}改寫版</span>
                        看改寫後的文章（{generatedQuestionsOutput.articleContent.length} 字）
                      </summary>
                      <p className="text-sm text-muted-foreground mt-3">
                        學生在線上測驗、分享連結、PDF 和 PaGamO／LoiLoNote 題組裡讀到的都是這個版本。AI 改寫難免有疏漏，請先讀過一次，確認沒有改錯原文的意思。
                      </p>
                      <div className="mt-3 bg-cream border-neo rounded-[14px] p-4 whitespace-pre-wrap leading-[1.8] text-[1rem]">
                        {generatedQuestionsOutput.articleContent}
                      </div>
                    </details>
                  </NeoCard>
                )}
                <NeoCard className="p-4">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <div className="text-[0.875rem] font-bold text-muted-foreground mr-1">匯出 / 分享 →</div>
                    <PillBtn onClick={handleStartQuiz} color="bg-sage" sm disabled={isAnyDownloading}>
                      ▶ 開始線上測驗
                    </PillBtn>
                    <PillBtn onClick={handleDownloadPdf} color="bg-peach" sm disabled={isAnyDownloading}>
                      {isGeneratingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '📄'} 教師 PDF（含解答）
                    </PillBtn>
                    <PillBtn onClick={handleDownloadExcel} color="bg-sky" sm disabled={isAnyDownloading}>
                      {isGeneratingExcel ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '📊'} Loilonote
                    </PillBtn>
                    <PillBtn onClick={handleDownloadPaGamO} color="bg-lemon" sm disabled={isAnyDownloading}>
                      {isGeneratingPaGamO ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '🎮'} PaGamO
                    </PillBtn>
                    <PillBtn onClick={handleDownloadPaGamOQuizGroup} color="bg-rose" sm disabled={isAnyDownloading}>
                      {isGeneratingPaGamOQuizGroup ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '📚'} PaGamO 題組
                    </PillBtn>
                    <PlatformExportDialog data={generatedQuestionsOutput} readingSource={readingSource} disabled={isAnyDownloading} />
                    <div className="ml-auto">
                      <ShareDialog
                        open={isShareDialogOpen}
                        onOpenChange={setIsShareDialogOpen}
                        onShareClick={handleShareQuiz}
                        onCopyClick={handleCopyShareLink}
                        triggerDisabled={isSharingQuiz || isAnyDownloading}
                        isSharingQuiz={isSharingQuiz}
                        currentShareLink={currentShareLink}
                        currentDashboardLink={currentDashboardLink}
                        quizTitle={generatedQuestionsOutput.title}
                      />
                    </div>
                  </div>
                </NeoCard>
              </>
            )}

            {/* Quiz / Question list */}
            {isQuizActive ? (
              <QuizView
                questionsOutput={generatedQuestionsOutput}
                imageFiles={studentImages}
                inputText={studentText}
                onExitQuiz={handleExitQuiz}
                toast={toast}
                showFileGenerationProgress={handleShowQuizResultsPdfProgress}
                updateFileGenerationProgress={handleUpdateQuizResultsPdfProgress}
                isGeneratingQuizResultsPdf={isGeneratingQuizResultsPdf}
              />
            ) : (
              <Accordion type="single" collapsible className="w-full grid grid-cols-1 xl:grid-cols-2 gap-3.5 items-start">
                {generatedQuestionsOutput.questions.map((q, index) => (
                  <QuestionCard
                    key={index}
                    questionItem={q}
                    questionNumber={index + 1}
                    className="animate-in fade-in-0 slide-in-from-bottom-4 duration-500"
                    style={{ animationDelay: `${index * 80}ms` }}
                  />
                ))}
              </Accordion>
            )}
          </section>
        )}

        {/* ===== Footer ===== */}
        <footer className="mt-14 bg-ink text-cream rounded-[24px] px-7 py-7 flex justify-between items-center flex-wrap gap-4">
          <div className="min-w-0">
            <div className="text-base font-extrabold">PIRLS QuestionCraft PRO</div>
            <div className="text-[0.875rem] opacity-75 mt-1">
              Made with <span aria-label="愛心">❤️</span> by{' '}
              <a
                href="https://cagoooo.github.io/Akai/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold underline-offset-4 hover:underline"
              >
                桃園市石門國小資訊組 阿凱老師
              </a>
              <span className="mx-1.5 opacity-60">·</span>
              <span className="opacity-75">© {currentYear ?? ''}</span>
            </div>
          </div>
          <div className="flex gap-2.5 flex-wrap">
            <a
              href="https://document-ai-companion-ipad4.replit.app"
              target="_blank"
              rel="noopener noreferrer"
            >
              <PillBtn color="bg-peach" sm>🦄 創建專屬助手</PillBtn>
            </a>
            <a
              href="https://line.me/R/ti/p/@733oiboa?oat_content=url&ts=05120012"
              target="_blank"
              rel="noopener noreferrer"
            >
              <PillBtn color="bg-lemon" sm>🐝 點石成金</PillBtn>
            </a>
            <PillBtn
              color="bg-cream"
              sm
              className="!gap-1.5"
              onClick={() => openBobaDialog('boba-footer')}
              aria-label="請阿凱老師喝杯珍珠奶茶（贊助說明）"
            >
              <BobaCupIcon size={20} />
              <span>請喝珍奶</span>
            </PillBtn>
          </div>
        </footer>
      </div>

      {/* 教師端專屬：可愛浮動珍奶贊助鈕與說明彈窗（預覽測驗時自動隱藏） */}
      {!isQuizActive && <BobaFloatingButton onClick={() => openBobaDialog('boba-float')} />}
      <BobaSupportDialog open={isBobaDialogOpen} onOpenChange={setIsBobaDialogOpen} source={bobaSource} />
      <SpotlightTour open={isTourOpen} onClose={() => setIsTourOpen(false)} steps={HOME_TOUR_STEPS} />
    </div>
  );
}

/* ===== SettingCard 子元件 ===== */
function gradeLabel(id: string) {
  return GRADE_LEVELS.find((g) => g.id === id)?.label ?? '';
}

function GradeCard({
  value,
  onChange,
  disabled,
}: {
  value: GradeId | '';
  onChange: (v: GradeId | '') => void;
  disabled?: boolean;
}) {
  const selected = GRADE_LEVELS.find((g) => g.id === value);
  const options: { id: GradeId | ''; t: string; sub?: string }[] = [
    { id: '', t: '原文' },
    ...GRADE_LEVELS.map((g) => ({ id: g.id as GradeId, t: g.label, sub: g.stage === '國中' ? g.short.split('・')[0] : '' })),
  ];
  return (
    <NeoCard className="p-5">
      <div className="flex items-center gap-2.5 mb-1">
        <div className="w-9 h-9 rounded-xl border-neo flex items-center justify-center text-lg shadow-neo-sm bg-lemon">🎒</div>
        <div>
          <div className="text-[0.8125rem] font-extrabold tracking-[0.15em] text-muted-foreground">STEP 04</div>
          <div className="font-extrabold text-[1.125rem]">適讀年級</div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 mt-3.5" role="radiogroup" aria-label="適讀年級">
        {options.map((o) => {
          const on = value === o.id;
          return (
            <button
              key={o.id || 'original'}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.id)}
              disabled={disabled}
              className={cn(
                'rounded-[12px] px-1 py-2.5 text-[0.9375rem] font-bold whitespace-nowrap transition-all',
                // 原文單獨一列；下面三欄＝國小兩列、國中一列（2026-12-04 加七～九年級）
                !o.id && 'col-span-3',
                on ? 'bg-ink text-cream border-[2px] border-ink' : 'bg-card border-[1.5px] border-line hover:border-ink/50',
                disabled && 'opacity-50 cursor-not-allowed'
              )}
            >
              {o.t}
              {o.sub && <span className={cn('block text-[0.75rem] font-semibold', on ? 'text-cream/80' : 'text-muted-foreground')}>{o.sub}</span>}
            </button>
          );
        })}
      </div>
      <p className="text-sm text-muted-foreground mt-3 leading-relaxed">
        {selected
          ? `先把文章改寫成${selected.label}的版本（${selected.short}），題目也依${selected.label}的程度出。`
          : '照原文出題，不改寫文章。選了年級，會先把文章改寫成適合該年級閱讀的版本，再依該年級的程度出題。'}
      </p>
    </NeoCard>
  );
}

function SettingCard({
  step,
  title,
  emoji,
  color,
  options,
  value,
  onChange,
  disabled,
}: {
  step: string;
  title: string;
  emoji: string;
  color: string;
  options: { id: string; t: string; tag?: string; d: string }[];
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <NeoCard className="p-5">
      <div className="flex items-center gap-2.5 mb-1">
        <div className={cn('w-9 h-9 rounded-xl border-neo flex items-center justify-center text-lg shadow-neo-sm', color)}>
          {emoji}
        </div>
        <div>
          <div className="text-[0.8125rem] font-extrabold tracking-[0.15em] text-muted-foreground">STEP {step}</div>
          <div className="font-extrabold text-[1.125rem]">{title}</div>
        </div>
      </div>
      <div className="flex flex-col gap-2 mt-3.5">
        {options.map((o) => {
          const selected = value === o.id;
          return (
            <button
              key={o.id}
              onClick={() => onChange(o.id)}
              disabled={disabled}
              className={cn(
                'flex justify-between items-center gap-3 px-4 py-3 rounded-[14px] text-left transition-all',
                selected
                  ? 'bg-cream border-[2px] border-ink'
                  : 'bg-card border-[1.5px] border-line hover:border-ink/50',
                disabled && 'opacity-50 cursor-not-allowed'
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-extrabold text-base text-ink whitespace-nowrap">{o.t}</span>
                  {o.tag && (
                    <span className="inline-flex items-center rounded-full bg-cream-deep border border-ink/25 px-2.5 py-0.5 text-xs font-bold text-ink-soft whitespace-nowrap">
                      {o.tag}
                    </span>
                  )}
                </div>
                <div className="text-sm text-muted-foreground mt-1 leading-snug">{o.d}</div>
              </div>
              <div
                className={cn(
                  'w-[22px] h-[22px] rounded-full border-neo flex items-center justify-center text-xs font-extrabold shrink-0',
                  selected ? 'bg-ink text-white' : 'bg-card text-transparent'
                )}
              >
                {selected ? '✓' : ''}
              </div>
            </button>
          );
        })}
      </div>
    </NeoCard>
  );
}
