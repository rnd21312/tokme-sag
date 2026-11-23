import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';
import { passwordSession, passwordUserUid } from '../server/passwordAuth.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  passwordUserId?: string;
  dbUser?: {
    id: number;
    uid: string;
    email: string;
    displayName: string | null;
    bootstrapped: boolean;
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  let session: Awaited<ReturnType<typeof passwordSession>>;
  try {
    session = await passwordSession(req.headers);
  } catch (error) {
    console.error('Password session lookup failed:', error);
    return res.status(503).json({ error: 'سرویس ورود موقتاً در دسترس نیست.' });
  }
  let identity: { uid: string; email: string; name: string | null };
  if (session) {
    req.passwordUserId = session.user.id;
    identity = { uid: passwordUserUid(session.user.id), email: session.user.email, name: session.user.name };
  } else {
    const match = req.headers.authorization?.match(/^Bearer (\S+)$/);
    if (!match) return res.status(401).json({ error: 'ابتدا وارد حساب خود شوید.' });
    try {
      const token = await adminAuth.verifyIdToken(match[1]);
      req.user = token;
      identity = { uid: token.uid, email: token.email || `${token.uid}@unknown.local`, name: token.name || null };
    } catch {
      return res.status(401).json({ error: 'توکن احراز هویت نامعتبر یا منقضی شده است.' });
    }
  }
  try {
    req.dbUser = await getOrCreateUser(identity.uid, identity.email, identity.name);
  } catch {
    return res.status(503).json({ error: 'پایگاه دادهٔ حساب در دسترس نیست.' });
  }
  return next();
};
