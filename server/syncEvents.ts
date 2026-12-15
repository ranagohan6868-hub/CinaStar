import crypto from 'crypto';
import type { Request, Response } from 'express';

export type SyncTopic = 'catalog' | 'categories' | 'site' | 'plans' | 'users' | 'access' | 'notifications' | 'all';

export interface SyncEventPayload {
  id: string;
  topic: SyncTopic;
  ts: string;
  details?: Record<string, unknown>;
}

const clients = new Set<Response>();

export function registerSseClient(req: Request, res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  clients.add(res);

  const hello: SyncEventPayload = {
    id: crypto.randomUUID(),
    topic: 'all',
    ts: new Date().toISOString(),
    details: { connected: true },
  };
  res.write(`event: hello\ndata: ${JSON.stringify(hello)}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(`: keepalive ${Date.now()}\n\n`);
    } catch {
      clearInterval(keepAlive);
      clients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    clients.delete(res);
  });
}

export function broadcastSync(topic: SyncTopic, details?: Record<string, unknown>): void {
  if (clients.size === 0) return;
  const payload: SyncEventPayload = {
    id: crypto.randomUUID(),
    topic,
    ts: new Date().toISOString(),
    details,
  };
  const frame = `event: sync\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
}

export function getActiveSyncSubscribersCount(): number {
  return clients.size;
}
