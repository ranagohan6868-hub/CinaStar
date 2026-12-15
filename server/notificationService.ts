import {
  AdminNotification,
  NotificationCategory,
  UserNotification,
} from '../src/types/platform';
import type { DatabaseState } from './store';
import { broadcastSync } from './syncEvents';

function cleanNotifText(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeNotificationUrl(url: unknown): string | null {
  if (!url) return null;
  const raw = cleanNotifText(url, 255);
  if (!raw) return null;
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  return null;
}

function hasEventKey(db: DatabaseState, eventKey?: string | null): boolean {
  if (!eventKey) return false;
  return db.notificationEvents.some((ev) => ev.eventKey === eventKey);
}

function recordEventKey(
  db: DatabaseState,
  eventKey: string | null | undefined,
  eventType: string,
  recipientScope: 'user' | 'admin' | 'both',
): void {
  if (!eventKey) return;
  db.notificationEvents.unshift({
    id: db.nextIds.notificationEvent++,
    eventKey: cleanNotifText(eventKey, 160),
    eventType: cleanNotifText(eventType, 80),
    recipientScope,
    createdAt: new Date().toISOString(),
  });
  if (db.notificationEvents.length > 1200) {
    db.notificationEvents.length = 1200;
  }
}

export function notifyUser(
  db: DatabaseState,
  opts: {
    userId: number;
    title: string;
    message: string;
    category: NotificationCategory;
    severity?: 'info' | 'success' | 'warning' | 'critical';
    actionUrl?: string | null;
    eventKey?: string | null;
    broadcast?: boolean;
  },
): UserNotification | null {
  if (opts.eventKey && hasEventKey(db, opts.eventKey)) {
    return null;
  }
  const now = new Date().toISOString();
  const item: UserNotification = {
    id: db.nextIds.notification++,
    userId: opts.userId,
    title: cleanNotifText(opts.title, 160),
    message: cleanNotifText(opts.message, 500),
    category: opts.category,
    severity: opts.severity || 'info',
    actionUrl: sanitizeNotificationUrl(opts.actionUrl),
    eventKey: opts.eventKey ? cleanNotifText(opts.eventKey, 160) : null,
    isRead: false,
    createdAt: now,
  };
  db.notifications.unshift(item);
  if (db.notifications.length > 2500) {
    db.notifications.length = 2500;
  }
  if (opts.eventKey) {
    recordEventKey(db, opts.eventKey, opts.category, 'user');
  }
  if (opts.broadcast !== false) {
    broadcastSync('notifications', { scope: 'user', userId: opts.userId });
  }
  return item;
}

export function notifyAdmins(
  db: DatabaseState,
  opts: {
    title: string;
    message: string;
    category: AdminNotification['category'];
    severity?: 'info' | 'success' | 'warning' | 'critical';
    actionSection?: string | null;
    actionTargetId?: string | null;
    actorEmail?: string | null;
    eventKey?: string | null;
    broadcast?: boolean;
  },
): AdminNotification | null {
  if (opts.eventKey && hasEventKey(db, opts.eventKey)) {
    return null;
  }
  const now = new Date().toISOString();
  const item: AdminNotification = {
    id: db.nextIds.adminNotification++,
    category: opts.category,
    severity: opts.severity || 'info',
    title: cleanNotifText(opts.title, 160),
    message: cleanNotifText(opts.message, 600),
    actionSection: opts.actionSection ? cleanNotifText(opts.actionSection, 64) : null,
    actionTargetId: opts.actionTargetId ? cleanNotifText(opts.actionTargetId, 120) : null,
    actorEmail: opts.actorEmail ? cleanNotifText(opts.actorEmail, 191) : null,
    eventKey: opts.eventKey ? cleanNotifText(opts.eventKey, 160) : null,
    isRead: false,
    createdAt: now,
  };
  db.adminNotifications.unshift(item);
  if (db.adminNotifications.length > 1000) {
    db.adminNotifications.length = 1000;
  }
  if (opts.eventKey) {
    recordEventKey(db, opts.eventKey, opts.category, 'admin');
  }
  if (opts.broadcast !== false) {
    broadcastSync('notifications', { scope: 'admin' });
  }
  return item;
}

export function broadcastAnnouncementNotification(
  db: DatabaseState,
  opts: {
    title: string;
    message: string;
    audience: 'all' | 'premium' | 'standard';
    actionUrl?: string | null;
    actorEmail: string;
  },
): { recipientsCount: number } {
  const now = new Date().toISOString();
  const title = cleanNotifText(opts.title, 160);
  const message = cleanNotifText(opts.message, 500);
  const actionUrl = sanitizeNotificationUrl(opts.actionUrl) || '/user';
  const batchKey = `broadcast:${Date.now()}`;

  const recipients = db.users.filter((u) => {
    if (u.deletedAt || u.status !== 'active') return false;
    if (opts.audience === 'premium') return u.role === 'premium_user';
    if (opts.audience === 'standard') return u.role === 'standard_user';
    return true;
  });

  for (const recipient of recipients) {
    db.notifications.unshift({
      id: db.nextIds.notification++,
      userId: recipient.id,
      title,
      message,
      category: 'announcement',
      severity: 'info',
      actionUrl,
      eventKey: `${batchKey}:${recipient.id}`,
      isRead: false,
      createdAt: now,
    });
  }
  if (db.notifications.length > 2500) {
    db.notifications.length = 2500;
  }

  recordEventKey(db, batchKey, 'admin_broadcast', 'both');
  notifyAdmins(db, {
    title: `Broadcast Sent (${recipients.length} users)`,
    message: `${title} — sent to ${opts.audience} members by ${opts.actorEmail}.`,
    category: 'announcement',
    severity: 'success',
    actionSection: 'notification-center',
    actorEmail: opts.actorEmail,
    broadcast: false,
  });

  broadcastSync('notifications', { scope: 'all' });
  return { recipientsCount: recipients.length };
}
