// src/components/QuizView.tsx
"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Image from 'next/image';
import type { GeneratePirlsQuestionsOutput } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog';
import {
  ArrowLeft,
  ArrowRight,
  XCircle,
  BookOpen,
  CheckCircle,
  CheckSquare,
  RotateCcw,
  LogOut,
  FileText,
  Loader2,
  ZoomIn,
  ZoomOut,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Search,
} from 'lucide-react';
import type { VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import type { Toast } from '@/hooks/use-toast';
import { exportQuizResultsToPDF } from '@/lib/generateQuizResultsPdf';
import { submitQuizAnswer, type StudentAnswerSubmission } from '@/lib/api';
import type { StudentInfo } from '@/app/quiz/page';
import { QuizEndScreen } from '@/components/QuizEndScreen';
import { NeoCard, PIRLS_LEVEL_META, type PirlsLevel } from '@/components/Neo';
import { saveQuizProgress, clearQuizProgress, setQuizAnswering, getOrCreateSubmitId, clearSubmitId } from '@/lib/quizSession';
import { SubmitStatusBox, type SubmitStatus } from '@/components/SubmitStatusBox';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type PirlsQuestion = GeneratePirlsQuestionsOutput['questions'][0];
type ProgressCallback = (progress: number, message: string) => void;

interface QuizViewProps {
  questionsOutput: GeneratePirlsQuestionsOutput;
  imageFiles: File[];
  imageFilesDataURIs?: string[];
  inputText?: string;
  studentInfo?: StudentInfo;
  /** B.16: 從共享連結進入時帶 quizId，交卷會寫進 submissions/{quizId}/students */
  quizId?: string;
  onExitQuiz: () => void;
  /** 學生作答頁：按「退出測驗」先確認，再顯示結束畫面與題目回饋總結（老師預覽不開，維持直接離開） */
  endScreen?: boolean;
  /** 學生作答頁：上次沒寫完、選擇「接著作答」時帶入的進度 */
  initialProgress?: { answers: (number | null)[]; currentIndex: number };
  toast: typeof Toast;
  showFileGenerationProgress: (show: boolean) => void;
  updateFileGenerationProgress: ProgressCallback;
  isGeneratingQuizResultsPdf: boolean;
}

const pirlsLevelDetails: Record<
  PirlsQuestion['pirlsLevel'],
  {
    label: string;
    icon?: React.ElementType;
    badgeVariant: VariantProps<typeof badgeVariants>['variant'];
    borderColorClass: string;
  }
> = {
  'locate & retrieve': { label: '訊息提取與檢索', badgeVariant: 'pirlsLocate', borderColorClass: 'border-blue-500' },
  'make straightforward inferences': { label: '直接推論', badgeVariant: 'pirlsInfer', borderColorClass: 'border-green-500' },
  'interpret & integrate': { label: '詮釋與整合', badgeVariant: 'pirlsInterpret', borderColorClass: 'border-yellow-500' },
  'evaluate & critique': { label: '評估與批判', badgeVariant: 'pirlsEvaluate', borderColorClass: 'border-purple-500' },
};

const optionLabels = ['A', 'B', 'C', 'D'];

interface QuizResultItem {
  questionText: string;
  options: string[];
  userAnswerIndex: number | null;
  correctAnswerIndex: number;
  isCorrect: boolean;
  explanation: string;
  pirlsLevel: PirlsQuestion['pirlsLevel'];
}

type QuizState = 'answering' | 'results' | 'ended';
type ReadingFontSize = 'sm' | 'md' | 'lg';
type ResultFilter = 'all' | 'wrong' | 'correct';

const READING_FONT_CLASS: Record<ReadingFontSize, string> = {
  sm: 'text-base lg:text-[1.05rem] leading-[1.9]',
  md: 'text-[1.0625rem] sm:text-lg lg:text-[1.2rem] leading-[1.95]',
  lg: 'text-xl sm:text-[1.3rem] lg:text-[1.42rem] leading-[2]',
};

const MIN_SCALE = 0.3;
const MAX_SCALE = 4;
const SCALE_STEP = 0.2;

export function QuizView({
  questionsOutput,
  imageFiles,
  imageFilesDataURIs,
  inputText,
  studentInfo,
  quizId,
  onExitQuiz,
  endScreen = false,
  initialProgress,
  toast,
  showFileGenerationProgress,
  updateFileGenerationProgress,
  isGeneratingQuizResultsPdf,
}: QuizViewProps) {
  const questionCount = questionsOutput.questions.length;
  const resumeOk = !!initialProgress && initialProgress.answers.length === questionCount;
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(() =>
    resumeOk ? Math.min(Math.max(initialProgress!.currentIndex, 0), questionCount - 1) : 0
  );
  const [previousQuestionIndex, setPreviousQuestionIndex] = useState<number | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<(number | null)[]>(() =>
    resumeOk ? [...initialProgress!.answers] : Array(questionCount).fill(null)
  );
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [quizState, setQuizState] = useState<QuizState>('answering');
  const [quizResults, setQuizResults] = useState<QuizResultItem[] | null>(null);
  const quizResultsTopRef = useRef<HTMLDivElement>(null);
  const [isSharingPdfInternal, setIsSharingPdfInternal] = useState(false);
  const [isCurrentQuestionAnswered, setIsCurrentQuestionAnswered] = useState(
    () => (resumeOk ? initialProgress!.answers[Math.min(Math.max(initialProgress!.currentIndex, 0), questionCount - 1)] !== null : false)
  );
  const [isExitConfirmOpen, setIsExitConfirmOpen] = useState(false);
  const [endedEarly, setEndedEarly] = useState(false);

  // 閱讀字級、段落編號 & 手機版文章收合狀態
  const [readingFontSize, setReadingFontSize] = useState<ReadingFontSize>('md');
  const [showParagraphNumbers, setShowParagraphNumbers] = useState(true);
  const [isMobilePassageOpen, setIsMobilePassageOpen] = useState(true);
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all');

  // v0.3.9：交卷狀態（送出中／已送到／送不出去），送不出去時讓學生按「再送一次」
  const [submitStatus, setSubmitStatus] = useState<SubmitStatus>('none');
  const pendingSubmissionRef = useRef<StudentAnswerSubmission | null>(null);
  const submitRunRef = useRef(0);

  // 送出中或送不出去時，關頁面前先提醒
  useEffect(() => {
    if (submitStatus !== 'sending' && submitStatus !== 'failed') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [submitStatus]);

  // State for quiz image dialog
  const [isQuizImageDialogOpen, setIsQuizImageDialogOpen] = useState(false);
  const [selectedQuizImageForDialog, setSelectedQuizImageForDialog] = useState<string | null>(null);
  const [dialogQuizImageScale, setDialogQuizImageScale] = useState(1);
  const [quizImageOffset, setQuizImageOffset] = useState({ x: 0, y: 0 });
  const [isQuizImagePanning, setIsQuizImagePanning] = useState(false);
  const panQuizStartRef = useRef({ x: 0, y: 0 });
  const quizImageDisplayAreaRef = useRef<HTMLDivElement>(null);

  const currentQuestion = useMemo(() => {
    return questionsOutput.questions[currentQuestionIndex];
  }, [questionsOutput, currentQuestionIndex]);

  const currentLevelMeta = useMemo(() => {
    if (quizState === 'answering' && currentQuestion) {
      return PIRLS_LEVEL_META[currentQuestion.pirlsLevel as PirlsLevel] ?? null;
    }
    return null;
  }, [currentQuestion, quizState]);

  const answeredCount = useMemo(
    () => selectedAnswers.filter((a) => a !== null).length,
    [selectedAnswers]
  );

  // 將閱讀文本依空行／換行拆成段落，方便顯示「第 1 段、第 2 段…」對照閱讀引導
  const textParagraphs = useMemo(() => {
    if (!inputText) return [];
    return inputText
      .replace(/\r\n/g, '\n')
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
  }, [inputText]);

  // 允許點擊跳轉的最大題號：已答過的題目與下一題最前線
  const maxReachableIndex = useMemo(() => {
    let farthest = 0;
    for (let i = 0; i < selectedAnswers.length; i++) {
      if (selectedAnswers[i] !== null) {
        farthest = Math.min(i + 1, questionCount - 1);
      }
    }
    return Math.max(farthest, currentQuestionIndex);
  }, [selectedAnswers, currentQuestionIndex, questionCount]);

  useEffect(() => {
    if (imageFilesDataURIs && imageFilesDataURIs.length > 0) {
      setImagePreviews(imageFilesDataURIs);
    } else if (imageFiles && imageFiles.length > 0) {
      const generatePreviews = async () => {
        const previews = await Promise.all(
          imageFiles.map((file) => {
            return new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = reject;
              reader.readAsDataURL(file);
            });
          })
        );
        setImagePreviews(previews);
      };
      generatePreviews();
    }
  }, [imageFiles, imageFilesDataURIs]);

  useEffect(() => {
    if (quizState === 'results' && quizResults && quizResultsTopRef.current) {
      const timer = setTimeout(() => {
        quizResultsTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [quizState, quizResults]);

  // 學生作答頁：每答一題、每換一題就把進度存在這台裝置，頁面不小心關掉也能接著作答
  useEffect(() => {
    if (!endScreen || !quizId || !studentInfo || quizState !== 'answering') return;
    if (!selectedAnswers.some((a) => a !== null)) return;
    saveQuizProgress(quizId, { studentInfo, answers: selectedAnswers, currentIndex: currentQuestionIndex });
  }, [endScreen, quizId, studentInfo, quizState, selectedAnswers, currentQuestionIndex]);

  // 學生作答中 → 不跳「有新版本可用」提示（見 VersionUpdateBanner）
  useEffect(() => {
    if (!endScreen) return;
    setQuizAnswering(quizState === 'answering');
    return () => setQuizAnswering(false);
  }, [endScreen, quizState]);

  useEffect(() => {
    if (previousQuestionIndex !== currentQuestionIndex) {
      setPreviousQuestionIndex(currentQuestionIndex);
      setIsCurrentQuestionAnswered(selectedAnswers[currentQuestionIndex] !== null);
    }
  }, [currentQuestionIndex, previousQuestionIndex, selectedAnswers]);

  const handleQuizImageClick = (imageUrl: string) => {
    setSelectedQuizImageForDialog(imageUrl);
    setDialogQuizImageScale(1);
    setQuizImageOffset({ x: 0, y: 0 });
    setIsQuizImagePanning(false);
    setIsQuizImageDialogOpen(true);
  };

  const handleDialogQuizImageWheel = useCallback((event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDialogQuizImageScale((prevScale) => {
      const newScale = event.deltaY < 0 ? prevScale + SCALE_STEP : prevScale - SCALE_STEP;
      const clampedScale = Math.min(Math.max(newScale, MIN_SCALE), MAX_SCALE);
      if (clampedScale === 1) {
        setQuizImageOffset({ x: 0, y: 0 });
      }
      return clampedScale;
    });
  }, []);

  const zoomInQuizDialog = () =>
    setDialogQuizImageScale((s) => {
      const newScale = Math.min(s + SCALE_STEP, MAX_SCALE);
      if (newScale === 1) setQuizImageOffset({ x: 0, y: 0 });
      return newScale;
    });
  const zoomOutQuizDialog = () =>
    setDialogQuizImageScale((s) => {
      const newScale = Math.max(s - SCALE_STEP, MIN_SCALE);
      if (newScale === 1) setQuizImageOffset({ x: 0, y: 0 });
      return newScale;
    });
  const resetQuizZoomDialog = () => {
    setDialogQuizImageScale(1);
    setQuizImageOffset({ x: 0, y: 0 });
  };

  const handleQuizPanStart = (e: React.MouseEvent | React.TouchEvent) => {
    if (dialogQuizImageScale <= 1) return;
    e.preventDefault();

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    panQuizStartRef.current = { x: clientX - quizImageOffset.x, y: clientY - quizImageOffset.y };
    setIsQuizImagePanning(true);
  };

  useEffect(() => {
    const handleGlobalPanMove = (e: MouseEvent | TouchEvent) => {
      if (!isQuizImagePanning) return;
      if ('touches' in e && e.cancelable) e.preventDefault();

      const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
      const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

      setQuizImageOffset({
        x: clientX - panQuizStartRef.current.x,
        y: clientY - panQuizStartRef.current.y,
      });
    };

    const handleGlobalPanEnd = () => {
      setIsQuizImagePanning(false);
    };

    if (isQuizImagePanning) {
      window.addEventListener('mousemove', handleGlobalPanMove);
      window.addEventListener('touchmove', handleGlobalPanMove, { passive: false });
      window.addEventListener('mouseup', handleGlobalPanEnd);
      window.addEventListener('touchend', handleGlobalPanEnd);
      window.addEventListener('mouseleave', handleGlobalPanEnd);
    }

    return () => {
      window.removeEventListener('mousemove', handleGlobalPanMove);
      window.removeEventListener('touchmove', handleGlobalPanMove);
      window.removeEventListener('mouseup', handleGlobalPanEnd);
      window.removeEventListener('touchend', handleGlobalPanEnd);
      window.removeEventListener('mouseleave', handleGlobalPanEnd);
    };
  }, [isQuizImagePanning]);

  const handleOptionChange = (value: string) => {
    if (isCurrentQuestionAnswered) return;
    const answerIndex = parseInt(value, 10);
    setSelectedAnswers((prev) => {
      const newAnswers = [...prev];
      newAnswers[currentQuestionIndex] = answerIndex;
      return newAnswers;
    });
    setIsCurrentQuestionAnswered(true);
  };

  const jumpToQuestion = (targetIndex: number) => {
    if (targetIndex < 0 || targetIndex >= questionCount) return;
    if (targetIndex > maxReachableIndex) return;
    if (targetIndex === currentQuestionIndex) return;
    setPreviousQuestionIndex(currentQuestionIndex);
    setCurrentQuestionIndex(targetIndex);
  };

  const goToNextQuestion = () => {
    if (currentQuestionIndex < questionsOutput.questions.length - 1) {
      setPreviousQuestionIndex(currentQuestionIndex);
      setCurrentQuestionIndex((prev) => prev + 1);
    }
  };

  const goToPreviousQuestion = () => {
    if (currentQuestionIndex > 0) {
      setPreviousQuestionIndex(currentQuestionIndex);
      setCurrentQuestionIndex((prev) => prev - 1);
    }
  };

  const processAndSetResults = (nextState: QuizState = 'results') => {
    const results: QuizResultItem[] = questionsOutput.questions.map((q, idx) => {
      const userAnswerIndex = selectedAnswers[idx];
      return {
        questionText: q.question,
        options: q.options,
        userAnswerIndex,
        correctAnswerIndex: q.correctAnswerIndex,
        isCorrect: userAnswerIndex === q.correctAnswerIndex,
        explanation: q.explanation,
        pirlsLevel: q.pirlsLevel,
      };
    });
    setQuizResults(results);
    setResultFilter('all');
    setQuizState(nextState);

    // B.16: 從共享連結進入且有 studentInfo → 寫一筆 submission，best-effort（失敗不擋學生看結果）
    // 提早結束、一題都沒答時不送，避免老師儀表板多一筆 0 分紀錄
    const answeredTotal = selectedAnswers.filter((a) => a !== null).length;
    if (quizId && studentInfo && answeredTotal > 0) {
      const correctCount = results.filter((r) => r.isCorrect).length;
      const totalCount = results.length;
      const pirlsLevelStats: Record<string, { correct: number; total: number }> = {};
      results.forEach((r) => {
        const stat = pirlsLevelStats[r.pirlsLevel] ?? { correct: 0, total: 0 };
        stat.total += 1;
        if (r.isCorrect) stat.correct += 1;
        pirlsLevelStats[r.pirlsLevel] = stat;
      });
      pendingSubmissionRef.current = {
        quizId,
        studentInfo,
        answers: selectedAnswers,
        correctCount,
        totalCount,
        pirlsLevelStats,
        clientSubmissionId: getOrCreateSubmitId(quizId),
      };
      // 作答進度等送成功才清掉：送不出去時學生重開頁面還能接回來再交一次
      void sendSubmission();
    } else if (quizId) {
      // 已經結束、沒有要送的（一題都沒答或老師預覽）：暫存的進度用不到了，清掉
      clearQuizProgress(quizId);
    }
  };

  /** 交卷：失敗自動重試 3 次（2、5、10 秒後），還是不行就顯示「再送一次」 */
  const sendSubmission = async () => {
    const payload = pendingSubmissionRef.current;
    if (!payload) return;
    const run = ++submitRunRef.current;
    setSubmitStatus('sending');
    const delays = [0, 2000, 5000, 10000];
    for (const delay of delays) {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (run !== submitRunRef.current) return; // 學生按了「再做一次」，這次的送出作廢
      try {
        await submitQuizAnswer(payload);
        if (run !== submitRunRef.current) return;
        setSubmitStatus('sent');
        clearQuizProgress(payload.quizId);
        clearSubmitId(payload.quizId);
        return;
      } catch (err: any) {
        console.warn('submitQuizAnswer failed:', err?.status, err?.message);
        // 測驗已過期或被刪除：重送也沒用
        if (err?.status === 404) {
          if (run === submitRunRef.current) setSubmitStatus('expired');
          return;
        }
      }
    }
    if (run === submitRunRef.current) setSubmitStatus('failed');
  };

  const handleFinishQuiz = () => {
    processAndSetResults();
  };

  const handleRestartQuiz = () => {
    setCurrentQuestionIndex(0);
    setPreviousQuestionIndex(null);
    setSelectedAnswers(Array(questionsOutput.questions.length).fill(null));
    setQuizResults(null);
    setQuizState('answering');
    setIsCurrentQuestionAnswered(false);
    setEndedEarly(false);
    setResultFilter('all');
    // 「再做一次」是新的一份作答：作廢還在送的這次、換一個新的交卷編號
    submitRunRef.current++;
    pendingSubmissionRef.current = null;
    setSubmitStatus('none');
    if (quizId) clearSubmitId(quizId);
  };

  // 作答中按「退出測驗」：學生頁先跳確認視窗；老師預覽維持直接離開
  const handleExitWhileAnswering = () => {
    if (endScreen) setIsExitConfirmOpen(true);
    else onExitQuiz();
  };

  const confirmEarlyExit = () => {
    setIsExitConfirmOpen(false);
    setEndedEarly(true);
    processAndSetResults('ended');
  };

  // 看完結果按「退出測驗」：作答已送出，直接進結束畫面
  const handleExitFromResults = () => {
    if (endScreen) setQuizState('ended');
    else onExitQuiz();
  };

  // 進入結束畫面時回到頁面最上方，讓學生先看到「測驗已結束」
  useEffect(() => {
    if (quizState === 'ended') {
      onExitQuiz();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizState]);

  // 電腦版鍵盤快捷鍵：1-4 / A-D 選選項、Enter / → 下一題（或看結果）、← 上一題
  useEffect(() => {
    if (quizState !== 'answering' || !currentQuestion) return;
    if (isExitConfirmOpen || isQuizImageDialogOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (!isCurrentQuestionAnswered) {
        const optionMap: Record<string, number> = {
          '1': 0, a: 0,
          '2': 1, b: 1,
          '3': 2, c: 2,
          '4': 3, d: 3,
        };
        if (key in optionMap) {
          const idx = optionMap[key];
          if (idx < currentQuestion.options.length) {
            e.preventDefault();
            handleOptionChange(idx.toString());
          }
          return;
        }
      }

      if (e.key === 'ArrowLeft' && currentQuestionIndex > 0) {
        e.preventDefault();
        goToPreviousQuestion();
        return;
      }

      if ((e.key === 'Enter' || e.key === 'ArrowRight') && isCurrentQuestionAnswered) {
        // 若焦點正在某顆按鈕上，讓原生 Enter 點擊行為生效（避免誤觸下一題）
        if (e.key === 'Enter' && target?.tagName === 'BUTTON') return;
        e.preventDefault();
        if (currentQuestionIndex === questionsOutput.questions.length - 1) {
          handleFinishQuiz();
        } else {
          goToNextQuestion();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    quizState,
    currentQuestion,
    currentQuestionIndex,
    isCurrentQuestionAnswered,
    isExitConfirmOpen,
    isQuizImageDialogOpen,
    questionsOutput.questions.length,
  ]);

  const handleShareResultsPdf = async () => {
    if (!quizResults) {
      toast({ title: '錯誤', description: '沒有測驗結果可供分享。', variant: 'destructive' });
      return;
    }
    setIsSharingPdfInternal(true);
    showFileGenerationProgress(true);
    try {
      await exportQuizResultsToPDF(
        quizResults,
        imagePreviews,
        inputText,
        studentInfo,
        toast,
        updateFileGenerationProgress
      );
    } catch (error: any) {
      toast({
        title: '分享結果失敗',
        description: `無法產生結果 PDF: ${error.message || '未知錯誤'}`,
        variant: 'destructive',
      });
      updateFileGenerationProgress(0, `結果 PDF 產生失敗: ${error.message || '未知錯誤'}`);
    } finally {
      setIsSharingPdfInternal(false);
      showFileGenerationProgress(false);
    }
  };

  const currentSelectedValue =
    selectedAnswers[currentQuestionIndex] !== null
      ? selectedAnswers[currentQuestionIndex]?.toString()
      : undefined;

  const getAnimationClass = () => {
    if (previousQuestionIndex === null || previousQuestionIndex === currentQuestionIndex) {
      return 'animate-in fade-in-25 duration-200';
    }
    if (currentQuestionIndex > previousQuestionIndex) {
      return 'animate-in slide-in-from-right-6 fade-in-0 duration-200';
    }
    if (currentQuestionIndex < previousQuestionIndex) {
      return 'animate-in slide-in-from-left-6 fade-in-0 duration-200';
    }
    return '';
  };

  // ===== 結束畫面 =====
  if (quizState === 'ended' && quizResults) {
    return (
      <QuizEndScreen
        results={quizResults}
        levels={pirlsLevelDetails}
        studentInfo={studentInfo}
        quizTitle={questionsOutput.title}
        endedEarly={endedEarly}
        submitStatus={submitStatus}
        onRetrySubmit={() => void sendSubmission()}
        onRestart={handleRestartQuiz}
        onDownloadPdf={handleShareResultsPdf}
        isPdfBusy={isSharingPdfInternal || isGeneratingQuizResultsPdf}
      />
    );
  }

  // ===== 測驗結果畫面（寬版雙欄 Neo 設計）=====
  if (quizState === 'results' && quizResults) {
    const totalQuestions = quizResults.length;
    const totalCorrect = quizResults.filter((r) => r.isCorrect).length;
    const totalUnanswered = quizResults.filter((r) => r.userAnswerIndex === null).length;
    const totalWrong = totalQuestions - totalCorrect - totalUnanswered;
    const overallScore = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

    const pirlsScores: Record<string, { correct: number; total: number; label: string }> = {};
    (Object.keys(pirlsLevelDetails) as Array<PirlsQuestion['pirlsLevel']>).forEach((levelKey) => {
      pirlsScores[levelKey] = {
        correct: 0,
        total: 0,
        label: pirlsLevelDetails[levelKey].label,
      };
    });

    quizResults.forEach((result) => {
      if (pirlsScores[result.pirlsLevel]) {
        pirlsScores[result.pirlsLevel].total++;
        if (result.isCorrect) {
          pirlsScores[result.pirlsLevel].correct++;
        }
      }
    });

    const filteredResults = quizResults
      .map((r, index) => ({ r, index }))
      .filter(({ r }) => {
        if (resultFilter === 'wrong') return !r.isCorrect;
        if (resultFilter === 'correct') return r.isCorrect;
        return true;
      });

    const defaultOpenWrong = quizResults
      .map((r, i) => (r.isCorrect ? null : `result-${i}`))
      .filter((v): v is string => v !== null);

    const scoreBannerEmoji = overallScore >= 90 ? '🏆' : overallScore >= 70 ? '🌟' : overallScore >= 50 ? '👍' : '📚';
    const scoreBannerText =
      overallScore >= 90
        ? '太厲害了，幾乎滿分！'
        : overallScore >= 70
          ? '表現很棒，繼續保持！'
          : overallScore >= 50
            ? '不錯喔，再把錯題看一次！'
            : '一起對照閱讀引導再練習一次！';

    return (
      <div
        ref={quizResultsTopRef}
        className="w-full space-y-5 lg:space-y-6 animate-in fade-in-50 slide-in-from-bottom-6 duration-500"
      >
        {/* 頂部成績總覽 Hero 卡 */}
        <NeoCard className="p-5 sm:p-7 lg:p-9 bg-lemon/80 relative overflow-hidden">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="flex flex-col sm:flex-row items-center gap-5 sm:gap-7 text-center sm:text-left">
              {/* 成績甜甜圈 */}
              <div
                className="relative w-32 h-32 sm:w-36 sm:h-36 lg:w-40 lg:h-40 shrink-0 rounded-full border-neo shadow-neo-sm"
                style={{ background: `conic-gradient(#5E9968 ${overallScore * 3.6}deg, #E5DBC8 0deg)` }}
                role="img"
                aria-label={`答對率 ${overallScore}%`}
              >
                <div className="absolute inset-3 rounded-full bg-cream border-neo flex flex-col items-center justify-center text-ink">
                  <span className="text-3xl sm:text-4xl font-extrabold tabular-nums">{overallScore}%</span>
                  <span className="text-xs sm:text-sm font-bold text-ink-soft">答對率</span>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-cream border-neo px-3.5 py-1 text-sm font-extrabold shadow-neo-sm">
                  <CheckSquare className="h-4 w-4 text-sage-deep" />
                  測驗完成成績單
                </div>
                <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-ink flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                  <span aria-hidden>{scoreBannerEmoji}</span>
                  <span>{scoreBannerText}</span>
                </h2>
                <p className="text-base sm:text-lg font-bold text-ink-soft">
                  總共 <b className="text-ink tabular-nums">{totalQuestions}</b> 題，答對{' '}
                  <b className="text-sage-deep tabular-nums">{totalCorrect}</b> 題
                  {totalWrong > 0 && (
                    <>
                      ，答錯 <b className="text-destructive tabular-nums">{totalWrong}</b> 題
                    </>
                  )}
                  {totalUnanswered > 0 && (
                    <>
                      ，未作答 <b className="text-ink tabular-nums">{totalUnanswered}</b> 題
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* 操作按鈕列 */}
            <div className="flex flex-wrap gap-2.5 justify-center lg:justify-end shrink-0">
              <Button
                variant="outline"
                onClick={handleShareResultsPdf}
                disabled={isSharingPdfInternal || isGeneratingQuizResultsPdf}
                className="h-12 px-5 text-base font-extrabold border-neo rounded-full bg-card hover:bg-cream shadow-neo-sm neo-press"
              >
                {isSharingPdfInternal || isGeneratingQuizResultsPdf ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    PDF 準備中…
                  </>
                ) : (
                  <>
                    <FileText className="mr-2 h-4 w-4" />
                    下載成績單 (PDF)
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                onClick={handleRestartQuiz}
                disabled={isSharingPdfInternal || isGeneratingQuizResultsPdf}
                className="h-12 px-5 text-base font-extrabold border-neo rounded-full bg-peach/80 hover:bg-peach text-ink shadow-neo-sm neo-press"
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                重新測驗
              </Button>
              <Button
                onClick={handleExitFromResults}
                disabled={isSharingPdfInternal || isGeneratingQuizResultsPdf}
                className="h-12 px-5 text-base font-extrabold border-neo rounded-full bg-coral hover:bg-coral text-white shadow-neo-sm neo-press"
              >
                <LogOut className="mr-2 h-4 w-4" />
                {endScreen ? '完成並看總結' : '退出測驗'}
              </Button>
            </div>
          </div>

          {endScreen && submitStatus !== 'none' && (
            <div className="mt-5">
              <SubmitStatusBox status={submitStatus} onRetry={() => void sendSubmission()} />
            </div>
          )}
        </NeoCard>

        {/* 雙欄詳細報告：左欄統計＋四層次，右欄逐題詳解 */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.25fr)] gap-5 xl:gap-7 items-start">
          {/* 左欄 */}
          <div className="space-y-5 lg:sticky lg:top-4 lg:max-h-[calc(100vh-7.5rem)] lg:overflow-y-auto overscroll-contain min-w-0 pb-1">
            {/* 三格快速計數 */}
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-[20px] border-neo bg-sage/55 p-4 shadow-neo-sm">
                <div className="text-sm font-bold text-ink">✅ 答對</div>
                <div className="text-2xl sm:text-3xl font-extrabold text-ink tabular-nums mt-1">{totalCorrect}</div>
              </div>
              <div className="rounded-[20px] border-neo bg-peach/65 p-4 shadow-neo-sm">
                <div className="text-sm font-bold text-ink">❌ 答錯</div>
                <div className="text-2xl sm:text-3xl font-extrabold text-ink tabular-nums mt-1">{totalWrong}</div>
              </div>
              <div className="rounded-[20px] border-neo bg-cream-deep p-4 shadow-neo-sm">
                <div className="text-sm font-bold text-ink">⬜ 未作答</div>
                <div className="text-2xl sm:text-3xl font-extrabold text-ink tabular-nums mt-1">{totalUnanswered}</div>
              </div>
            </div>

            {/* 各 PIRLS 層次得分 */}
            <NeoCard className="p-5 sm:p-6 space-y-5">
              <h3 className="text-xl lg:text-2xl font-extrabold text-ink flex items-center gap-2">
                <span>🎯</span> 各 PIRLS 層次得分
              </h3>
              <div className="space-y-4">
                {Object.entries(pirlsScores).map(([level, score]) => {
                  if (score.total === 0 && !questionsOutput.questions.some((q) => q.pirlsLevel === level)) return null;
                  const percentage = score.total > 0 ? Math.round((score.correct / score.total) * 100) : 0;
                  const levelInfo = pirlsLevelDetails[level as PirlsQuestion['pirlsLevel']];
                  if (!levelInfo) return null;
                  const meta = PIRLS_LEVEL_META[level as PirlsLevel];
                  return (
                    <div key={level} className="space-y-1.5">
                      <div className="flex justify-between items-center gap-2">
                        <Badge variant={levelInfo.badgeVariant} className="text-sm px-3 py-1">
                          {meta && <span className="mr-1">{meta.emoji}</span>}
                          {score.label}
                        </Badge>
                        <span className="text-base font-extrabold text-ink tabular-nums">
                          {score.correct} / {score.total} 題（{percentage}%）
                        </span>
                      </div>
                      <div className="h-3.5 rounded-full border-neo bg-cream overflow-hidden">
                        <div
                          className="h-full bg-sage-deep transition-[width] duration-700"
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </NeoCard>
          </div>

          {/* 右欄：逐題詳解 */}
          <NeoCard className="p-5 sm:p-7 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <h3 className="text-xl lg:text-2xl font-extrabold text-ink">📋 題目詳解與閱讀引導</h3>
                <p className="text-sm sm:text-base text-muted-foreground mt-0.5">
                  答錯的題目已經先幫你展開，可以點每一題查看引導！
                </p>
              </div>
              {/* 篩選膠囊 */}
              <div className="inline-flex bg-cream border-neo rounded-full p-1 gap-1">
                {([
                  { id: 'all', label: `全部 (${totalQuestions})` },
                  { id: 'wrong', label: `需加強 (${totalWrong + totalUnanswered})` },
                  { id: 'correct', label: `答對 (${totalCorrect})` },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setResultFilter(tab.id)}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap',
                      resultFilter === tab.id ? 'bg-ink text-cream' : 'text-ink hover:bg-cream-deep'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredResults.length === 0 ? (
              <div className="rounded-[18px] border-neo bg-cream p-8 text-center text-base font-bold text-ink-soft">
                這個分類裡沒有題目喔！
              </div>
            ) : (
              <Accordion type="multiple" defaultValue={defaultOpenWrong} className="w-full space-y-3">
                {filteredResults.map(({ r: result, index }) => (
                  <AccordionItem
                    value={`result-${index}`}
                    key={`result-${index}`}
                    className={cn(
                      'rounded-[18px] border-neo overflow-hidden shadow-neo-sm',
                      result.isCorrect ? 'bg-sage/20' : 'bg-peach/25'
                    )}
                  >
                    <AccordionTrigger className="px-4 sm:px-5 py-4 text-left hover:no-underline group">
                      <div className="flex items-start gap-3 w-full pr-2">
                        <span
                          className={cn(
                            'shrink-0 inline-flex items-center gap-1 rounded-full border-neo px-2.5 py-0.5 text-sm font-extrabold mt-0.5',
                            result.isCorrect ? 'bg-sage text-ink' : 'bg-rose text-ink'
                          )}
                        >
                          {result.isCorrect ? (
                            <CheckCircle className="h-4 w-4 text-sage-deep" />
                          ) : (
                            <XCircle className="h-4 w-4 text-destructive" />
                          )}
                          第 {index + 1} 題
                        </span>
                        <span className="flex-1 text-base lg:text-lg font-bold text-ink leading-snug group-hover:text-ink-soft">
                          {result.questionText}
                        </span>
                      </div>
                    </AccordionTrigger>
                    <AccordionContent className="px-4 sm:px-5 pb-5 pt-1 space-y-3 text-base">
                      <p>
                        <strong className="text-ink">你的答案：</strong>
                        <span
                          className={cn(
                            result.userAnswerIndex === null || result.isCorrect
                              ? 'text-ink font-semibold'
                              : 'text-destructive line-through font-semibold'
                          )}
                        >
                          {result.userAnswerIndex !== null ? (
                            `${optionLabels[result.userAnswerIndex]}. ${result.options[result.userAnswerIndex]}`
                          ) : (
                            <span className="text-muted-foreground italic">未作答</span>
                          )}
                        </span>
                      </p>
                      {!result.isCorrect && (
                        <p>
                          <strong className="text-ink">正確答案：</strong>
                          <span className="text-sage-deep font-extrabold">
                            {optionLabels[result.correctAnswerIndex]}. {result.options[result.correctAnswerIndex]}
                          </span>
                        </p>
                      )}
                      {result.explanation && (
                        <div className="rounded-[14px] border border-dashed border-ink/40 bg-cream p-4">
                          <p className="font-extrabold text-sm sm:text-base text-ink mb-1.5 flex items-center gap-1.5">
                            <Sparkles className="h-4 w-4 text-coral" />
                            閱讀引導
                          </p>
                          <p className="text-base leading-[1.8] text-ink-soft whitespace-pre-wrap">
                            {result.explanation}
                          </p>
                        </div>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            )}
          </NeoCard>
        </div>
      </div>
    );
  }

  if (quizState === 'answering' && !currentQuestion) {
    return (
      <Card className="w-full border-neo shadow-neo-lg rounded-[24px] flex items-center justify-center p-10">
        <CardContent className="text-lg font-bold">載入題目中…</CardContent>
      </Card>
    );
  }

  // ===== 主作答工作台（電腦左右雙欄閱讀＋作答／手機單欄順暢作答）=====
  if (quizState === 'answering' && currentQuestion) {
    const hasImages = imagePreviews.length > 0;
    const hasText = Boolean(inputText && inputText.trim().length > 0);
    const hasPassage = hasImages || hasText;
    const isAnswerCorrect = selectedAnswers[currentQuestionIndex] === currentQuestion.correctAnswerIndex;
    const progressPct = questionCount > 0 ? Math.round((answeredCount / questionCount) * 100) : 0;

    return (
      <Dialog
        open={isQuizImageDialogOpen}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setSelectedQuizImageForDialog(null);
            setDialogQuizImageScale(1);
            setQuizImageOffset({ x: 0, y: 0 });
            setIsQuizImagePanning(false);
          }
          setIsQuizImageDialogOpen(isOpen);
        }}
      >
        <div className="w-full space-y-3.5 lg:space-y-4 animate-in fade-in-25 duration-300">
          {/* ===== 頂部進度與題號導覽列 ===== */}
          <NeoCard shadow="md" className="px-4 sm:px-6 py-2.5 sm:py-3 bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2.5 lg:gap-4">
              {/* 進度標籤 */}
              <div className="inline-flex items-center gap-2 shrink-0 order-1">
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-lemon border-neo font-extrabold text-sm">
                  <BookOpen className="h-4 w-4 text-ink" />
                </span>
                <span className="text-sm sm:text-base lg:text-lg font-extrabold text-ink tabular-nums whitespace-nowrap">
                  第 {currentQuestionIndex + 1} / {questionCount} 題
                </span>
                <span className="hidden sm:inline-flex items-center rounded-full bg-cream border border-line px-2.5 py-0.5 text-sm font-bold text-ink-soft tabular-nums whitespace-nowrap">
                  已完成 {answeredCount}/{questionCount}
                </span>
              </div>

              {/* 退出測驗按鈕（手機與進度標籤同列；桌機靠右） */}
              <Button
                variant="outline"
                size="sm"
                onClick={handleExitWhileAnswering}
                className="shrink-0 order-2 lg:order-3 h-9 sm:h-10 px-3.5 sm:px-4 text-sm sm:text-base font-extrabold border-neo rounded-full bg-cream hover:bg-rose/30 text-ink shadow-neo-sm neo-press"
              >
                <LogOut className="mr-1.5 h-4 w-4" />
                退出測驗
              </Button>

              {/* 題號導覽圓點（手機獨佔滿寬一列不裁切；桌機排在中間） */}
              <div
                className="order-3 lg:order-2 w-full lg:w-auto lg:flex-1 flex items-center gap-1.5 overflow-x-auto py-0.5"
                role="navigation"
                aria-label="題目進度導覽"
              >
                {questionsOutput.questions.map((q, idx) => {
                  const ans = selectedAnswers[idx];
                  const isCurrent = idx === currentQuestionIndex;
                  const isAnswered = ans !== null;
                  const isRight = isAnswered && ans === q.correctAnswerIndex;
                  const canJump = idx <= maxReachableIndex;

                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => jumpToQuestion(idx)}
                      disabled={!canJump}
                      aria-label={`第 ${idx + 1} 題${isCurrent ? '（目前作答中）' : isAnswered ? (isRight ? '（已答對）' : '（已作答）') : '（尚未作答）'}`}
                      className={cn(
                        'shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-full border-neo font-extrabold text-sm tabular-nums transition-all flex items-center justify-center',
                        isCurrent && 'bg-ink text-cream scale-105 shadow-neo-sm ring-2 ring-coral ring-offset-1',
                        !isCurrent && isAnswered && isRight && 'bg-sage text-ink hover:-translate-y-0.5',
                        !isCurrent && isAnswered && !isRight && 'bg-rose/80 text-ink hover:-translate-y-0.5',
                        !isCurrent && !isAnswered && canJump && 'bg-lemon text-ink hover:-translate-y-0.5',
                        !isCurrent && !canJump && 'bg-cream text-muted-foreground opacity-55 cursor-not-allowed'
                      )}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 進度條 */}
            <div className="mt-2 h-2 w-full rounded-full border-neo bg-cream overflow-hidden">
              <div
                className="h-full bg-sage-deep transition-[width] duration-300"
                style={{ width: `${Math.max(progressPct, Math.round(((currentQuestionIndex + 1) / questionCount) * 100 * 0.25))}%` }}
              />
            </div>
          </NeoCard>

          {/* ===== 主內容區：有文本時桌機左右雙欄；無文本時寬版居中 ===== */}
          <div
            className={cn(
              hasPassage
                ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] gap-4 lg:gap-5 xl:gap-7 items-start'
                : 'max-w-4xl mx-auto'
            )}
          >
            {/* ===== 左欄：閱讀文本面板（桌機 sticky 固定對照、字體可調）===== */}
            {hasPassage && (
              <NeoCard
                className={cn(
                  'min-w-0 overflow-hidden flex flex-col bg-card',
                  'lg:sticky lg:top-3 lg:max-h-[calc(100vh-10.5rem)]'
                )}
              >
                {/* 閱讀區頂欄 */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 bg-cream-deep/85 border-b-[1.5px] border-ink shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-sky border-neo text-base shrink-0">
                      📖
                    </span>
                    <h2 className="text-base sm:text-lg lg:text-xl font-extrabold text-ink truncate">
                      閱讀文本
                    </h2>
                    {hasImages && (
                      <span className="inline-flex items-center rounded-full bg-card border-neo px-2.5 py-0.5 text-xs sm:text-sm font-bold text-ink-soft">
                        共 {imagePreviews.length} 張 · 點圖放大
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {/* 段落編號開關（文章有 2 段以上才顯示，方便對照閱讀引導的「第 X 段」） */}
                    {hasText && !hasImages && textParagraphs.length >= 2 && (
                      <button
                        type="button"
                        onClick={() => setShowParagraphNumbers((v) => !v)}
                        aria-pressed={showParagraphNumbers}
                        title="開啟或關閉段落編號，方便對照閱讀引導找第幾段"
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full border-neo px-3 py-1 text-xs sm:text-sm font-extrabold shadow-neo-sm transition-colors whitespace-nowrap shrink-0',
                          showParagraphNumbers ? 'bg-lemon text-ink' : 'bg-card text-ink-soft hover:bg-cream'
                        )}
                      >
                        <span>¶</span>
                        <span>段號 {showParagraphNumbers ? '開' : '關'}</span>
                      </button>
                    )}

                    {/* 文字大小調整鈕 */}
                    {hasText && !hasImages && (
                      <div
                        className="inline-flex items-center bg-card border-neo rounded-full p-0.5 shadow-neo-sm"
                        role="group"
                        aria-label="調整文章字體大小"
                      >
                        {([
                          { id: 'sm', label: 'A-' },
                          { id: 'md', label: '標準' },
                          { id: 'lg', label: 'A+' },
                        ] as const).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setReadingFontSize(opt.id)}
                            className={cn(
                              'px-2.5 py-1 rounded-full text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap',
                              readingFontSize === opt.id
                                ? 'bg-ink text-cream'
                                : 'text-ink hover:bg-cream'
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* 手機版收合／展開閱讀區按鈕 */}
                    <button
                      type="button"
                      onClick={() => setIsMobilePassageOpen((v) => !v)}
                      className="lg:hidden inline-flex items-center gap-1 rounded-full bg-card border-neo px-3 py-1 text-xs sm:text-sm font-extrabold text-ink shadow-neo-sm whitespace-nowrap shrink-0"
                    >
                      {isMobilePassageOpen ? (
                        <>
                          收合 <ChevronUp className="h-4 w-4" />
                        </>
                      ) : (
                        <>
                          展開文章 <ChevronDown className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* 閱讀區正文（桌機獨立捲動；手機可收合） */}
                <div
                  className={cn(
                    'overflow-y-auto overscroll-contain p-4 sm:p-6 lg:p-7 flex-1',
                    isMobilePassageOpen ? 'max-h-[42vh] lg:max-h-none' : 'hidden lg:block'
                  )}
                >
                  {hasImages ? (
                    <div className="space-y-5">
                      {imagePreviews.map((src, index) => (
                        <DialogTrigger asChild key={index}>
                          <div
                            className="group relative cursor-pointer rounded-[18px] border-neo bg-cream/60 p-2 shadow-neo-sm hover:shadow-neo transition-all overflow-hidden"
                            onClick={() => handleQuizImageClick(src)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleQuizImageClick(src);
                              }
                            }}
                            tabIndex={0}
                            role="button"
                            aria-label={`放大檢視閱讀圖片 ${index + 1}`}
                          >
                            <div className="flex items-center justify-between mb-2 px-1">
                              <span className="inline-flex items-center rounded-full bg-lemon border-neo px-2.5 py-0.5 text-xs font-extrabold text-ink">
                                第 {index + 1} / {imagePreviews.length} 張
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-full bg-card border-neo px-2.5 py-0.5 text-xs font-bold text-ink group-hover:bg-sky/50 transition-colors">
                                <Search className="h-3.5 w-3.5" />
                                點擊放大檢視
                              </span>
                            </div>
                            <Image
                              src={src}
                              alt={`閱讀圖片 ${index + 1}`}
                              width={1200}
                              height={900}
                              className="w-full h-auto rounded-xl object-contain"
                              data-ai-hint="document scan"
                            />
                          </div>
                        </DialogTrigger>
                      ))}
                    </div>
                  ) : hasText ? (
                    <article className={cn('text-ink font-medium', READING_FONT_CLASS[readingFontSize])}>
                      {textParagraphs.length >= 2 && showParagraphNumbers ? (
                        <div className="space-y-4">
                          {textParagraphs.map((para, pIdx) => (
                            <div
                              key={pIdx}
                              className="group flex items-start gap-3 rounded-[16px] px-2.5 py-1.5 -mx-2.5 hover:bg-cream/80 transition-colors"
                            >
                              <span
                                className="shrink-0 mt-1.5 inline-flex items-center justify-center min-w-[2.1rem] h-7 px-1.5 rounded-lg bg-lemon/80 border border-ink/80 text-xs sm:text-sm font-extrabold text-ink tabular-nums shadow-[0_2px_0_#3D2E1E]"
                                aria-label={`第 ${pIdx + 1} 段`}
                              >
                                {pIdx + 1}
                              </span>
                              <p className="flex-1 m-0">{para}</p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="whitespace-pre-wrap">{inputText}</div>
                      )}
                    </article>
                  ) : null}
                </div>
              </NeoCard>
            )}

            {/* ===== 右欄：作答互動區 ===== */}
            <NeoCard className="p-4 sm:p-6 lg:p-6 xl:p-7 bg-card min-w-0">
              <div key={currentQuestionIndex} className={cn(getAnimationClass())}>
                {/* 題號＋PIRLS 層次膠囊 */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3.5 lg:mb-4">
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        'w-11 h-11 rounded-2xl border-neo flex items-center justify-center font-mono font-extrabold text-base sm:text-lg shadow-neo-sm shrink-0 tabular-nums',
                        currentLevelMeta?.bg ?? 'bg-lemon'
                      )}
                    >
                      Q{currentQuestionIndex + 1}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-muted-foreground leading-tight">目前題目</p>
                      <h3 className="text-lg sm:text-xl font-extrabold text-ink leading-tight tabular-nums">
                        第 {currentQuestionIndex + 1} 題 <span className="text-muted-foreground font-bold">/ 共 {questionCount} 題</span>
                      </h3>
                    </div>
                  </div>

                  {currentLevelMeta && (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border-neo px-3.5 py-1 text-sm sm:text-base font-extrabold text-ink shadow-neo-sm',
                        currentLevelMeta.bg
                      )}
                    >
                      <span aria-hidden>{currentLevelMeta.emoji}</span>
                      <span>{pirlsLevelDetails[currentQuestion.pirlsLevel]?.label ?? currentLevelMeta.label}</span>
                    </span>
                  )}
                </div>

                {/* 題幹大卡片 */}
                <div className="rounded-[18px] border-neo bg-cream p-4 sm:p-5 lg:p-5 shadow-neo-sm mb-4">
                  <p className="text-lg sm:text-xl lg:text-[1.35rem] xl:text-[1.45rem] font-extrabold leading-[1.5] text-ink">
                    {currentQuestion.question}
                  </p>
                </div>

                {/* A / B / C / D 大選項卡片 */}
                <RadioGroup
                  value={currentSelectedValue}
                  onValueChange={handleOptionChange}
                  className="gap-2.5 lg:gap-3"
                  disabled={isCurrentQuestionAnswered}
                >
                  {currentQuestion.options.map((option, index) => {
                    const isSelected = selectedAnswers[currentQuestionIndex] === index;
                    const isCorrect = index === currentQuestion.correctAnswerIndex;
                    const isWrongSelected = isCurrentQuestionAnswered && isSelected && !isCorrect;
                    const isRightRevealed = isCurrentQuestionAnswered && isCorrect;
                    const isDimmed = isCurrentQuestionAnswered && !isSelected && !isCorrect;

                    return (
                      <div
                        key={index}
                        onClick={() => handleOptionChange(index.toString())}
                        className={cn(
                          'group flex items-center gap-3.5 p-3.5 sm:p-4 rounded-[16px] border-neo transition-all duration-150',
                          !isCurrentQuestionAnswered &&
                            'bg-card shadow-neo-sm cursor-pointer hover:bg-cream hover:-translate-y-0.5 hover:shadow-neo active:translate-y-0.5 active:shadow-none',
                          isCurrentQuestionAnswered && 'cursor-default',
                          isRightRevealed && 'bg-sage/35 border-[2px] border-sage-deep shadow-neo-sm',
                          isWrongSelected && 'bg-rose/35 border-[2px] border-destructive shadow-neo-sm',
                          isDimmed && 'bg-cream/40 opacity-65'
                        )}
                      >
                        <RadioGroupItem
                          value={index.toString()}
                          id={`q${currentQuestionIndex}-opt${index}`}
                          disabled={isCurrentQuestionAnswered}
                          className="sr-only"
                        />
                        {/* 大字母徽章 */}
                        <div
                          className={cn(
                            'shrink-0 w-9 h-9 sm:w-10 sm:h-10 rounded-xl border-neo flex items-center justify-center font-extrabold text-base sm:text-lg transition-colors',
                            !isCurrentQuestionAnswered && 'bg-cream text-ink group-hover:bg-lemon',
                            isRightRevealed && 'bg-sage-deep text-white',
                            isWrongSelected && 'bg-destructive text-white',
                            isDimmed && 'bg-card text-muted-foreground'
                          )}
                        >
                          {isRightRevealed ? '✓' : isWrongSelected ? '✗' : optionLabels[index]}
                        </div>

                        <Label
                          htmlFor={`q${currentQuestionIndex}-opt${index}`}
                          className={cn(
                            'flex-1 text-base sm:text-lg lg:text-[1.125rem] leading-[1.5] font-semibold text-ink',
                            isCurrentQuestionAnswered ? 'cursor-default' : 'cursor-pointer'
                          )}
                        >
                          {option}
                        </Label>

                        {isRightRevealed && <CheckCircle className="h-6 w-6 text-sage-deep shrink-0" />}
                        {isWrongSelected && <XCircle className="h-6 w-6 text-destructive shrink-0" />}
                      </div>
                    );
                  })}
                </RadioGroup>

                {/* 答完立即顯示：回饋＋閱讀引導 */}
                {isCurrentQuestionAnswered && (
                  <div
                    className={cn(
                      'mt-4 rounded-[18px] border-neo p-4 sm:p-5 shadow-neo-sm animate-in fade-in slide-in-from-bottom-2 duration-300 space-y-2.5',
                      isAnswerCorrect ? 'bg-sage/30' : 'bg-peach/35'
                    )}
                    role="status"
                    aria-live="polite"
                  >
                    <p className={cn('font-extrabold text-lg sm:text-xl flex items-center gap-2', isAnswerCorrect ? 'text-sage-deep' : 'text-destructive')}>
                      <span>{isAnswerCorrect ? '🎉' : '💡'}</span>
                      <span>
                        {isAnswerCorrect
                          ? '太棒了，答對囉！'
                          : `再試著回文章看看！正確答案是 ${optionLabels[currentQuestion.correctAnswerIndex]}`}
                      </span>
                    </p>
                    {currentQuestion.explanation && (
                      <div className="rounded-[14px] bg-cream/95 border border-dashed border-ink/40 p-3.5 space-y-1">
                        <p className="font-extrabold text-sm sm:text-base text-ink flex items-center gap-1.5">
                          <Sparkles className="h-4 w-4 text-coral" />閱讀引導：
                        </p>
                        <p className="text-base leading-[1.75] text-ink-soft whitespace-pre-wrap">
                          {currentQuestion.explanation}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 底部切換按鈕列 */}
              <div className="mt-5 pt-4 border-t-[1.5px] border-line flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <Button
                  variant="outline"
                  onClick={goToPreviousQuestion}
                  disabled={currentQuestionIndex === 0}
                  className="h-12 sm:h-14 px-6 text-base sm:text-lg font-extrabold border-neo rounded-full bg-cream hover:bg-cream-deep shadow-neo-sm neo-press"
                >
                  <ArrowLeft className="mr-2 h-5 w-5" />
                  上一題
                </Button>

                {!isCurrentQuestionAnswered ? (
                  <p className="text-center text-sm sm:text-base font-bold text-muted-foreground py-1">
                    👆 請點選上方一個選項作答
                  </p>
                ) : currentQuestionIndex === questionsOutput.questions.length - 1 ? (
                  <Button
                    onClick={handleFinishQuiz}
                    className="h-12 sm:h-14 px-8 text-lg sm:text-xl font-extrabold border-neo rounded-full bg-sage-deep hover:bg-sage-deep/90 text-white shadow-neo neo-press hover:-translate-y-0.5 hover:shadow-neo-lg transition-all"
                  >
                    <CheckSquare className="mr-2 h-5 w-5" />
                    查看測驗結果
                  </Button>
                ) : (
                  <Button
                    onClick={goToNextQuestion}
                    className="h-12 sm:h-14 px-8 text-lg sm:text-xl font-extrabold border-neo rounded-full bg-coral hover:bg-coral text-white shadow-neo neo-press hover:-translate-y-0.5 hover:shadow-neo-lg transition-all"
                  >
                    下一題
                    <ArrowRight className="ml-2 h-5 w-5" />
                  </Button>
                )}
              </div>

              {/* 桌機鍵盤快捷鍵小提示（手機隱藏） */}
              <div className="hidden lg:flex items-center justify-center gap-4 mt-3.5 pt-2 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  ⌨️ 快捷鍵：
                  <kbd className="rounded-md border border-ink/40 bg-cream px-1.5 py-0.5 font-mono text-xs font-bold text-ink">A–D</kbd>
                  或
                  <kbd className="rounded-md border border-ink/40 bg-cream px-1.5 py-0.5 font-mono text-xs font-bold text-ink">1–4</kbd>
                  作答
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <kbd className="rounded-md border border-ink/40 bg-cream px-1.5 py-0.5 font-mono text-xs font-bold text-ink">Enter</kbd>
                  /
                  <kbd className="rounded-md border border-ink/40 bg-cream px-1.5 py-0.5 font-mono text-xs font-bold text-ink">→</kbd>
                  下一題
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <kbd className="rounded-md border border-ink/40 bg-cream px-1.5 py-0.5 font-mono text-xs font-bold text-ink">←</kbd>
                  上一題
                </span>
              </div>
            </NeoCard>
          </div>
        </div>

        {/* 圖片放大檢視彈窗 */}
        <DialogContent className="w-[calc(100vw-2rem)] max-w-none sm:w-auto sm:max-w-3xl md:max-w-4xl lg:max-w-6xl p-3 bg-background/95 backdrop-blur-sm rounded-2xl border-neo shadow-neo-xl">
          <DialogHeader className="sr-only">
            <DialogTitle>放大的閱讀圖片</DialogTitle>
            <DialogDescription>詳細檢視閱讀文本圖片內容，可使用按鈕或滑鼠滾輪進行縮放，以及拖曳平移圖片。</DialogDescription>
          </DialogHeader>
          {selectedQuizImageForDialog && (
            <div
              ref={quizImageDisplayAreaRef}
              className="relative w-full h-full flex justify-center items-center overflow-hidden"
              onWheel={handleDialogQuizImageWheel}
            >
              <Image
                src={selectedQuizImageForDialog}
                alt="放大的閱讀圖片"
                width={1400}
                height={1000}
                style={{
                  width: 'auto',
                  height: 'auto',
                  maxWidth: '100%',
                  maxHeight: 'calc(85vh - 2rem - 48px)',
                  objectFit: 'contain',
                  transform: `scale(${dialogQuizImageScale}) translate(${quizImageOffset.x}px, ${quizImageOffset.y}px)`,
                  cursor: isQuizImagePanning ? 'grabbing' : dialogQuizImageScale > 1 ? 'grab' : 'default',
                  transition: isQuizImagePanning ? 'none' : 'transform 0.1s ease-out',
                  userSelect: 'none',
                  touchAction: dialogQuizImageScale > 1 ? 'none' : 'auto',
                }}
                className="rounded-xl shadow-xl"
                data-ai-hint="document scan enlarged"
                onMouseDown={handleQuizPanStart}
                onTouchStart={handleQuizPanStart}
                draggable="false"
              />
            </div>
          )}
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 p-2 bg-card/95 border-neo rounded-full shadow-neo">
            <Button variant="outline" size="icon" onClick={zoomOutQuizDialog} aria-label="縮小" className="rounded-full border-neo">
              <ZoomOut className="h-5 w-5" />
            </Button>
            <Button variant="outline" size="icon" onClick={resetQuizZoomDialog} aria-label="重設縮放" className="rounded-full border-neo">
              <RotateCcw className="h-5 w-5" />
            </Button>
            <Button variant="outline" size="icon" onClick={zoomInQuizDialog} aria-label="放大" className="rounded-full border-neo">
              <ZoomIn className="h-5 w-5" />
            </Button>
          </div>
        </DialogContent>

        {/* 提早退出確認彈窗 */}
        <AlertDialog open={isExitConfirmOpen} onOpenChange={setIsExitConfirmOpen}>
          <AlertDialogContent className="border-neo rounded-[24px] shadow-neo-lg max-w-lg p-6 sm:p-7">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-2xl font-extrabold">🏁 確定要結束測驗嗎？</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2.5 text-base sm:text-lg text-ink pt-2">
                  <p>
                    你已經作答 <b className="tabular-nums">{answeredCount}</b> / {questionCount} 題。
                  </p>
                  {answeredCount < questionCount && (
                    <p>
                      還有 <b className="tabular-nums">{questionCount - answeredCount}</b> 題沒作答，結束後就不能再回來作答，沒作答的題目會算答錯。
                    </p>
                  )}
                  <p className="text-muted-foreground text-sm sm:text-base">結束後會看到你的成績和每一題的回饋。</p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2.5 mt-2">
              <AlertDialogCancel className="h-12 px-6 text-base font-bold border-neo rounded-full">
                繼續作答
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={confirmEarlyExit}
                className="h-12 px-6 text-base font-extrabold border-neo rounded-full bg-coral hover:bg-coral text-white shadow-neo-sm"
              >
                結束測驗，看回饋
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Dialog>
    );
  }

  return (
    <Card className="w-full border-neo shadow-neo-lg rounded-[24px] flex items-center justify-center p-10">
      <CardContent className="text-lg font-bold">載入中或狀態錯誤…</CardContent>
    </Card>
  );
}
