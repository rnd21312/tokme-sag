import { GoogleGenAI, type GenerateContentParameters } from '@google/genai';

type ModelRequest = Omit<GenerateContentParameters, 'model'>;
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

export const generateAssistantReply: AssistantModel = (request) => {
  const avalaiKey = process.env.AVALAI_API_KEY?.trim();
  const configuredModel = process.env.GEMINI_MODEL?.trim();
  if (avalaiKey) {
    return createGeminiAssistantModel(configuredModel || 'gemini-3.5-flash-lite', avalaiKey, true)(request);
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing');
  return createGeminiAssistantModel(configuredModel || 'gemini-4-hydrogen', apiKey)(request);
};
