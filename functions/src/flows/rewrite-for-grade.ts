// 依年級改寫文章：先把原文（或圖片中的文章）改寫成適合指定年級閱讀的版本，
// 再交給 generate-from-text 依同一個年級出題。
// ⚠️ 修改這裡的提示詞時，記得同步改擴充套件的 extension/lib/prompt.js（npm test 會檢查）。
import type { TokenUsage } from '../quota-pool';
import { z } from 'genkit';
import { ai } from '../genkit';
import GRADE_LEVELS from './grade-levels.json';

export const GRADE_IDS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
export type GradeId = (typeof GRADE_IDS)[number];

export function isGradeId(v: unknown): v is GradeId {
  return typeof v === 'string' && (GRADE_IDS as readonly string[]).includes(v);
}

export function gradeInfo(id: GradeId) {
  const g = GRADE_LEVELS.find((x) => x.id === id)!;
  return {
    gradeLabel: g.label,
    // 七到九年級（國中）改用國中國文老師的角色（2026-12-04）
    teacherRole: g.stage === '國中' ? '國中國文老師' : '國小國語文老師',
    gradeRewriteGuide: g.rewrite.map((l) => `- ${l}`).join('\n'),
    gradeQuestionGuide: g.questions.map((l) => `- ${l}`).join('\n'),
  };
}

const RewriteOutputSchema = z.object({
  title: z.string(),
  articleContent: z.string(),
});
export type RewriteOutput = z.infer<typeof RewriteOutputSchema>;

const TextInputSchema = z.object({ text: z.string() });
const ImagesInputSchema = z.object({ photoDataUris: z.array(z.string()) });

const textRewritePrompt = ai.definePrompt({
  name: 'rewriteTextForGradePrompt',
  model: 'googleai/gemini-3.5-flash-lite',
  // 2026-11-15 省錢：關閉思考（思考字詞按輸出價計費），出題品質由提示詞與結構化輸出把關
  config: { thinkingConfig: { thinkingLevel: 'MINIMAL' } },
  input: { schema: TextInputSchema },
  output: { schema: RewriteOutputSchema },
  prompt: `# 📥 原始文章

<ARTICLE>
{{{text}}}
</ARTICLE>

---

你是{{teacherRole}}，擅長把文章改寫成適合不同年級學生閱讀的版本。

請把上方 <ARTICLE> 標籤之間的文章，改寫成適合「{{gradeLabel}}」學生閱讀的版本。

# 🎯 {{gradeLabel}}的改寫標準

{{{gradeRewriteGuide}}}

# 🚨 改寫鐵律

1. **只能改寫，不能編造**：保留原文的主題、主要人物、事件順序與重要事實；不可加入原文沒有的事實、人物、數字或結論。
2. **長度跟著原文**：原文比建議字數短時，維持原本長度，不要為了湊字數增加內容；原文太長時，保留主線，刪去枝節。
3. **一定要分段**：依內容分成數段，每段 2～4 句；articleContent 裡段落之間要放一個空白行（兩個換行字元）。不要加標題符號、項目符號、括號註解或改寫說明。
4. **語言**：原文是中文就用繁體中文（台灣常用語彙）改寫；原文是英文就用英文改寫，字彙與句型配合年級調整難度。
5. **title**：沿用原文的標題；原文沒有標題時，取一個 15 字以內的標題。

請輸出符合 schema 的 JSON 物件：title 是標題，articleContent 是改寫後的全文。
`,
});

const imagesRewritePrompt = ai.definePrompt({
  name: 'rewriteImagesForGradePrompt',
  model: 'googleai/gemini-3.5-flash-lite',
  // 2026-11-15 省錢：關閉思考（思考字詞按輸出價計費），出題品質由提示詞與結構化輸出把關
  config: { thinkingConfig: { thinkingLevel: 'MINIMAL' } },
  input: { schema: ImagesInputSchema },
  output: { schema: RewriteOutputSchema },
  prompt: `# 📥 原始文章圖片

{{#each photoDataUris}}{{media url=this}}{{/each}}

---

你是{{teacherRole}}，擅長把文章改寫成適合不同年級學生閱讀的版本。

請先仔細辨識上方圖片中的文章文字（略過頁首、頁尾、頁碼和廣告），再把這篇文章改寫成適合「{{gradeLabel}}」學生閱讀的版本。

# 🎯 {{gradeLabel}}的改寫標準

{{{gradeRewriteGuide}}}

# 🚨 改寫鐵律

1. **只能改寫，不能編造**：保留原文的主題、主要人物、事件順序與重要事實；不可加入原文沒有的事實、人物、數字或結論。
2. **長度跟著原文**：原文比建議字數短時，維持原本長度，不要為了湊字數增加內容；原文太長時，保留主線，刪去枝節。
3. **一定要分段**：依內容分成數段，每段 2～4 句；articleContent 裡段落之間要放一個空白行（兩個換行字元）。不要加標題符號、項目符號、括號註解或改寫說明。
4. **語言**：原文是中文就用繁體中文（台灣常用語彙）改寫；原文是英文就用英文改寫，字彙與句型配合年級調整難度。
5. **title**：沿用原文的標題；原文沒有標題時，取一個 15 字以內的標題。

請輸出符合 schema 的 JSON 物件：title 是標題，articleContent 是改寫後的全文。
`,
});

export async function runRewriteForGrade(
  input: { text: string; grade: GradeId } | { photoDataUris: string[]; grade: GradeId },
  onUsage?: (u: TokenUsage) => void
): Promise<RewriteOutput> {
  const info = gradeInfo(input.grade);
  const response =
    'text' in input
      ? await textRewritePrompt({ text: input.text, ...info } as any)
      : await imagesRewritePrompt({ photoDataUris: input.photoDataUris, ...info } as any);
  onUsage?.(response.usage ?? {});
  const output = response.output;
  if (!output || !output.articleContent?.trim()) {
    throw new Error('AI 沒有成功改寫文章，請再試一次。');
  }
  return { title: output.title?.trim() || '', articleContent: ensureParagraphs(output.articleContent) };
}

/**
 * AI 偶爾會把全文擠成一整段（2026-11-14 正式站實測：二年級改寫 473 字完全沒換行）。
 * 沒有任何換行時，依句號等句尾每 3 句分一段，避免低年級學生讀一大塊字。
 * ⚠️ 擴充套件 extension/lib/prompt.js 的 ensureParagraphs 要保持相同邏輯。
 */
export function ensureParagraphs(text: string): string {
  const t = text.trim().replace(/\r\n/g, '\n');
  if (t.includes('\n') || t.length < 120) return t;
  const sentences = t.match(/[^。！？!?]+[。！？!?]+[」』"]?|[^。！？!?]+$/g) ?? [t];
  const paras: string[] = [];
  for (let i = 0; i < sentences.length; i += 3) paras.push(sentences.slice(i, i + 3).join('').trim());
  return paras.filter(Boolean).join('\n\n');
}
