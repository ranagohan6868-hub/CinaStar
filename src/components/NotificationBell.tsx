import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { AdminSection } from '../types/catalog';
import { AdminNotification, UserNotification } from '../types/platform';

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return iso.slice(0, 10);
}

interface NotificationBellProps {
  scope: 'user' | 'admin';
  onOpenUserNotifications?: () => void;
  onNavigateAdminSection?: (section: AdminSection) => void;
  onNavigateUrl?: (url: string) => void;
}

export const NotificationBell: React.FC<NotificationBellProps> = ({
  scope,
  onOpenUserNotifications,
  onNavigateAdminSection,
  onNavigateUrl,
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Array<UserNotification | AdminNotification>>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      if (scope === 'admin') {
        const res = await api.adminGetNotifications();
        setItems(res.notifications || []);
        setUnreadCount(res.unreadCount || 0);
      } else {
        const res = await api.getUserNotifications();
        setItems(res.notifications || []);
        setUnreadCount(res.unreadCount || 0);
      }
    } catch {
      // ignore background fetch errors
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    const onSync = () => {
      void loadNotifications();
    };
    window.addEventListener('cinastar:notifications-sync', onSync);
    return () => {
      window.removeEventListener('cinastar:notifications-sync', onSync);
    };
  }, [loadNotifications]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleMarkAllRead = async () => {
    try {
      if (scope === 'admin') await api.adminMarkAllNotificationsRead();
      else await api.markNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
    } catch {
      // ignore
    }
  };

  const handleItemClick = async (item: UserNotification | AdminNotification) => {
    if (!item.isRead) {
      try {
        if (scope === 'admin') await api.adminMarkNotificationRead(item.id);
        else await api.markSingleNotificationRead(item.id);
        setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        // ignore
      }
    }
    setOpen(false);
    if (scope === 'admin') {
      const adminItem = item as AdminNotification;
      if (adminItem.actionSection && onNavigateAdminSection) {
        onNavigateAdminSection(adminItem.actionSection as AdminSection);
      } else if (onNavigateAdminSection) {
        onNavigateAdminSection('notification-center');
      }
    } else {
      const userItem = item as UserNotification;
      if (userItem.actionUrl && onNavigateUrl) {
        onNavigateUrl(userItem.actionUrl);
      } else if (onOpenUserNotifications) {
        onOpenUserNotifications();
      }
    }
  };

  const handleDeleteItem = async (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    try {
      if (scope === 'admin') await api.adminDeleteNotification(id);
      else await api.deleteUserNotification(id);
      setItems((prev) => {
        const target = prev.find((n) => n.id === id);
        if (target && !target.isRead) {
          setUnreadCount((c) => Math.max(0, c - 1));
        }
        return prev.filter((n) => n.id !== id);
      });
      window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
    } catch {
      // ignore
    }
  };

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadNotifications();
        }}
        className="relative inline-flex items-center justify-center w-9 h-9 rounded bg-dark-surface-container text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary transition-colors"
      >
        <span className="material-symbols-outlined text-title-md" aria-hidden="true">
          notifications
        </span>
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-dark-primary text-dark-on-primary font-label text-[10px] leading-[18px] text-center font-bold tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications dropdown"
          className="absolute right-0 top-11 z-50 w-80 sm:w-96 max-w-[calc(100vw-2rem)] rounded-lg bg-dark-surface-container border border-dark-outline-variant shadow-2xl overflow-hidden flex flex-col"
        >
          <div className="px-3.5 py-2.5 border-b border-dark-outline-variant bg-dark-surface-container-low flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-title text-title-sm text-dark-on-surface">
                {scope === 'admin' ? 'Admin Alerts' : 'Notifications'}
              </span>
              {unreadCount > 0 && (
                <span className="font-label text-label-sm text-dark-primary tabular-nums">
                  · {unreadCount} unread
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="font-label text-label-sm text-dark-primary hover:underline whitespace-nowrap"
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-dark-outline-variant/60">
            {loading && items.length === 0 ? (
              <div className="p-4 text-center font-body text-body-sm text-dark-on-surface-variant">
                Loading alerts...
              </div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center font-body text-body-sm text-dark-on-surface-variant">
                No notifications yet.
              </div>
            ) : (
              items.slice(0, 15).map((item) => {
                const severityColor =
                  item.severity === 'critical'
                    ? 'text-dark-error'
                    : item.severity === 'warning'
                      ? 'text-accent-gold'
                      : item.severity === 'success'
                        ? 'text-emerald-400'
                        : 'text-dark-primary';
                return (
                  <div
                    key={item.id}
                    className={`w-full px-3.5 py-2.5 flex items-start justify-between gap-2 hover:bg-dark-surface-container-high/50 transition-colors ${
                      item.isRead ? 'opacity-80' : 'bg-dark-primary/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleItemClick(item)}
                      className="flex-1 min-w-0 text-left flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-title text-body-sm font-semibold text-dark-on-surface truncate">
                          {!item.isRead && <span className="inline-block w-1.5 h-1.5 rounded-full bg-dark-primary mr-1.5 align-middle" />}
                          {item.title}
                        </span>
                        <span className="font-label text-[10px] text-dark-on-surface-variant shrink-0 tabular-nums">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </div>
                      <p className="font-body text-label-sm text-dark-on-surface-variant line-clamp-2">
                        {item.message}
                      </p>
                      <span className={`font-label text-[10px] uppercase ${severityColor}`}>
                        {item.category}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteItem(e, item.id)}
                      aria-label={`Archive notification ${item.title}`}
                      className="mt-0.5 p-1 rounded text-dark-on-surface-variant hover:text-dark-error hover:bg-dark-surface-container shrink-0"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="px-3.5 py-2 border-t border-dark-outline-variant bg-dark-surface-container-low flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                if (scope === 'admin') {
                  onNavigateAdminSection?.('notification-center');
                } else {
                  onOpenUserNotifications?.();
                }
              }}
              className="w-full py-1 text-center font-label text-label-sm text-dark-primary hover:underline"
            >
              {scope === 'admin' ? 'Open Notification Center & Broadcasts' : 'View All Notifications'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
