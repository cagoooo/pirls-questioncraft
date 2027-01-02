"use client";

// src/components/ExtensionGuideCard.tsx
// v0.4.0：共用出題次數用完時（今天 3 次用完，或開發者本月共用額度池用完），
// 引導老師改用 Chrome 擴充套件（用自己的免費 Gemini 金鑰繼續出題），並邀請到商店給五星好評。
// v0.4.1：每個按鈕記點擊次數（只記次數，不記是誰）；另有精簡橫幅與剩最後 1 次的提醒。
// v0.4.9（2027-01-02）：Gemini 技能「PaGamO 閱讀題組」全面改為 Google Gemini 原生一鍵分享連結，
// 點開自動跳轉至 Gemini 直接加入／複製成老師自己的技能，免下載 ZIP／SKILL.md、免手動上傳、免申請金鑰。

import * as React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { trackGuideClick, type GuideSource } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import {
  EXTENSION_STORE_URL,
  EXTENSION_REVIEW_URL,
  GEMINI_SKILL_SHARE_URL,
  PAGAMO_GEMINI_URL,
  GEMINI_SKILL_TOAST,
  safeSkillUrl,
} from '@/lib/geminiSkill';

export {
  EXTENSION_STORE_URL,
  EXTENSION_REVIEW_URL,
  GEMINI_SKILL_SHARE_URL,
  PAGAMO_GEMINI_URL,
  GEMINI_SKILL_TOAST,
};

export type QuotaGuideKind = 'daily' | 'pool';

export interface QuotaGuide {
  kind: QuotaGuideKind;
  message: string;
  extensionUrl?: string;
  reviewUrl?: string;
  skillUrl?: string;
}

/** 後端錯誤代碼 → 引導卡種類；不是額度問題回傳 null */
export function quotaGuideKind(code: unknown): QuotaGuideKind | null {
  if (code === 'quota/pool-exhausted') return 'pool';
  if (code === 'quota/daily-limit') return 'daily';
  return null;
}

/** 還沒按出題就知道用完時（開頁查詢），前端自己組的說明文字 */
export function localGuideMessage(kind: QuotaGuideKind, limit: number): string {
  const ways =
    '一是改用我們開發的 Chrome 擴充套件「PIRLS 閱讀題組小幫手」，用你自己的免費 Gemini 金鑰，次數不受限制；' +
    '二是點一下分享連結，把我們做好的 Gemini 技能「PaGamO 閱讀題組」一鍵加入自己的 Gemini，免下載、免上傳、不用申請金鑰。' +
    '用得順手的話，也請到商店給我們五星好評 ⭐⭐⭐⭐⭐，讓更多老師知道這個工具！';
  return kind === 'pool'
    ? `開發者提供的本月共用額度池已經用完了，下個月 1 日（台北時間）會重新開放。現在有兩種免費的方法可以繼續出題：${ways}`
    : `你今天的 ${limit} 次共用出題已經用完了，明天（台北時間午夜後）會再給你 ${limit} 次。想現在繼續出題，有兩種免費的方法：${ways}`;
}

/** 只接受 Chrome 商店網址，避免把任意網址放進按鈕 */
function safeStoreUrl(url: string | undefined, fallback: string): string {
  return typeof url === 'string' && url.startsWith('https://chromewebstore.google.com/') ? url : fallback;
}

const btn =
  'inline-flex items-center justify-center gap-2 border-neo rounded-full font-extrabold shadow-neo-sm neo-press ' +
  'hover:-translate-y-px hover:shadow-neo px-4 sm:px-5 py-2.5 text-sm sm:text-base text-ink no-underline text-center whitespace-nowrap shrink-0';

