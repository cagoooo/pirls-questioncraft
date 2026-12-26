// src/components/ShareDialog.tsx
// B.8 重構：從 page.tsx 抽出來的「分享測驗」Dialog（含 QR + 連結 + 老師端儀表板入口）
// 2026-12-26：升級為奶油風 Neo-brutalist 寬版雙欄設計，新增「全螢幕教室投影 QR」與 60 分鐘即時倒數
"use client";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PillBtn } from '@/components/Neo';
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Loader2,
  Share2,
  Copy,
  Check,
  AlertTriangle,
  BarChart3,
  ExternalLink,
  Maximize2,
  X,
  Clock,
  Smartphone,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 點開「分享測驗」trigger 按鈕時要做的事（生成連結） */
  onShareClick: () => void;
  /** 點「複製」按鈕 */
  onCopyClick: () => void;
  /** trigger 按鈕的 disabled 狀態（含其他正在進行的工作） */
  triggerDisabled: boolean;
  /** 是否正在生成連結（dialog 內顯示 spinner） */
  isSharingQuiz: boolean;
  /** 已生成的分享連結（包含 ?id=xxx） */
  currentShareLink: string;
  /** v0.3.0：老師專用儀表板連結（含老師金鑰，只給出題老師，不可給學生） */
  currentDashboardLink: string;
  /** 題組標題（全螢幕教室投影 QR 時大字顯示） */
  quizTitle?: string;
}

const TTL_MINUTES = 60;

