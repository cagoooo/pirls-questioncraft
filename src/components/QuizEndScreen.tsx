// src/components/QuizEndScreen.tsx
// 學生按「退出測驗」後的結束畫面：清楚告訴學生「測驗已經結束」，並給一份題目回饋總結。
"use client";

import { SubmitStatusBox, type SubmitStatus } from '@/components/SubmitStatusBox';
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, badgeVariants } from '@/components/ui/badge';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { CheckCircle, XCircle, MinusCircle, RotateCcw, FileText, Loader2, Sparkles, Lightbulb, ThumbsUp } from 'lucide-react';
import type { VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import type { StudentInfo } from '@/app/quiz/page';
import { PIRLS_LEVEL_META, type PirlsLevel } from '@/components/Neo';

export interface EndScreenResultItem {
  questionText: string;
  options: string[];
  userAnswerIndex: number | null;
  correctAnswerIndex: number;
  isCorrect: boolean;
  explanation: string;
  pirlsLevel: string;
}

export interface EndScreenLevelInfo {
  label: string;
  badgeVariant: VariantProps<typeof badgeVariants>['variant'];
}

interface QuizEndScreenProps {
  results: EndScreenResultItem[];
  levels: Record<string, EndScreenLevelInfo>;
  studentInfo?: StudentInfo;
  quizTitle?: string;
  endedEarly: boolean;
  /** 作答送給老師的狀態（共享連結進來且至少答了一題才會送） */
  submitStatus: SubmitStatus;
  onRetrySubmit: () => void;
  onRestart: () => void;
  onDownloadPdf: () => void;
  isPdfBusy: boolean;
}

const optionLabels = ['A', 'B', 'C', 'D'];

// 各閱讀層次「下次可以這樣做」的小提醒（給國小學生看的白話）
const LEVEL_TIPS: Record<string, string> = {
  'locate & retrieve': '回到文章裡找題目的關鍵字，答案常常就寫在那附近。',
  'make straightforward inferences': '把前後兩句話連起來想，找出文章沒有直接說、但可以推出來的事。',
  'interpret & integrate': '讀完整段再想想：這段在說什麼？人物有什麼想法和感受？把不同段落的訊息合起來。',
  'evaluate & critique': '想一想作者為什麼這樣寫、這樣安排有什麼效果，再說出自己的看法和理由。',
};

function headline(pct: number, answered: number) {
  if (answered === 0) return { emoji: '🏁', text: '這次還沒作答，下次再來挑戰！' };
  if (pct >= 90) return { emoji: '🏆', text: '太厲害了，幾乎全對！' };
  if (pct >= 70) return { emoji: '🌟', text: '表現很棒！' };
  if (pct >= 50) return { emoji: '👍', text: '不錯哦，再加把勁！' };
  return { emoji: '📚', text: '一起把文章再讀一次吧！' };
}

type EndFilter = 'all' | 'review' | 'correct';

export function QuizEndScreen({
  results,
  levels,
  studentInfo,
  quizTitle,
  endedEarly,
  submitStatus,
  onRetrySubmit,
  onRestart,
  onDownloadPdf,
  isPdfBusy,
}: QuizEndScreenProps) {
  const [filter, setFilter] = useState<EndFilter>('all');

  const total = results.length;
  const correct = results.filter((r) => r.isCorrect).length;
  const unanswered = results.filter((r) => r.userAnswerIndex === null).length;
  const answered = total - unanswered;
  const wrong = answered - correct;
  const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
  const head = headline(pct, answered);

  // 各層次統計（只列這份測驗有出到的層次）
  const levelStats = Object.keys(levels)
    .map((key) => {
      const items = results.filter((r) => r.pirlsLevel === key);
      const c = items.filter((r) => r.isCorrect).length;
      return { key, label: levels[key].label, variant: levels[key].badgeVariant, correct: c, total: items.length };
    })
    .filter((s) => s.total > 0);

  const strengths = answered > 0 ? levelStats.filter((s) => s.correct === s.total) : [];
  const toImprove = levelStats
    .filter((s) => s.correct < s.total)
    .sort((a, b) => a.correct / a.total - b.correct / b.total)
    .slice(0, 2);

  // 答錯和沒作答的題目預設展開，方便直接看講解
  const openByDefault = results
    .map((r, i) => (r.isCorrect ? null : `end-${i}`))
    .filter((v): v is string => v !== null);

  const visibleResults = results
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => {
      if (filter === 'review') return !r.isCorrect;
      if (filter === 'correct') return r.isCorrect;
      return true;
    });

  return (
    <div className="w-full space-y-5 lg:space-y-6 animate-in fade-in-50 slide-in-from-bottom-6 duration-500">
      {/* 頂部寬版慶祝橫幅：左邊文字鼓勵＋右邊分數甜甜圈與統計格 */}
      <section
        className="relative overflow-hidden rounded-[26px] border-neo bg-lemon text-ink shadow-neo-lg px-5 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-9"
        role="status"
        aria-live="polite"
      >
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-6 lg:gap-8 items-center">
          {/* 左側：測驗結束祝賀訊息 */}
          <div className="text-center lg:text-left space-y-3">
            <p className="inline-flex items-center gap-1.5 rounded-full border-neo bg-cream px-4 py-1 text-sm sm:text-base font-extrabold shadow-neo-sm">
              🏁 測驗已結束
            </p>
            <div className="flex flex-col lg:flex-row items-center lg:items-center gap-3 lg:gap-4">
              <div className="text-5xl sm:text-6xl animate-in zoom-in-50 duration-700 shrink-0" aria-hidden="true">
                {head.emoji}
              </div>
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold leading-tight">
                {head.text}
              </h2>
            </div>
            <p className="text-base sm:text-lg text-ink-soft leading-relaxed">
              {studentInfo?.name ? `${studentInfo.name}，謝謝你認真作答` : '謝謝你認真作答'}
              {quizTitle ? `「${quizTitle}」` : ''}。
              {endedEarly && unanswered > 0 && (
                <>
                  <br />
                  你提早結束了測驗，還有 <b className="tabular-nums">{unanswered}</b> 題沒作答（沒作答的題目算答錯）。
                </>
              )}
            </p>
          </div>

          {/* 右側：分數甜甜圈＋三格統計 */}
          <div className="rounded-[22px] border-neo bg-card p-5 sm:p-6 shadow-neo-sm flex flex-col sm:flex-row items-center gap-5">
            <div
              className="relative w-32 h-32 sm:w-36 sm:h-36 shrink-0 rounded-full border-neo"
              style={{ background: `conic-gradient(#5E9968 ${pct * 3.6}deg, #E5DBC8 0deg)` }}
              role="img"
              aria-label={`答對率 ${pct}%`}
            >
              <div className="absolute inset-3 rounded-full bg-cream border-neo flex flex-col items-center justify-center text-ink">
                <span className="text-3xl sm:text-4xl font-extrabold tabular-nums">{pct}%</span>
                <span className="text-xs sm:text-sm font-bold text-ink-soft">答對率</span>
              </div>
            </div>
            <div className="flex-1 w-full space-y-3 min-w-0">
              <p className="text-lg sm:text-xl font-extrabold text-center sm:text-left">
                共 {total} 題，答對 <span className="text-sage-deep tabular-nums">{correct}</span> 題
              </p>
              <div className="grid grid-cols-3 gap-2 text-center text-ink">
                <div className="rounded-[14px] border-neo bg-sage/60 px-2 py-2.5">
                  <div className="text-xs sm:text-sm font-bold">✅ 答對</div>
                  <div className="text-2xl font-extrabold tabular-nums">{correct}</div>
                </div>
                <div className="rounded-[14px] border-neo bg-peach/70 px-2 py-2.5">
                  <div className="text-xs sm:text-sm font-bold">❌ 答錯</div>
                  <div className="text-2xl font-extrabold tabular-nums">{wrong}</div>
                </div>
                <div className="rounded-[14px] border-neo bg-cream-deep px-2 py-2.5">
                  <div className="text-xs sm:text-sm font-bold">⬜ 未答</div>
                  <div className="text-2xl font-extrabold tabular-nums">{unanswered}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 下半部桌機左右雙欄：左欄回饋＋交卷動作，右欄逐題回饋 */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.22fr)] gap-5 xl:gap-7 items-start">
        {/* 左欄：回饋總結＋結尾動作 */}
        <div className="space-y-5 lg:sticky lg:top-4 lg:max-h-[calc(100vh-7.5rem)] lg:overflow-y-auto overscroll-contain min-w-0 pb-1">
          {/* 回饋總結 */}
          <section className="rounded-[24px] border-neo bg-card shadow-neo px-5 py-6 sm:px-7 space-y-5">
            <h3 className="text-xl lg:text-2xl font-extrabold flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-coral" />
              給你的回饋
            </h3>

            <div className="space-y-3.5">
              {levelStats.map((s) => {
                const meta = PIRLS_LEVEL_META[s.key as PirlsLevel];
                return (
                  <div key={s.key}>
                    <div className="flex justify-between items-center mb-1.5 gap-2">
                      <Badge variant={s.variant} className="text-sm px-3 py-0.5">
                        {meta && <span className="mr-1">{meta.emoji}</span>}
                        {s.label}
                      </Badge>
                      <span className="text-base font-extrabold tabular-nums">
                        {s.correct} / {s.total} 題
                      </span>
                    </div>
                    <div className="h-3.5 rounded-full border-neo bg-cream overflow-hidden">
                      <div
                        className="h-full bg-sage-deep transition-[width] duration-700"
                        style={{ width: `${s.total ? (s.correct / s.total) * 100 : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {strengths.length > 0 && (
              <div className="rounded-[18px] border-neo bg-sage/40 px-4 py-4 text-ink">
                <p className="font-extrabold text-base sm:text-lg flex items-center gap-1.5">
                  <ThumbsUp className="h-5 w-5" /> 你的強項
                </p>
                <p className="mt-1.5 text-base leading-relaxed">
                  {strengths.map((s) => `「${s.label}」`).join('、')}全部答對，繼續保持！
                </p>
              </div>
            )}

            {toImprove.length > 0 && (
              <div className="rounded-[18px] border-neo bg-peach/40 px-4 py-4 text-ink space-y-2">
                <p className="font-extrabold text-base sm:text-lg flex items-center gap-1.5">
                  <Lightbulb className="h-5 w-5" /> 下次可以這樣做
                </p>
                <ul className="space-y-2 text-base leading-relaxed">
                  {toImprove.map((s) => (
                    <li key={s.key}>
                      <b>{s.label}</b>（{s.correct} / {s.total}）：{LEVEL_TIPS[s.key] ?? '回到文章再讀一次相關段落。'}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* 結尾動作與交卷狀態 */}
          <section className="rounded-[24px] border-neo bg-cream text-ink shadow-neo px-5 py-6 sm:px-7 text-center space-y-4">
            {submitStatus === 'none' ? (
              <p className="text-base sm:text-lg font-extrabold">✅ 現在可以關閉這個頁面了。</p>
            ) : (
              <SubmitStatusBox status={submitStatus} onRetry={onRetrySubmit} />
            )}
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button
                variant="outline"
                onClick={onDownloadPdf}
                disabled={isPdfBusy}
                className="h-12 sm:h-14 px-5 text-base font-extrabold border-neo rounded-full bg-card hover:bg-cream-deep shadow-neo-sm neo-press flex-1"
              >
                {isPdfBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
                {isPdfBusy ? '成績單準備中…' : '下載成績單 (PDF)'}
              </Button>
              <Button
                onClick={onRestart}
                disabled={isPdfBusy}
                className="h-12 sm:h-14 px-6 text-base font-extrabold border-neo rounded-full bg-coral hover:bg-coral text-white shadow-neo-sm neo-press flex-1"
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                再做一次
              </Button>
            </div>
          </section>
        </div>

        {/* 右欄：每一題的回饋 */}
        <section className="rounded-[24px] border-neo bg-card shadow-neo px-4 py-6 sm:px-7 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-xl lg:text-2xl font-extrabold">📋 每一題的回饋</h3>
              <p className="text-sm sm:text-base text-muted-foreground mt-0.5">
                答錯和沒作答的題目已經幫你打開講解。
              </p>
            </div>
            <div className="inline-flex bg-cream border-neo rounded-full p-1 gap-1">
              {([
                { id: 'all', label: `全部 (${total})` },
                { id: 'review', label: `需複習 (${wrong + unanswered})` },
                { id: 'correct', label: `答對 (${correct})` },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap',
                    filter === tab.id ? 'bg-ink text-cream' : 'text-ink hover:bg-cream-deep'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {visibleResults.length === 0 ? (
            <div className="rounded-[18px] border-neo bg-cream p-8 text-center text-base font-bold text-ink-soft">
              這個分類裡沒有題目喔！
            </div>
          ) : (
            <Accordion type="multiple" defaultValue={openByDefault} className="w-full space-y-3">
              {visibleResults.map(({ r, i }) => {
                const status = r.userAnswerIndex === null ? 'skip' : r.isCorrect ? 'ok' : 'bad';
                return (
                  <AccordionItem
                    key={`end-${i}`}
                    value={`end-${i}`}
                    className={cn(
                      'rounded-[18px] border-neo overflow-hidden shadow-neo-sm',
                      status === 'ok' && 'bg-sage/20',
                      status === 'bad' && 'bg-peach/25',
                      status === 'skip' && 'bg-cream-deep/60'
                    )}
                  >
                    <AccordionTrigger className="px-4 sm:px-5 py-4 text-left hover:no-underline">
                      <span className="flex items-start gap-2.5 w-full pr-2">
                        {status === 'ok' && <CheckCircle className="h-5 w-5 sm:h-6 sm:w-6 mt-0.5 shrink-0 text-sage-deep" aria-label="答對" />}
                        {status === 'bad' && <XCircle className="h-5 w-5 sm:h-6 sm:w-6 mt-0.5 shrink-0 text-destructive" aria-label="答錯" />}
                        {status === 'skip' && <MinusCircle className="h-5 w-5 sm:h-6 sm:w-6 mt-0.5 shrink-0 text-muted-foreground" aria-label="未作答" />}
                        <span className="flex-1 text-base lg:text-lg leading-snug">
                          <span className="font-extrabold mr-2">第 {i + 1} 題</span>
                          <span className="font-semibold text-ink">{r.questionText}</span>
                        </span>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="px-4 sm:px-5 pb-5 space-y-2.5 text-base">
                      <p>
                        <b>你的答案：</b>
                        {r.userAnswerIndex === null ? (
                          <span className="text-muted-foreground">沒有作答</span>
                        ) : (
                          <span className={cn(!r.isCorrect && 'text-destructive line-through')}>
                            {optionLabels[r.userAnswerIndex]}. {r.options[r.userAnswerIndex]}
                          </span>
                        )}
                      </p>
                      {!r.isCorrect && (
                        <p>
                          <b>正確答案：</b>
                          <span className="text-sage-deep font-extrabold">
                            {optionLabels[r.correctAnswerIndex]}. {r.options[r.correctAnswerIndex]}
                          </span>
                        </p>
                      )}
                      {r.explanation && (
                        <div className="rounded-[14px] border border-dashed border-ink/40 bg-cream px-4 py-3.5 text-ink whitespace-pre-wrap leading-[1.8]">
                          <span className="font-extrabold">✨ 閱讀引導：</span>
                          {r.explanation}
                        </div>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          )}
        </section>
      </div>
    </div>
  );
}
