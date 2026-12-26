"use client";

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PillBtn, Spark, Star } from '@/components/Neo';
import { trackGuideClick } from '@/lib/api';
import { ExternalLink, Heart } from 'lucide-react';
import { cn } from '@/lib/utils';

/** 阿凱老師的 BobaMe 贊助頁（AnyoneLab 平台，新台幣、可匯回台灣銀行帳戶） */
export const BOBAME_SUPPORT_URL = 'https://cagoo.bobaboba.me';

export type BobaSource =
  | 'boba-nav'
  | 'boba-quota'
  | 'boba-result'
  | 'boba-footer'
  | 'boba-float'
  | 'boba-ext';

/**
 * 手繪奶油風珍珠奶茶小插圖 SVG（呼應站內 Neo-brutalist 粗黑線條＋暖色票）
 */
export function BobaCupIcon({
  size = 24,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      {/* 吸管 */}
      <path
        d="M27.5 14 L31.5 4.5 L36.5 6 L32 14"
        fill="#E89B7B"
        stroke="#3D2E1E"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 圓頂杯蓋 */}
      <path
        d="M11 16 C11 10.5 16.5 8 24 8 C31.5 8 37 10.5 37 16 Z"
        fill="#FFF9EE"
        stroke="#3D2E1E"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* 杯身奶茶 */}
      <path
        d="M12.5 18.5 L15.8 40.5 C16.1 42.3 17.6 43.5 19.4 43.5 L28.6 43.5 C30.4 43.5 31.9 42.3 32.2 40.5 L35.5 18.5 Z"
        fill="#F5C9A8"
        stroke="#3D2E1E"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* 奶蓋漸層波浪 */}
      <path
        d="M13 19 L35 19 L34.2 24.2 C31.5 26 28.5 22.8 24.5 24.6 C21 26.2 17.5 23.2 13.7 24.5 Z"
        fill="#FFF9EE"
      />
      {/* 杯緣 */}
      <rect
        x="9.5"
        y="15"
        width="29"
        height="4.2"
        rx="2.1"
        fill="#F2DC83"
        stroke="#3D2E1E"
        strokeWidth="2.4"
      />
      {/* 可愛笑臉 */}
      <circle cx="20.2" cy="28.5" r="1.5" fill="#3D2E1E" />
      <circle cx="27.8" cy="28.5" r="1.5" fill="#3D2E1E" />
      <path
        d="M22.2 30.2 Q24 32 25.8 30.2"
        stroke="#3D2E1E"
        strokeWidth="1.9"
        strokeLinecap="round"
        fill="none"
      />
      {/* 腮紅 */}
      <ellipse cx="17.5" cy="30.2" rx="1.8" ry="1.1" fill="#F0A6B5" />
      <ellipse cx="30.5" cy="30.2" rx="1.8" ry="1.1" fill="#F0A6B5" />
      {/* 杯底珍珠 */}
      <circle cx="19.2" cy="38.2" r="2.2" fill="#3D2E1E" />
      <circle cx="24" cy="39.3" r="2.2" fill="#3D2E1E" />
      <circle cx="28.8" cy="38.2" r="2.2" fill="#3D2E1E" />
      <circle cx="21.6" cy="35.3" r="1.9" fill="#5C4733" />
      <circle cx="26.5" cy="35.3" r="1.9" fill="#5C4733" />
    </svg>
  );
}

/**
 * 「請阿凱老師喝杯珍奶」說明窗
 *
 * 設計規範（依 teacher-donation-bobame 技能）：
 * - 點按鈕先看說明，再由老師自行決定是否前往 BobaMe，不直接跳付款頁
 * - 必須寫明：永久免費、錢用在哪（含每天每位老師 3 次的共用 AI 額度）、純屬心意沒有交換條件、同學不用贊助
 * - 不放學校名稱與校徽（贊助屬個人名義）
 * - 使用 Radix 的 DialogDescription（asChild），避免 console / Sentry Missing Description 警告
 */
