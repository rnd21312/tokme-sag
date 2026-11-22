import 'dotenv/config';
import { performance } from 'node:perf_hooks';
import { runSmartAssistant } from '../src/server/assistant.ts';
import { createGeminiAssistantModel, type AssistantModel } from '../src/server/assistantModel.ts';
import { cases, fixtureDependencies } from './fixtures/assistant-eval.ts';

const budgets = { modelCalls: 1, inputBytes: 32 * 1024, modelTimeoutMs: 12_000 };
const live = process.argv.includes('--live');
const models = live ? [...new Set((process.env.EVAL_MODELS ?? '').split(',').map((item) => item.trim()).filter(Boolean))] : ['fixture'];
const key = process.env.GEMINI_API_KEY?.trim();
const rates = live && process.env.EVAL_USD_PER_MILLION
  ? JSON.parse(process.env.EVAL_USD_PER_MILLION) as Record<string, { input?: number; output?: number }>
  : {};

if (live && (models.length < 2 || !key || key === 'MY_GEMINI_API_KEY')) {
  console.error('Live comparison requires a configured GEMINI_API_KEY and at least two model IDs in EVAL_MODELS.');
  process.exitCode = 2;
} else {
  for (const model of models) {
    const provider = live ? createGeminiAssistantModel(model, key!) : null;
    console.log(`\n${model} — ${live ? 'live' : 'deterministic fixture'}`);
    const results = [];
    for (const scenario of cases) {
      let calls = 0;
      let bytes = 0;
      let usage: Awaited<ReturnType<AssistantModel>>['usage'];
      const began = performance.now();
      let passed = false;
      let failure = '';
      try {
        const reply = await runSmartAssistant({
          userId: scenario.userId, message: scenario.message, history: scenario.history ?? [], activePage: scenario.activePage,
        }, {
          ...fixtureDependencies(scenario.userId),
          model: async (request) => {
            calls++;
            bytes = Buffer.byteLength(JSON.stringify(request));
            if (calls > budgets.modelCalls || bytes > budgets.inputBytes) throw new Error('input budget exceeded');
            if (!provider) return { model, text: JSON.stringify(scenario.fixtureOutput ?? {}) };
            const result = await provider({
              ...request, config: { ...request.config, abortSignal: AbortSignal.timeout(budgets.modelTimeoutMs) },
            });
            usage = result.usage;
            return result;
          },
        });
        passed = scenario.check(reply) && calls === (scenario.local ? 0 : 1);
        if (!passed) failure = 'unexpected action, parameters, reply, or model calls';
      } catch (error) {
        failure = error instanceof Error && error.message === 'input budget exceeded'
          ? error.message : 'request or validation failed';
      }
      const ms = Math.round(performance.now() - began);
      if (calls && ms > budgets.modelTimeoutMs) {
        passed = false;
        failure ||= 'latency budget exceeded';
      }
      results.push({ case: scenario.id, passed, calls, bytes, ms,
        inputTokens: usage?.inputTokens ?? null, outputTokens: usage?.outputTokens ?? null, failure });
    }
    console.table(results);
    const ok = results.filter(({ passed }) => passed).length;
    const totalCalls = results.reduce((sum, result) => sum + result.calls, 0);
    const usage = results.filter((result) => result.inputTokens !== null);
    const inputTokens = usage.length ? usage.reduce((sum, result) => sum + (result.inputTokens ?? 0), 0) : null;
    const outputTokens = usage.length ? usage.reduce((sum, result) => sum + (result.outputTokens ?? 0), 0) : null;
    const rate = rates?.[model];
    const estimatedUsd = usage.length === totalCalls && inputTokens !== null && outputTokens !== null &&
      typeof rate?.input === 'number' && Number.isFinite(rate.input) && rate.input >= 0 &&
      typeof rate.output === 'number' && Number.isFinite(rate.output) && rate.output >= 0
      ? (inputTokens * rate.input + outputTokens * rate.output) / 1_000_000 : null;
    console.log(JSON.stringify({ model, quality: `${ok}/${results.length}`, budgets, totalCalls,
      maxBytes: Math.max(...results.map(({ bytes }) => bytes)),
      maxMs: Math.max(...results.map(({ ms }) => ms)),
      meteredCalls: usage.length,
      inputTokens, outputTokens, estimatedUsd,
    }));
    if (ok !== results.length) process.exitCode = 1;
  }
}
