import { betterAuth } from 'better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import type { IncomingHttpHeaders } from 'node:http';
import { pool } from '../db/index.ts';

function configurePasswordAuth(baseURL: string, secret: string) {
  return betterAuth({
    baseURL,
    secret,
    database: pool,
    emailAndPassword: { enabled: true, minPasswordLength: 12, maxPasswordLength: 128 },
    user: { modelName: 'app_auth_user' },
    session: { modelName: 'app_auth_session' },
    account: { modelName: 'app_auth_account', accountLinking: { enabled: false } },
    verification: { modelName: 'app_auth_verification' },
    rateLimit: { enabled: true, storage: 'database', modelName: 'app_auth_rate_limit' },
  });
}

let instance: ReturnType<typeof configurePasswordAuth> | undefined;

export function passwordAuthEnabled() {
  return Boolean(process.env.BETTER_AUTH_URL &&
    (process.env.BETTER_AUTH_SECRET?.length ?? 0) >= 32 &&
    (process.env.DATABASE_URL || (process.env.SQL_HOST && process.env.SQL_DB_NAME)));
}

export function passwordAuth() {
  if (!passwordAuthEnabled()) return null;
  return instance ??= configurePasswordAuth(process.env.BETTER_AUTH_URL!, process.env.BETTER_AUTH_SECRET!);
}

export const passwordUserUid = (id: string) => `password:${id}`;

export async function passwordSession(headers: IncomingHttpHeaders) {
  if (!headers.cookie) return null;
  return await passwordAuth()?.api.getSession({ headers: fromNodeHeaders(headers) }) ?? null;
}
