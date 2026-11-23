import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { mock } from 'node:test';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import type { DecodedIdToken } from 'firebase-admin/auth';
import type { AddressInfo } from 'node:net';
import { Pool } from 'pg';
import { createServer, type ViteDevServer } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import * as schema from '../../src/db/schema.ts';

const migratedTables = new Set([
  'assistantTurns', 'assistantMemories', 'habitReminderPlans', 'wakeCheckIns', 'habitReminderDeliveries',
  'customPages', 'customRecords', 'receivablePayments',
]);

function modelFixture(prompt: string, content: string) {
  if (prompt.includes('مسواک شب') && prompt.includes('تغییر بده')) return {
    reply: 'ویرایش آمادهٔ تأیید است.', hasProposedAction: true, actionType: 'edit_record', recordKind: 'habit',
    recordName: 'مسواک شب', recordChanges: [{ field: 'title', textValue: 'مسواک قبل خواب' }],
  };
  if (prompt.includes('مسواک قبل خواب') && prompt.includes('حذف کن')) return {
    reply: 'حذف آمادهٔ تأیید است.', hasProposedAction: true, actionType: 'delete_record',
    recordKind: 'habit', recordName: 'مسواک قبل خواب',
  };
  if (prompt.includes('مسواک')) return {
    reply: 'یادآوری مسواک آمادهٔ تأیید است.', hasProposedAction: true, actionType: 'create_habit',
    taskTitle: 'مسواک شب', habitFrequency: 'daily', habitTrigger: 'fixed', taskTime: '23:00',
  };
  if (prompt.includes('طلب') && prompt.includes('پرداخت')) {
    const id = Number(prompt.match(/ردیف (\d+)/u)?.[1]);
    if (!content.includes(`"recordId":${id}`)) throw new Error('Fixture: scoped record absent from model context');
    return { reply: 'پرداخت آمادهٔ تأیید است.', hasProposedAction: true, actionType: 'record_receivable_payment',
      workspaceRecordId: id, amountToman: 700_000 };
  }
  throw new Error('Unexpected fixture model call');
}

export async function startAcceptanceServer() {
  const pg = await PGlite.create();
  const socket = new PGLiteSocketServer({ db: pg, host: '127.0.0.1', port: 0, maxConnections: 1 });
  const cacheDir = await mkdtemp(join(tmpdir(), 'tokme-acceptance-'));
  const envNames = ['AVALAI_API_KEY', 'BETTER_AUTH_URL', 'BETTER_AUTH_SECRET', 'DATABASE_URL'] as const;
  const previousEnv = envNames.map((name) => process.env[name]);
  let vite: ViteDevServer | undefined;
  let http: Server | undefined;
  const originalFetch = globalThis.fetch;
  let restoreAuth: (() => void) | undefined;

  const close = async () => {
    globalThis.fetch = originalFetch;
    envNames.forEach((name, index) => {
      const value = previousEnv[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
    restoreAuth?.();
    if (http) {
      http.closeAllConnections();
      await new Promise<void>((done) => http!.close(() => done()));
    }
    await vite?.close();
    await globalThis._postgresPool?.end();
    globalThis._postgresPool = undefined;
    await socket.stop().catch(() => {});
    await pg.close();
    // Only the private cache created by mkdtemp is removed.
    const candidate = resolve(cacheDir);
    if (candidate.startsWith(resolve(tmpdir(), 'tokme-acceptance-'))) {
      await rm(candidate, { recursive: true, force: true });
    }
  };

  try {
    const baseline = Object.fromEntries(Object.entries(schema).filter(([name]) => !migratedTables.has(name)));
    const bootstrap = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(baseline));
    await pg.exec(bootstrap.join('\n'));
    for (const migration of [
      '001_assistant_turns.sql', '002_memory_and_habit_reminders.sql', '003_custom_pages.sql', '004_password_auth.sql',
    ]) {
      await pg.exec(await readFile(new URL(`../../drizzle/manual/${migration}`, import.meta.url), 'utf8'));
    }
    await socket.start();
    const connectionString = 'postgresql://postgres@' + socket.getServerConn() + '/postgres';
    globalThis._postgresPool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
    const { adminAuth } = await import('../../src/lib/firebase-admin.ts');
    const authStub = mock.method(adminAuth, 'verifyIdToken', async (token: string): Promise<DecodedIdToken> => {
      const uid = token === 'fixture-student' ? 'student' : token === 'fixture-merchant' ? 'merchant' : null;
      if (!uid) throw new Error('Unknown test identity');
      return {
        uid, sub: uid, email: `${uid}@example.test`, name: uid, aud: 'local-fixtures', iss: 'local-fixtures',
        exp: 0, iat: 0, auth_time: 0, firebase: { identities: {}, sign_in_provider: uid === 'merchant' ? 'github.com' : 'google.com' },
      };
    });
    restoreAuth = () => authStub.mock.restore();
    process.env.AVALAI_API_KEY = 'acceptance-fixture';
    globalThis.fetch = async (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.hostname === '127.0.0.1') return originalFetch(input, options);
      if (url.href !== 'https://api.avalai.ir/v1/chat/completions') throw new Error('External network disabled in acceptance test');
      const source = input instanceof Request ? await input.clone().text() : String(options?.body ?? '');
      const modelInput = JSON.parse(source) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
        response_format?: { type: string };
      };
      if (modelInput.model !== 'deepseek-flash' || modelInput.response_format?.type !== 'json_object') {
        throw new Error('Expected DeepSeek Flash JSON output');
      }
      const prompt = modelInput.messages.at(-1)?.content ?? '';
      const context = modelInput.messages.find(({ role }) => role === 'system')?.content ?? '';
      return Response.json({ choices: [{ message: { content: JSON.stringify(modelFixture(prompt, context)) }, finish_reason: 'stop' }] });
    };
    const { createApiApp } = await import('../../src/server/app.ts');
    const app = createApiApp();
    vite = await createServer({
      configFile: false,
      cacheDir,
      plugins: [react(), tailwindcss(), VitePWA()],
      resolve: { alias: [{ find: /^firebase\/auth$/, replacement: fileURLToPath(new URL('./browser-auth.ts', import.meta.url)) }] },
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    http = app.listen(0, '127.0.0.1');
    await once(http, 'listening');
    const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    process.env.BETTER_AUTH_URL = origin;
    process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex');
    process.env.DATABASE_URL = connectionString;
    return { origin, close };
  } catch (err) {
    await close();
    throw err;
  }
}
