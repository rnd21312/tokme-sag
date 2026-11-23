import { GoogleGenAI, type GenerateContentParameters } from '@google/genai';

type ModelRequest = {
  contents: { role: 'user' | 'model'; parts: { text: string }[] }[];
  config: NonNullable<GenerateContentParameters['config']> & { systemInstruction: string };
};
export type AssistantModel = (request: ModelRequest) => Promise<{
  text: string; model: string; usage?: { inputTokens: number; outputTokens: number };
}>;

export function createGeminiAssistantModel(model: string, apiKey: string, useAvalAI = false): AssistantModel {
  const client = new GoogleGenAI({
    apiKey,
    ...(useAvalAI && { httpOptions: { baseUrl: 'https://api.avalai.ir', apiVersion: 'v1beta' } }),
  });
  return async (request) => {
    const response = await client.models.generateContent({ ...request, model });
    const metadata = response.usageMetadata;
    const usage = metadata?.promptTokenCount === undefined ? undefined : {
      inputTokens: metadata.promptTokenCount,
      outputTokens: (metadata.candidatesTokenCount ?? 0) + (metadata.thoughtsTokenCount ?? 0),
    };
    return { text: response.text?.trim() ?? '', model, usage };
  };
}

export function createDeepSeekAssistantModel(apiKey: string): AssistantModel {
  const model = 'deepseek-flash';
  return async ({ contents, config }) => {
    const system = `${config.systemInstruction}\nReturn one JSON object following this schema: ${JSON.stringify(config.responseSchema)}`;
    const response = await fetch('https://api.avalai.ir/v1/chat/completions', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      signal: config.abortSignal ?? AbortSignal.timeout(15_000),
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          ...contents.map(({ role, parts }) => ({
            role: role === 'model' ? 'assistant' : 'user',
            content: parts.map(({ text }) => text).join('\n'),
          })),
        ],
        response_format: { type: 'json_object' },
        thinking: { type: 'disabled' },
        max_tokens: 4200,
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`AvalAI DeepSeek request failed (HTTP ${response.status})`);
    }

    const completion = await response.json();
    const choice = completion?.choices?.[0];
    const text = typeof choice?.message?.content === 'string' ? choice.message.content.trim() : '';
    if (!text || choice.finish_reason === 'length' || choice.finish_reason === 'content_filter') {
      throw new Error('AvalAI DeepSeek did not return a complete response');
    }
    const { prompt_tokens: inputTokens, completion_tokens: outputTokens } = completion.usage ?? {};
    const usage = Number.isSafeInteger(inputTokens) && Number.isSafeInteger(outputTokens)
      ? { inputTokens, outputTokens } : undefined;
    return { text, model, usage };
  };
}

export const generateAssistantReply: AssistantModel = (request) => {
  const avalaiKey = process.env.AVALAI_API_KEY?.trim();
  if (avalaiKey) return createDeepSeekAssistantModel(avalaiKey)(request);
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('AVALAI_API_KEY or GEMINI_API_KEY is required');
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
  return createGeminiAssistantModel(model, apiKey)(request);
};