export function BobaSupportDialog({
  open,
  onOpenChange,
  source = 'boba-nav',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source?: BobaSource;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'max-w-[500px] w-[calc(100vw-2rem)] max-h-[88vh] overflow-y-auto',
          'border-neo shadow-neo-xl rounded-[28px] bg-card text-ink p-6 sm:p-7'
        )}
      >
        {/* 柔和裝飾背景 */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-10 -left-10 w-36 h-36 rounded-full bg-lemon/45"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-10 -right-10 w-36 h-36 rounded-full bg-peach/45"
        />
        <Star size={20} color="#F2DC83" className="pointer-events-none absolute top-7 left-7 animate-pirls-bob" />
        <Spark size={16} color="#E89B7B" className="pointer-events-none absolute top-14 right-14 animate-pirls-bob [animation-delay:0.5s]" />

        <div className="relative z-10">
          <DialogHeader className="items-center text-center space-y-2.5">
            <div className="w-20 h-20 rounded-[24px] bg-lemon/80 border-neo shadow-neo-sm flex items-center justify-center animate-pirls-bob">
              <BobaCupIcon size={58} />
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-peach/65 border-neo px-3.5 py-0.5 text-xs sm:text-sm font-extrabold">
              <Heart className="h-3.5 w-3.5 fill-coral text-ink" />
              自由心意贊助
            </div>
            <DialogTitle className="text-2xl sm:text-[1.65rem] font-extrabold tracking-tight text-ink">
              請阿凱老師喝杯珍珠奶茶
            </DialogTitle>
          </DialogHeader>

          {/* 務必使用 Radix DialogDescription 包住說明文字，避免 Missing Description 警告 */}
          <DialogDescription asChild>
            <div className="mt-4 space-y-3.5 text-base leading-[1.75] text-ink">
              <p>
                這個出題工具<strong className="px-1 rounded bg-lemon/80 text-ink">免費使用，以後也會一直免費</strong>！
                為了讓大家免申請金鑰就能直接體驗，網站每天提供每位老師 <b>3 次免費 AI 出題額度</b>，都是阿凱老師自費維持的。
                如果工具幫你省下了備課出題的時間，歡迎請我喝杯珍奶補血 😊
              </p>

              <div className="rounded-[18px] border-neo-dashed bg-cream px-4 py-3.5 shadow-neo-sm">
                <p className="text-sm sm:text-base font-extrabold text-ink mb-1.5 flex items-center gap-1.5">
                  <span>💡</span> 珍奶錢會用在這些地方
                </p>
                <ul className="list-disc pl-5 space-y-1 text-sm sm:text-base text-ink-soft leading-relaxed">
                  <li>支撐每位老師每天 3 次的共用 AI（Gemini）出題額度</li>
                  <li>雲端主機、資料庫與線上測驗系統的營運費用</li>
                  <li>持續開發與維護更多好用的免費教學工具</li>
                </ul>
              </div>

              <div className="space-y-1.5 text-sm text-ink-soft leading-relaxed">
                <p>
                  ✨ 贊助純屬個人心意，<b>沒有任何交換條件</b>，不贊助也能照常使用全部功能。
                </p>
                <p>
                  🎒 同學們不用贊助喔，把閱讀題目做好、學得開心就是最好的支持！
                </p>
              </div>
            </div>
          </DialogDescription>

          {/* 前往 BobaMe 主按鈕 */}
          <div className="mt-5 space-y-3">
            <a
              href={BOBAME_SUPPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackGuideClick(source, 'bobame')}
              className={cn(
                'w-full min-h-[3.5rem] px-4 sm:px-5 py-3 rounded-full border-neo',
                'flex items-center justify-center gap-2 text-base sm:text-lg font-extrabold text-ink no-underline whitespace-nowrap',
                'shadow-neo neo-press hover:-translate-y-0.5 hover:shadow-neo-lg transition-all'
              )}
              style={{
                background: 'linear-gradient(180deg, #F8E596 0%, #F5C9A8 100%)',
              }}
            >
              <BobaCupIcon size={26} />
              <span>前往 BobaMe 請喝珍奶</span>
              <ExternalLink className="h-4 w-4 shrink-0" />
            </a>

            <p className="text-center">
              <span className="inline-flex items-center rounded-full bg-rose/35 border border-ink/30 px-3.5 py-1 text-xs sm:text-sm font-bold text-ink-soft">
                BobaMe 平台・信用卡付款・一杯 NT$100 起
              </span>
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 右下角可愛浮動珍奶按鈕（僅顯示在教師出題首頁與擴充套件說明頁，學生頁與預覽測驗時隱藏）
 */
export function BobaFloatingButton({
  onClick,
  className,
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="請阿凱老師喝杯珍珠奶茶（贊助說明）"
      title="請阿凱老師喝杯珍珠奶茶"
      className={cn(
        'group fixed right-4 bottom-4 sm:right-6 sm:bottom-6 z-30',
        'inline-flex items-center gap-2 rounded-full border-neo px-3 py-2.5 sm:px-4 sm:py-2.5',
        'text-ink font-extrabold shadow-neo neo-press',
        'hover:-translate-y-1 hover:shadow-neo-lg transition-all duration-200',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        className
      )}
      style={{
        background: 'linear-gradient(135deg, #FFF5CC 0%, #F2DC83 55%, #F5C9A8 100%)',
      }}
    >
      <span className="inline-flex items-center justify-center transition-transform duration-200 group-hover:rotate-[-10deg] group-hover:scale-110">
        <BobaCupIcon size={30} />
      </span>
      <span className="hidden sm:inline text-sm sm:text-base font-extrabold text-ink whitespace-nowrap pr-1">
        請阿凱老師喝珍奶
      </span>
    </button>
  );
}

/**
 * 給 Server Component（例如 /extension/ 擴充套件安裝說明頁）使用的獨立珍奶按鈕＋說明窗
 */
export function BobaInlineButton({
  source = 'boba-ext',
  label = '請喝珍奶',
  color = 'bg-lemon',
  className,
}: {
  source?: BobaSource;
  label?: string;
  color?: string;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const handleOpen = () => {
    trackGuideClick(source, 'open');
    setOpen(true);
  };
  return (
    <>
      <PillBtn
        color={color}
        sm
        className={cn('!gap-1.5 !px-3.5', className)}
        onClick={handleOpen}
        aria-label="請阿凱老師喝杯珍珠奶茶（贊助說明）"
      >
        <BobaCupIcon size={20} />
        <span className="font-extrabold whitespace-nowrap">{label}</span>
      </PillBtn>
      <BobaSupportDialog open={open} onOpenChange={setOpen} source={source} />
    </>
  );
}

/**
 * 給 Server Component（/extension/）使用的右下角浮動珍奶按鈕＋說明窗
 */
export function BobaFloatingWidget({ source = 'boba-ext' }: { source?: BobaSource }) {
  const [open, setOpen] = React.useState(false);
  const handleOpen = () => {
    trackGuideClick(source, 'open');
    setOpen(true);
  };
  return (
    <>
      <BobaFloatingButton onClick={handleOpen} />
      <BobaSupportDialog open={open} onOpenChange={setOpen} source={source} />
    </>
  );
}
