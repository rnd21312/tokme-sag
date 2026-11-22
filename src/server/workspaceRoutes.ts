import type { Express, Response } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';
import { positiveToman, workspaceId, workspaceTitle } from '../utils/workspaceValidation.ts';
import { addReceivablePayment, addWorkspaceRecord, getWorkspace, listWorkspaces, renameWorkspace } from './workspaces.ts';

function mutationError(res: Response, status: 'missing' | 'conflict' | 'invalid') {
  if (status === 'missing') return res.status(404).json({ error: 'صفحه یا مورد پیدا نشد.' });
  if (status === 'conflict') return res.status(409).json({ error: 'اطلاعات تغییر کرده است. صفحه را تازه کن و دوباره بررسی کن.' });
  return res.status(400).json({ error: 'مقادیر فرم را بررسی کن.' });
}

export function registerWorkspaceRoutes(app: Express) {
  app.get('/api/workspaces', async (req: AuthRequest, res) => {
    try {
      res.json({ pages: await listWorkspaces(req.dbUser!.id) });
    } catch {
      res.status(500).json({ error: 'فضاها در دسترس نیستند.' });
    }
  });
  app.get('/api/workspaces/:id', async (req: AuthRequest, res) => {
    const id = workspaceId(Number(req.params.id));
    if (!id) return mutationError(res, 'missing');
    try {
      const detail = await getWorkspace(req.dbUser!.id, id);
      return detail ? res.json(detail) : mutationError(res, 'missing');
    } catch {
      return res.status(500).json({ error: 'صفحه در دسترس نیست.' });
    }
  });
  app.patch('/api/workspaces/:id', async (req: AuthRequest, res) => {
    const id = workspaceId(Number(req.params.id));
    const version = workspaceId(req.body?.version);
    const title = workspaceTitle(req.body?.title);
    if (!id || !version || !title) return mutationError(res, 'invalid');
    try {
      const result = await renameWorkspace(req.dbUser!.id, id, version, title);
      return result.status === 'ok' ? res.json(result.page) : mutationError(res, result.status);
    } catch {
      return res.status(500).json({ error: 'ذخیرهٔ نام انجام نشد.' });
    }
  });
  app.post('/api/workspaces/:id/records', async (req: AuthRequest, res) => {
    const id = workspaceId(Number(req.params.id));
    if (!id) return mutationError(res, 'missing');
    try {
      const result = await addWorkspaceRecord(req.dbUser!.id, id, req.body?.values);
      return result.status === 'ok' ? res.status(201).json(result.record) : mutationError(res, result.status);
    } catch {
      return res.status(500).json({ error: 'ثبت مورد انجام نشد.' });
    }
  });
  app.post('/api/workspaces/:id/records/:recordId/payments', async (req: AuthRequest, res) => {
    const id = workspaceId(Number(req.params.id));
    const recordId = workspaceId(Number(req.params.recordId));
    const { amount, expectedRemaining, requestKey } = req.body ?? {};
    if (!id || !recordId || !positiveToman(amount) || !positiveToman(expectedRemaining) ||
      typeof requestKey !== 'string' || !/^[a-f0-9-]{36}$/i.test(requestKey)) return mutationError(res, 'invalid');
    try {
      const result = await addReceivablePayment(req.dbUser!.id, id, recordId, { amount, expectedRemaining, requestKey });
      return result.status === 'ok' ? res.json({ remaining: result.remaining }) : mutationError(res, result.status);
    } catch {
      return res.status(500).json({ error: 'ثبت پرداخت انجام نشد.' });
    }
  });
}