export function ExtensionGuideCard({ guide, className }: { guide: QuotaGuide; className?: string }) {
  const storeUrl = safeStoreUrl(guide.extensionUrl, EXTENSION_STORE_URL);
  const reviewUrl = safeStoreUrl(guide.reviewUrl, EXTENSION_REVIEW_URL);
  const skillUrl = safeSkillUrl(guide.skillUrl, GEMINI_SKILL_SHARE_URL);
  const source: GuideSource = guide.kind;
  return (
    <div
      role="alert"
      className={cn('bg-card border-neo rounded-[22px] shadow-neo-lg p-5 sm:p-6 text-ink flex flex-col gap-4', className)}
    >
      <span className="self-start inline-flex items-center gap-1.5 bg-lemon border-neo rounded-full px-3 py-1 text-sm font-extrabold">
        {guide.kind === 'pool' ? '🌙 本月共用額度用完了' : '🔢 今天的共用出題次數用完了'}
      </span>
      <p className="text-lg sm:text-xl font-extrabold leading-snug">
        還想繼續出題？有兩種免費的方法，不用等 🙌
      </p>
      <p className="text-base leading-relaxed">{guide.message}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {/* 方法一：Chrome 擴充套件 */}
        <section className="flex flex-col gap-3 rounded-[18px] border-[1.5px] border-ink bg-sky/25 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-ink bg-sky/75 px-2.5 py-0.5 text-xs font-extrabold">
              🖥️ 電腦版 Chrome 推薦
            </span>
          </div>
          <h3 className="text-base sm:text-lg font-extrabold leading-snug">
            方法一：Chrome 擴充套件「PIRLS 閱讀題組小幫手」🧩
          </h3>
          <p className="text-base leading-relaxed">
            用你自己的免費 Gemini 金鑰繼續出題，次數不受限制；在任何網頁截圖或讀全文出題，還能一鍵送到 PaGamO。
          </p>
          <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
            <a href={storeUrl} target="_blank" rel="noopener noreferrer" className={cn(btn, 'bg-sky')}
              onClick={() => trackGuideClick(source, 'store')}>
              🧩 免費加到 Chrome
            </a>
            <a href={reviewUrl} target="_blank" rel="noopener noreferrer" className={cn(btn, 'bg-lemon')}
              onClick={() => trackGuideClick(source, 'review')}>
              ⭐⭐⭐⭐⭐ 給我們五星好評
            </a>
            <Link href="/extension/" className={cn(btn, 'bg-card')} onClick={() => trackGuideClick(source, 'install')}>
              📖 看安裝與金鑰申請說明
            </Link>
          </div>
          <p className="text-sm opacity-80">
            小提醒：擴充套件要用<b>電腦版 Chrome</b> 安裝（手機、平板的 Chrome 不能裝）。裝好後在設定頁貼上自己的 Gemini 金鑰（免費申請，步驟在安裝說明頁）。
          </p>
        </section>
        {/* 方法二：Gemini 技能（一鍵分享連結快速加入） */}
        <GeminiSkillOption source={source} skillUrl={skillUrl} />
      </div>
    </div>
  );
}

