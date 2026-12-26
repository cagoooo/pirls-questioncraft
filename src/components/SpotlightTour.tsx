"use client";

import * as React from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface TourStep {
  /** 對應畫面上元素的 CSS selector（例如 [data-tour="step1-upload"]） */
  selector: string;
  /** 步驟徽章（例如 STEP 01） */
  badge: string;
  /** 主標題 */
  title: string;
  /** 親切白話說明 */
  desc: string;
  /** 亮色標籤色（Tailwind bg class） */
  color: string;
  /** scrollIntoView 對齊方式 */
  block?: ScrollLogicalPosition;
}

interface SpotlightTourProps {
  open: boolean;
  onClose: (completed: boolean) => void;
  steps: TourStep[];
}

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 網站端聚光燈跟隨式自動導覽教學（Neo-brutalist 風格）
 * - 用 box-shadow 挖洞聚光燈平滑滑到每個實際操作區塊
 * - 桌機自動挑目標右／左／下／上方不遮擋的位置；手機收在底部固定卡片不跑版
 * - 完成導覽後自動平滑捲回頁面最上方，讓老師立刻開始操作
 */
export function SpotlightTour({ open, onClose, steps }: SpotlightTourProps) {
  const [activeSteps, setActiveSteps] = React.useState<TourStep[]>([]);
  const [stepIdx, setStepIdx] = React.useState(0);
  const [spot, setSpot] = React.useState<RectBox | null>(null);
  const [cardPos, setCardPos] = React.useState<{ left: number; top: number } | null>(null);
  const [isMobile, setIsMobile] = React.useState(false);
  const cardRef = React.useRef<HTMLDivElement>(null);

  // 開啟時篩出目前畫面上真實存在且可見的步驟
  React.useEffect(() => {
    if (!open) {
      setSpot(null);
      setCardPos(null);
      return;
    }
    const visible = steps.filter((st) => {
      const el = document.querySelector(st.selector);
      return !!el && el.getClientRects().length > 0;
    });
    if (visible.length === 0) {
      onClose(false);
      return;
    }
    setActiveSteps(visible);
    setStepIdx(0);
  }, [open, steps, onClose]);

  const currentStep = activeSteps[stepIdx];

  const computePosition = React.useCallback(() => {
    if (!open || !currentStep) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mobile = vw < 640;
    setIsMobile(mobile);

    const target = document.querySelector(currentStep.selector);
    if (!target) return;
    const r = target.getBoundingClientRect();
    const pad = mobile ? 6 : 10;
    const sLeft = Math.max(6, r.left - pad);
    const sTop = Math.max(6, r.top - pad);
    const sRight = Math.min(vw - 6, r.right + pad);
    const sBottom = Math.min(vh - 6, r.bottom + pad);
    const width = Math.max(48, sRight - sLeft);
    const height = Math.max(44, sBottom - sTop);

    setSpot({ left: sLeft, top: sTop, width, height });

    if (mobile) {
      setCardPos(null);
      return;
    }

    const cw = cardRef.current?.offsetWidth || Math.min(410, vw - 32);
    const ch = cardRef.current?.offsetHeight || 250;
    const gap = 18;

    let cx = 16;
    let cy = 16;

    // 優先放下方 → 上方 → 右方 → 左方 → 安全置中
    if (sBottom + gap + ch <= vh - 16) {
      cx = Math.max(16, Math.min(vw - cw - 16, sLeft + width / 2 - cw / 2));
      cy = sBottom + gap;
    } else if (sTop - gap - ch >= 16) {
      cx = Math.max(16, Math.min(vw - cw - 16, sLeft + width / 2 - cw / 2));
      cy = sTop - gap - ch;
    } else if (sRight + gap + cw <= vw - 16) {
      cx = sRight + gap;
      cy = Math.max(16, Math.min(vh - ch - 16, sTop));
    } else if (sLeft - gap - cw >= 16) {
      cx = sLeft - gap - cw;
      cy = Math.max(16, Math.min(vh - ch - 16, sTop));
    } else {
      cx = Math.max(16, Math.min(vw - cw - 16, vw - cw - 24));
      cy = Math.max(16, vh - ch - 24);
    }

    setCardPos({ left: Math.round(cx), top: Math.round(cy) });
  }, [open, currentStep]);

  // 切換步驟時自動把目標捲進視線並重新計算聚光燈座標
  React.useEffect(() => {
    if (!open || !currentStep) return;
    const target = document.querySelector(currentStep.selector);
    if (target) {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({
        block: currentStep.block ?? 'center',
        behavior: reduced ? 'auto' : 'smooth',
      });
    }
    computePosition();
    const t1 = setTimeout(computePosition, 220);
    const t2 = setTimeout(computePosition, 480);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [open, currentStep, stepIdx, computePosition]);

  // 監聽視窗縮放與捲動，聚光燈即時跟著跑
  React.useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', computePosition);
    window.addEventListener('scroll', computePosition, { passive: true });
    return () => {
      window.removeEventListener('resize', computePosition);
      window.removeEventListener('scroll', computePosition);
    };
  }, [open, computePosition]);

  const finishTour = React.useCallback(
    (completed: boolean) => {
      onClose(completed);
      if (completed) {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      }
    },
    [onClose]
  );

  // 鍵盤操作：Esc 關閉、左右方向鍵切換步驟
  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishTour(false);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (stepIdx >= activeSteps.length - 1) finishTour(true);
        else setStepIdx((i) => i + 1);
      } else if (e.key === 'ArrowLeft' && stepIdx > 0) {
        e.preventDefault();
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, stepIdx, activeSteps.length, finishTour]);

  if (!open || !currentStep) return null;

  const isFirst = stepIdx === 0;
  const isLast = stepIdx === activeSteps.length - 1;

  return (
    <div
      className="fixed inset-0 z-[110]"
      role="dialog"
      aria-modal="true"
      aria-label="互動式聚光燈使用導覽"
    >
      {/* 點擊暗背景任意處可離開導覽 */}
      <div
        className="fixed inset-0"
        onClick={() => finishTour(false)}
        aria-hidden="true"
      />

      {/* 聚光燈亮框（用超大 box-shadow 製造暗遮罩挖洞，平滑轉場跟隨目標） */}
      {spot && (
        <div
          aria-hidden="true"
          className="fixed pointer-events-none rounded-[22px] transition-all duration-300 ease-out"
          style={{
            left: spot.left,
            top: spot.top,
            width: spot.width,
            height: spot.height,
            border: '3px solid #F2DC83',
            boxShadow:
              '0 0 0 9999px rgba(40, 26, 10, 0.58), 0 0 0 6px #3D2E1E, 0 12px 32px rgba(0, 0, 0, 0.35)',
          }}
        />
      )}

      {/* 導覽說明卡片 */}
      <div
        ref={cardRef}
        className={cn(
          'fixed z-[115] bg-card text-ink border-neo rounded-[24px] shadow-neo-xl p-5 sm:p-6',
          'transition-all duration-300 ease-out',
          isMobile
            ? 'left-3 right-3 bottom-3 max-h-[55vh] overflow-y-auto'
            : 'w-[min(420px,calc(100vw-32px))]'
        )}
        style={
          !isMobile && cardPos
            ? { left: cardPos.left, top: cardPos.top }
            : !isMobile
              ? { right: 24, bottom: 24 }
              : undefined
        }
      >
        {/* 頂部步驟標籤＋關閉鈕 */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full border-neo px-3 py-0.5 text-xs sm:text-sm font-extrabold shadow-neo-sm',
                currentStep.color
              )}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {currentStep.badge}
            </span>
            <span className="text-xs sm:text-sm font-bold text-muted-foreground tabular-nums">
              步驟 {stepIdx + 1} / {activeSteps.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => finishTour(false)}
            aria-label="結束導覽"
            className="w-8 h-8 rounded-full border border-ink/30 bg-cream hover:bg-rose/40 flex items-center justify-center transition-colors shrink-0"
          >
            <X className="h-4 w-4 text-ink" />
          </button>
        </div>

        <h3 className="text-xl sm:text-[1.35rem] font-extrabold text-ink leading-snug">
          {currentStep.title}
        </h3>
        <p className="mt-2 text-sm sm:text-base leading-[1.7] text-ink-soft">
          {currentStep.desc}
        </p>

        {/* 步驟點點指示列 */}
        <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
          {activeSteps.map((s, i) => (
            <button
              key={s.selector}
              type="button"
              onClick={() => setStepIdx(i)}
              className={cn(
                'h-2.5 rounded-full border border-ink transition-all',
                i === stepIdx ? 'w-7 bg-coral' : i < stepIdx ? 'w-2.5 bg-sage-deep' : 'w-2.5 bg-cream-deep'
              )}
            />
          ))}
        </div>

        {/* 底部操作列 */}
        <div className="mt-4 pt-3.5 border-t border-line flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => finishTour(false)}
            className="text-sm font-bold text-muted-foreground hover:text-ink underline underline-offset-4 px-1 py-1 whitespace-nowrap shrink-0"
          >
            略過
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              disabled={isFirst}
              className="h-10 px-3.5 rounded-full border-neo bg-cream hover:bg-cream-deep text-sm font-extrabold text-ink shadow-neo-sm neo-press disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              上一步
            </button>
            <button
              type="button"
              onClick={() => (isLast ? finishTour(true) : setStepIdx((i) => i + 1))}
              className={cn(
                'h-10 px-4 rounded-full border-neo text-sm font-extrabold text-white shadow-neo-sm neo-press inline-flex items-center gap-1.5 whitespace-nowrap shrink-0',
                isLast ? 'bg-sage-deep hover:bg-sage-deep/90' : 'bg-coral hover:bg-coral'
              )}
            >
              {isLast ? (
                <>
                  <Check className="h-4 w-4 shrink-0" />
                  <span>
                    完成<span className="hidden sm:inline">，開始出題</span>！
                  </span>
                </>
              ) : (
                <>
                  下一步
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
