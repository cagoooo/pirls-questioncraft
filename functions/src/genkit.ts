// 保留既有提示詞模板，透過官方 SDK 呼叫 Gemini；不再載入 Genkit 舊版相依套件。
import { randomBytes } from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, type Part } from '@google/genai';
import Handlebars from 'handlebars';
import { z } from 'zod';

type PromptDefinition<T extends z.ZodType> = {
  name: string;
  model: string;
  config: { thinkingConfig: { thinkingLevel: 'MINIMAL' } };
  input: { schema: z.ZodType };
  output: { schema: T };
  prompt: string;
};

export const ai = {
  definePrompt<T extends z.ZodType>(definition: PromptDefinition<T>) {
    const template = Handlebars.compile(definition.prompt);
    return async (input: Record<string, unknown>): Promise<{ output: z.infer<T>; usage: { inputTokens?: number; outputTokens?: number; thoughtsTokens?: number } }> => {
      definition.input.schema.parse(input);
      const marker = `PIRLS_MEDIA_${randomBytes(16).toString('hex')}_`;
      const photos: Part[] = [];
      const rendered = template(input, { helpers: {
        media: (options: Handlebars.HelperOptions) => {
          const url = options.hash.url;
          const match = typeof url === 'string' && /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(url);
          if (!match) throw new Error('圖片格式無效，請重新選擇圖片。');
          const index = photos.push({ inlineData: { mimeType: match[1], data: match[2].replace(/\s/g, '') } }) - 1;
          return new Handlebars.SafeString(`${marker}${index}END`);
        },
      } });
      const parts: Part[] = [];
      const pattern = new RegExp(`${marker}(\\d+)END`, 'g');
      let position = 0;
      for (const match of rendered.matchAll(pattern)) {
        const index = match.index!;
        if (index > position) parts.push({ text: rendered.slice(position, index) });
        parts.push(photos[Number(match[1])]);
        position = index + match[0].length;
      }
      if (position < rendered.length) parts.push({ text: rendered.slice(position) });
      const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await client.models.generateContent({
        model: definition.model.replace(/^googleai\//, ''),
        contents: [{ role: 'user', parts }],
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseJsonSchema: z.toJSONSchema(definition.output.schema),
        },
      });
      if (!response.text) throw new Error('AI 沒有回傳內容，請再試一次。');
      return {
        output: definition.output.schema.parse(JSON.parse(response.text)),
        usage: {
          inputTokens: response.usageMetadata?.promptTokenCount,
          outputTokens: response.usageMetadata?.candidatesTokenCount,
          thoughtsTokens: response.usageMetadata?.thoughtsTokenCount,
        },
      };
    };
  },
};