export function ShareDialog({
  open,
  onOpenChange,
  onShareClick,
  onCopyClick,
  triggerDisabled,
  isSharingQuiz,
  currentShareLink,
  currentDashboardLink,
  quizTitle,
}: ShareDialogProps) {
  const dashboardUrl: string | null = currentDashboardLink || null;
  const [linkCopied, setLinkCopied] = useState(false);
  const [dashboardCopied, setDashboardCopied] = useState(false);
  const [isFullscreenQr, setIsFullscreenQr] = useState(false);
  const [createdAt, setCreatedAt] = useState<number | null>(null);
  const [remainingMin, setRemainingMin] = useState<number>(TTL_MINUTES);

  // 每次產生新連結時記錄時間，計算剩餘有效分鐘
  useEffect(() => {
    if (!currentShareLink) {
      setCreatedAt(null);
      setRemainingMin(TTL_MINUTES);
      return;
    }
    const now = Date.now();
    setCreatedAt(now);
    setRemainingMin(TTL_MINUTES);
  }, [currentShareLink]);

  useEffect(() => {
    if (!createdAt) return;
    const update = () => {
      const elapsedMin = Math.floor((Date.now() - createdAt) / 60_000);
      setRemainingMin(Math.max(0, TTL_MINUTES - elapsedMin));
    };
    update();
    const id = setInterval(update, 30_000);
    return () => clearInterval(id);
  }, [createdAt]);

  // 全螢幕投影時按 Esc 關閉投影（不連帶關掉外層對話框）
  useEffect(() => {
    if (!isFullscreenQr) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsFullscreenQr(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isFullscreenQr]);

  // 對話框關閉時一併收掉全螢幕投影
  useEffect(() => {
    if (!open) setIsFullscreenQr(false);
  }, [open]);

  const handleCopyStudentLink = () => {
    onCopyClick();
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  const copyDashboardUrl = () => {
    if (!dashboardUrl) return;
    navigator.clipboard
      .writeText(dashboardUrl)
      .then(() => {
        setDashboardCopied(true);
        setTimeout(() => setDashboardCopied(false), 2000);
      })
      .catch(() => undefined);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogTrigger asChild>
          <PillBtn
            onClick={onShareClick}
            disabled={triggerDisabled}
            color="bg-coral"
            sm
            className="text-white !px-4"
          >
            {isSharingQuiz ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
            <span className="font-extrabold">{isSharingQuiz ? '產生連結中…' : '分享線上測驗'}</span>
          </PillBtn>
        </DialogTrigger>

        <DialogContent
          className={cn(
            'max-w-[780px] w-[calc(100vw-2rem)] max-h-[90vh] overflow-y-auto',
            'border-neo shadow-neo-xl rounded-[28px] bg-card text-ink p-5 sm:p-7'
          )}
        >
          <DialogHeader className="space-y-2 text-left">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-lemon border-neo px-3.5 py-1 text-sm font-extrabold shadow-neo-sm">
                <Share2 className="h-3.5 w-3.5" />
                派發線上測驗
              </span>
              {!isSharingQuiz && currentShareLink && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border-neo px-3 py-1 text-sm font-extrabold tabular-nums',
                    remainingMin > 10 ? 'bg-sage/55 text-ink' : 'bg-rose/60 text-ink'
                  )}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {remainingMin > 0 ? `連結剩餘約 ${remainingMin} 分鐘` : '連結已達 60 分鐘上限'}
                </span>
              )}
            </div>
            <DialogTitle className="text-2xl sm:text-3xl font-extrabold text-ink leading-tight">
              {quizTitle ? `分享「${quizTitle}」` : '分享您的線上測驗'}
            </DialogTitle>
            <DialogDescription className="text-sm sm:text-base text-ink-soft leading-relaxed">
              讓學生掃描左側 QR Code 或開啟連結就能直接作答（學生免登入），交卷後即可在「老師端儀表板」即時查看全班成績。
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4">
            {isSharingQuiz && (
              <div className="flex flex-col items-center justify-center py-12 space-y-4 rounded-[22px] border-neo bg-cream">
                <div className="w-16 h-16 rounded-2xl bg-lemon border-neo shadow-neo-sm flex items-center justify-center text-3xl animate-pirls-spin">
                  🔗
                </div>
                <p className="text-lg font-extrabold text-ink">正在建立臨時測驗連結與 QR Code…</p>
              </div>
            )}

            {!isSharingQuiz && currentShareLink && (
              <div className="grid grid-cols-1 md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.15fr)] gap-5 sm:gap-6 items-stretch">
                {/* 左欄：教室大 QR Code 卡片＋全螢幕投影鈕 */}
                <div className="rounded-[22px] border-neo bg-cream p-5 shadow-neo-sm flex flex-col items-center justify-between gap-4">
                  <div className="text-center space-y-1">
                    <p className="text-base font-extrabold text-ink flex items-center justify-center gap-1.5">
                      <Smartphone className="h-4 w-4 text-coral" />
                      學生平板掃碼區
                    </p>
                    <p className="text-sm text-ink-soft">後排看不清楚？點下方按鈕全螢幕放大！</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsFullscreenQr(true)}
                    title="點擊放大為全螢幕投影 QR"
                    className="group relative rounded-[20px] border-neo bg-white p-4 shadow-neo-sm hover:shadow-neo hover:-translate-y-0.5 transition-all cursor-pointer"
                  >
                    <QRCodeSVG
                      value={currentShareLink}
                      size={220}
                      bgColor="#ffffff"
                      fgColor="#3D2E1E"
                      level="M"
                      includeMargin={false}
                      className="w-[200px] h-[200px] sm:w-[220px] sm:h-[220px]"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsFullscreenQr(true)}
                    className="w-full min-h-[3rem] px-4 py-2.5 rounded-full border-neo bg-ink text-cream text-sm sm:text-base font-extrabold shadow-neo-sm neo-press hover:-translate-y-0.5 hover:shadow-neo flex items-center justify-center gap-2 transition-all whitespace-nowrap"
                  >
                    <Maximize2 className="h-4 w-4 shrink-0" />
                    <span>
                      全螢幕投影 QR<span className="hidden sm:inline">（教室大螢幕）</span>
                    </span>
                  </button>
                </div>

                {/* 右欄：學生連結、老師儀表板、有效時間提醒 */}
                <div className="flex flex-col justify-between gap-4 min-w-0">
                  {/* 學生連結 */}
                  <div className="rounded-[20px] border-neo bg-card p-4 shadow-neo-sm space-y-2.5">
                    <label htmlFor="share-link" className="text-base font-extrabold text-ink block">
                      📎 學生作答連結（可貼到 Classroom / LINE）
                    </label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="share-link"
                        value={currentShareLink}
                        readOnly
                        className="flex-1 h-12 rounded-xl border-[1.5px] border-ink bg-cream font-mono text-sm md:text-sm text-ink"
                      />
                      <button
                        type="button"
                        onClick={handleCopyStudentLink}
                        className={cn(
                          'shrink-0 h-12 px-4 rounded-xl border-neo font-extrabold text-sm sm:text-base shadow-neo-sm neo-press flex items-center gap-1.5 transition-colors whitespace-nowrap',
                          linkCopied ? 'bg-sage text-ink' : 'bg-coral text-white'
                        )}
                      >
                        {linkCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        <span>{linkCopied ? '已複製' : '複製'}</span>
                      </button>
                    </div>
                  </div>

                  {/* 老師端儀表板 */}
                  {dashboardUrl && (
                    <div className="rounded-[20px] border-neo bg-sky/25 p-4 shadow-neo-sm space-y-3">
                      <div className="flex items-center gap-2 text-base font-extrabold text-ink">
                        <BarChart3 className="h-5 w-5 text-sky-deep shrink-0" />
                        <span>老師專用即時成績儀表板</span>
                      </div>
                      <p className="text-sm text-ink-soft leading-relaxed">
                        查看全班成績分布、各題答對率與 PIRLS 四層次表現。這是<strong className="text-ink">老師專用連結</strong>，請勿傳給學生（這台電腦也會自動記住）。
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <button
                          type="button"
                          onClick={() => window.open(dashboardUrl, '_blank')}
                          className="flex-1 min-h-[2.75rem] px-4 py-2 rounded-full border-neo bg-sky text-ink text-sm sm:text-base font-extrabold shadow-neo-sm neo-press hover:-translate-y-0.5 flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <ExternalLink className="h-4 w-4 shrink-0" />
                          開啟儀表板
                        </button>
                        <button
                          type="button"
                          onClick={copyDashboardUrl}
                          className="flex-1 min-h-[2.75rem] px-4 py-2 rounded-full border-neo bg-card text-ink text-sm sm:text-base font-extrabold shadow-neo-sm neo-press hover:-translate-y-0.5 flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          {dashboardCopied ? <Check className="h-4 w-4 shrink-0 text-sage-deep" /> : <Copy className="h-4 w-4 shrink-0" />}
                          {dashboardCopied ? '已複製老師連結' : '複製老師連結'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 1 小時失效提醒 */}
                  <div className="rounded-[18px] border-neo bg-lemon/55 p-3.5 flex items-start gap-2.5">
                    <AlertTriangle className="h-5 w-5 text-ink shrink-0 mt-0.5" />
                    <div className="text-sm text-ink-soft leading-relaxed">
                      <p className="font-extrabold text-ink">有效時間小提醒</p>
                      <p className="mt-0.5">
                        測驗連結與 QR Code 約 <b>60 分鐘後自動失效</b>；已送出的學生作答成績會在儀表板保留 <b>7 天</b>供老師檢閱與匯出。
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!isSharingQuiz && !currentShareLink && (
              <p className="text-base text-muted-foreground text-center py-6">
                點擊「分享線上測驗」即可產生學生連結與 QR Code。
              </p>
            )}
          </div>

          <div className="mt-5 flex justify-end">
            <PillBtn
              color="bg-cream"
              sm
              onClick={() => onOpenChange(false)}
              disabled={isSharingQuiz}
              className="!px-6"
            >
              關閉視窗
            </PillBtn>
          </div>
        </DialogContent>
      </Dialog>

      {/* ===== 全螢幕教室大螢幕投影 QR 覆蓋層 ===== */}
      {isFullscreenQr && currentShareLink && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="教室大螢幕投影 QR Code"
          className="fixed inset-0 z-[120] bg-cream flex flex-col items-center justify-between p-5 sm:p-8 lg:p-10 text-ink animate-in fade-in duration-200"
        >
          {/* 頂列 */}
          <div className="w-full max-w-[1400px] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-lemon border-neo px-4 py-1.5 text-base sm:text-lg font-extrabold shadow-neo-sm shrink-0">
                📺 教室掃碼模式
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sage/60 border-neo px-4 py-1.5 text-base sm:text-lg font-extrabold tabular-nums shrink-0">
                <Clock className="h-5 w-5" />
                {remainingMin > 0 ? `剩餘約 ${remainingMin} 分鐘` : '已達 60 分鐘上限'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsFullscreenQr(false)}
              className="inline-flex items-center gap-2 rounded-full border-neo bg-card hover:bg-rose/40 px-5 py-2.5 text-base sm:text-lg font-extrabold text-ink shadow-neo-sm neo-press whitespace-nowrap shrink-0"
            >
              <X className="h-5 w-5 shrink-0" />
              結束投影（Esc）
            </button>
          </div>

          {/* 中央巨大 QR + 測驗標題 */}
          <div className="flex flex-col items-center justify-center gap-5 sm:gap-6 my-auto text-center max-w-4xl">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-ink leading-tight">
              {quizTitle || 'PIRLS 線上閱讀理解測驗'}
            </h2>
            <p className="text-lg sm:text-2xl font-bold text-ink-soft">
              📱 請打開平板或手機相機，掃描下方條碼開始作答！
            </p>
            <div className="rounded-[32px] border-[3px] border-ink bg-white p-6 sm:p-8 shadow-neo-xl">
              <QRCodeSVG
                value={currentShareLink}
                size={440}
                bgColor="#ffffff"
                fgColor="#3D2E1E"
                level="M"
                includeMargin={false}
                style={{ width: 'min(54vh, 72vw, 440px)', height: 'min(54vh, 72vw, 440px)' }}
              />
            </div>
          </div>

          {/* 底部提示與複製連結 */}
          <div className="w-full max-w-2xl flex flex-wrap items-center justify-center gap-3">
            <span className="rounded-full border-neo bg-card px-4 py-2 text-sm sm:text-base font-mono text-ink-soft truncate max-w-full shadow-neo-sm">
              {currentShareLink}
            </span>
            <button
              type="button"
              onClick={handleCopyStudentLink}
              className={cn(
                'rounded-full border-neo px-5 py-2 text-sm sm:text-base font-extrabold shadow-neo-sm neo-press inline-flex items-center gap-1.5 whitespace-nowrap shrink-0',
                linkCopied ? 'bg-sage text-ink' : 'bg-coral text-white'
              )}
            >
              {linkCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {linkCopied ? '已複製學生連結' : '複製連結'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
