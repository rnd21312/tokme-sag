import { GoogleGenAI, type GenerateContentParameters } from '@google/genai';

type ModelRequest = Omit<GenerateContentParameters, 'model'>;
export type AssistantModel = (request: ModelRequest) => Promise<{
  text: string; model: string; usage?: { inputTokens: number; outputTokens: number };
}>;

export function createGeminiAssistantModel(model: string, apiKey: string): AssistantModel {
  const client = new GoogleGenAI({ apiKey });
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
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing');
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
  return createGeminiAssistantModel(model, apiKey)(request);
};