/** 2027-01-02：方法二「一鍵加入 Gemini 技能」—— 點擊分享連結自動跳轉至 Gemini，免下載 ZIP／檔案、免手動上傳 */
function GeminiSkillOption({ source, skillUrl }: { source: GuideSource; skillUrl: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = React.useState(false);

  const onOpenSkill = () => {
    trackGuideClick(source, 'skill');
    toast({ ...GEMINI_SKILL_TOAST });
  };

  const onCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(skillUrl);
      setCopied(true);
      toast({
        title: '已複製 Gemini 技能分享連結',
        description: '可貼到學校帳號的瀏覽器分頁直接開啟，或分享給同事老師一鍵加入！',
        className: 'bg-sage border-sage-deep text-ink',
      });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast({
        title: '無法自動複製',
        description: '請直接點「✨ 一鍵加入我的 Gemini」按鈕開啟技能分享頁。',
        variant: 'destructive',
      });
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-[18px] border-[1.5px] border-ink bg-sage/25 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-full border border-ink bg-sage px-2.5 py-0.5 text-xs font-extrabold">
          ⚡ 免下載・免上傳・免金鑰・10 秒完成
        </span>
      </div>
      <h3 className="text-base sm:text-lg font-extrabold leading-snug">
        方法二：一鍵把「PaGamO 閱讀題組」技能加入 Gemini ✨
      </h3>
      <p className="text-base leading-relaxed">
        <b>不用下載 ZIP 或技能檔、也不用自己上傳或申請金鑰！</b>點下面按鈕就會自動跳轉到 Gemini，
        按一下就能存成你自己的專屬出題技能，電腦、平板、手機都能用。
      </p>
      <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
        <a
          href={skillUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(btn, 'bg-sage')}
          onClick={onOpenSkill}
        >
          ✨ 一鍵加入我的 Gemini
        </a>
        <button
          type="button"
          className={cn(btn, 'bg-lemon')}
          onClick={onCopyLink}
        >
          {copied ? '✅ 已複製技能連結' : '📋 複製技能連結'}
        </button>
        <a
          href={PAGAMO_GEMINI_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(btn, 'bg-card')}
          onClick={() => trackGuideClick(source, 'skill-guide')}
        >
          📥 開啟 PaGamO 題組下載器
        </a>
      </div>
      <ol className="list-decimal pl-5 text-sm leading-6 space-y-1">
        <li>
          點上方「<b>✨ 一鍵加入我的 Gemini</b>」自動跳轉至技能分享頁（確認右上角是您要使用的 Google 帳號，學校或個人帳號皆可）。
        </li>
        <li>
          按頁面上的「<b>加入／複製到我的技能</b>」，立刻變成老師您自己的專屬技能，<b>免下載、免上傳</b>。
        </li>
        <li>
          開新對話（先別開 Canvas），輸入框打 <b>@pag</b> 選 <code>pagamo-reading-set</code> 貼上文章或課文照片即可出題；產出的題組資料貼回「
          <a
            href={PAGAMO_GEMINI_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="font-extrabold underline underline-offset-2"
            onClick={() => trackGuideClick(source, 'skill-guide')}
          >
            PaGamO 題組下載器
          </a>
          」就能一鍵下載 Excel。
        </li>
      </ol>
    </section>
  );
}

/** v0.4.1 / v0.4.9：今天只剩最後 1 次時，先輕輕提醒有一鍵 Gemini 技能與擴充套件可用 */
export function LastOneHint({ className }: { className?: string }) {
  const { toast } = useToast();
  const onOpenSkill = () => {
    trackGuideClick('last-one', 'skill');
    toast({ ...GEMINI_SKILL_TOAST });
  };
  return (
    <p className={cn('text-base leading-7 px-4 py-3 rounded-[16px] border-[1.5px] border-ink bg-sky/40', className)}>
      ⏳ 今天只剩<b>最後 1 次</b>共用出題囉！想繼續無限出題，可以
      <a
        href={GEMINI_SKILL_SHARE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="font-extrabold underline underline-offset-2 mx-1 whitespace-nowrap"
        onClick={onOpenSkill}
      >
        ✨ 一鍵加入 Gemini 技能（免下載免金鑰）
      </a>
      或安裝
      <Link
        href="/extension/"
        className="font-extrabold underline underline-offset-2 mx-1 whitespace-nowrap"
        onClick={() => trackGuideClick('last-one', 'install')}
      >
        🧩 Chrome 擴充套件
      </Link>
      。
    </p>
  );
}

/**
 * v0.4.1 / v0.4.9：首頁精簡導流橫幅（小於 2xl 時顯示）
 * - 手機／小平板（< md）：不能裝 Chrome 擴充套件，直接主推「✨ 一鍵加入 Gemini 技能（免下載免金鑰）」
 * - 平板／筆電（md～xl）：同時提供「✨ 一鍵加入 Gemini 技能」與「🧩 Chrome 擴充套件」兩條無限免費出題路線
 */
export function ExtensionBanner({ className }: { className?: string }) {
  const { toast } = useToast();
  const onOpenSkill = () => {
    trackGuideClick('banner', 'skill');
    toast({ ...GEMINI_SKILL_TOAST });
  };

  return (
    <>
      {/* 手機／小平板版：直接主打免安裝的 Gemini 一鍵技能 */}
      <div
        className={cn(
          'flex md:hidden flex-col gap-3',
          'bg-card border-neo rounded-[20px] shadow-neo px-4 py-4 text-ink',
          className
        )}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 bg-sage border-neo rounded-full px-3 py-0.5 text-xs font-extrabold">
            ✨ Gemini 技能・免下載免金鑰
          </span>
        </div>
        <p className="text-sm leading-relaxed m-0">
          點一下分享連結自動跳轉，<b>10 秒變成你自己的 Gemini 出題技能</b>，不受每天 3 次限制，手機平板也能用！
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={GEMINI_SKILL_SHARE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(btn, 'bg-sage !px-4 !py-2 text-sm')}
            onClick={onOpenSkill}
          >
            ✨ 一鍵加入我的 Gemini
          </a>
          <a
            href={PAGAMO_GEMINI_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(btn, 'bg-card !px-3.5 !py-2 text-sm')}
            onClick={() => trackGuideClick('banner', 'skill-guide')}
          >
            📥 題組下載器
          </a>
        </div>
      </div>

      {/* 平板／筆電版（768～1535px）：左文右鈕，空間充裕不擠成窄欄 */}
      <div
        className={cn(
          'hidden md:flex 2xl:hidden items-center justify-between gap-4 flex-wrap',
          'bg-card border-neo rounded-[20px] shadow-neo px-5 py-4 text-ink',
          className
        )}
      >
        <div className="flex-1 min-w-[20rem] flex flex-col gap-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 bg-sage border-neo rounded-full px-3 py-0.5 text-xs font-extrabold">
              🚀 無限免費出題兩大法寶
            </span>
            <span className="text-sm font-bold text-muted-foreground">不受每天 3 次共用額度限制</span>
          </div>
          <p className="text-base leading-snug m-0">
            可<b>一鍵加入 Gemini 技能</b>（免下載、免金鑰，直接跳轉變成自己的），或安裝 <b>Chrome 擴充套件</b>截圖讀全文、一鍵送 PaGamO。
          </p>
        </div>
        <div className="flex gap-2 flex-wrap shrink-0">
          <a
            href={GEMINI_SKILL_SHARE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(btn, 'bg-sage !px-4 !py-2')}
            onClick={onOpenSkill}
          >
            ✨ 一鍵加入 Gemini 技能
          </a>
          <a
            href={EXTENSION_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(btn, 'bg-lemon !px-4 !py-2')}
            onClick={() => trackGuideClick('banner', 'store')}
          >
            🧩 免費加到 Chrome
          </a>
          <Link
            href="/extension/"
            className={cn(btn, 'bg-card !px-4 !py-2')}
            onClick={() => trackGuideClick('banner', 'install')}
          >
            看擴充說明
          </Link>
        </div>
      </div>
    </>
  );
}
