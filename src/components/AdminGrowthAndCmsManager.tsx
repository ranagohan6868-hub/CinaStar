import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { AdminSection } from '../types/catalog';
import {
  AdminGrowthOverview,
  AdminNotification,
  AnalyticsIntegrationSettings,
  AnnouncementBarItem,
  CustomCssSettings,
  CustomCssVersionItem,
  DisclaimerSettings,
  OverlayAudienceTarget,
  OverlayDeviceTarget,
  OverlayPageTarget,
  SitePopupItem,
} from '../types/platform';

interface NotificationCenterProps {
  onNavigateAdminSection: (section: AdminSection) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminNotificationCenterView: React.FC<NotificationCenterProps> = ({
  onNavigateAdminSection,
  onToast,
}) => {
  const [items, setItems] = useState<AdminNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [bTitle, setBTitle] = useState('');
  const [bMessage, setBMessage] = useState('');
  const [bAudience, setBAudience] = useState<'all' | 'premium' | 'standard'>('all');
  const [bActionUrl, setBActionUrl] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminGetNotifications();
      setItems(res.notifications || []);
      setUnreadCount(res.unreadCount || 0);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load notifications.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadNotifications();
    const onSync = () => {
      void loadNotifications();
    };
    window.addEventListener('cinastar:notifications-sync', onSync);
    return () => window.removeEventListener('cinastar:notifications-sync', onSync);
  }, [loadNotifications]);

  const handleMarkAllRead = async () => {
    try {
      await api.adminMarkAllNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
      onToast('All admin notifications marked read.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to mark notifications read.', true);
    }
  };

  const handleMarkSingleRead = async (n: AdminNotification) => {
    try {
      if (!n.isRead) {
        await api.adminMarkNotificationRead(n.id);
        setItems((prev) => prev.map((row) => (row.id === n.id ? { ...row, isRead: true } : row)));
        setUnreadCount((c) => Math.max(0, c - 1));
        window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
      }
      if (n.actionSection) {
        onNavigateAdminSection(n.actionSection as AdminSection);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update notification.', true);
    }
  };

  const handleDeleteNotification = async (id: number) => {
    try {
      await api.adminDeleteNotification(id);
      setItems((prev) => {
        const target = prev.find((n) => n.id === id);
        if (target && !target.isRead) setUnreadCount((c) => Math.max(0, c - 1));
        return prev.filter((row) => row.id !== id);
      });
      window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
      onToast('Notification deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete notification.', true);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bTitle.trim() || !bMessage.trim()) return;
    setSendingBroadcast(true);
    try {
      const res = await api.adminBroadcastNotification({
        title: bTitle.trim(),
        message: bMessage.trim(),
        audience: bAudience,
        actionUrl: bActionUrl.trim() || undefined,
      });
      setBTitle('');
      setBMessage('');
      setBActionUrl('');
      await loadNotifications();
      window.dispatchEvent(new CustomEvent('cinastar:notifications-sync'));
      onToast(`Broadcast delivered to ${res.recipientsCount} member accounts.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Broadcast failed.', true);
    } finally {
      setSendingBroadcast(false);
    }
  };

  const categories = Array.from(new Set(items.map((n) => n.category)));
  const visible = items.filter((n) => {
    if (filterMode === 'unread' && n.isRead) return false;
    if (categoryFilter !== 'all' && n.category !== categoryFilter) return false;
    return true;
  });

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Broadcast Composer */}
      <form
        onSubmit={handleBroadcast}
        className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-title-lg text-dark-on-surface">Broadcast Member Notification</h2>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Send a real-time notification directly to member notification bells across the website and mobile app.
            </p>
          </div>
          <button
            type="submit"
            disabled={sendingBroadcast}
            className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {sendingBroadcast ? 'Sending...' : 'Send Broadcast'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm">
          <input
            type="text"
            required
            maxLength={140}
            value={bTitle}
            onChange={(e) => setBTitle(e.target.value)}
            placeholder="Notification title (e.g. Weekend 4K Offer)"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
          <select
            aria-label="Target audience"
            value={bAudience}
            onChange={(e) => setBAudience(e.target.value as 'all' | 'premium' | 'standard')}
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          >
            <option value="all">All Active Members</option>
            <option value="premium">Premium Subscribers Only</option>
            <option value="standard">Standard Free Members Only</option>
          </select>
          <input
            type="text"
            maxLength={240}
            value={bActionUrl}
            onChange={(e) => setBActionUrl(e.target.value)}
            placeholder="Optional destination path (e.g. /movies or /app)"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
        </div>
        <textarea
          required
          rows={2}
          maxLength={600}
          value={bMessage}
          onChange={(e) => setBMessage(e.target.value)}
          placeholder="Broadcast message body shown in member notification dropdown..."
          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
        />
      </form>

      {/* Admin Notification Feed */}
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-title-lg text-dark-on-surface tabular-nums">
              Platform Activity &amp; Security Alerts ({unreadCount} unread)
            </h2>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Live stream of registrations, wallet deposits, withdrawals, subscriptions, APK releases, and security events.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'unread'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setFilterMode(m)}
                className={`px-3 py-1 rounded font-label text-label-sm uppercase ${
                  filterMode === m
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface-variant'
                }`}
              >
                {m}
              </button>
            ))}
            <select
              aria-label="Filter notification category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1 text-body-sm"
            >
              <option value="all">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat.toUpperCase()}
                </option>
              ))}
            </select>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary whitespace-nowrap"
              >
                Mark All Read
              </button>
            )}
          </div>
        </div>

        {loading && items.length === 0 ? (
          <div className="py-8 text-center text-dark-on-surface-variant font-body text-body-sm">
            Loading alerts...
          </div>
        ) : visible.length === 0 ? (
          <div className="py-8 text-center text-dark-on-surface-variant font-body text-body-sm">
            No matching notifications.
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-dark-outline-variant/60">
            {visible.map((n) => (
              <div
                key={n.id}
                className={`py-3 px-3 rounded flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  n.isRead ? 'opacity-80' : 'bg-dark-primary/5'
                }`}
              >
                <div className="min-w-0 flex flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.isRead && <span className="w-2 h-2 rounded-full bg-dark-primary shrink-0" />}
                    <span className="font-title text-title-sm text-dark-on-surface">{n.title}</span>
                    <span className="font-label text-label-sm uppercase text-dark-primary">
                      · {n.category}
                    </span>
                    <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
                      · {n.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-dark-on-surface-variant">{n.message}</p>
                  {n.actorEmail && (
                    <span className="font-label text-[11px] text-dark-on-surface-variant">
                      Actor: {n.actorEmail}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMarkSingleRead(n)}
                    className="px-3 py-1.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary whitespace-nowrap"
                  >
                    {n.actionSection ? 'Inspect' : n.isRead ? 'Read' : 'Mark Read'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteNotification(n.id)}
                    className="px-2.5 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm whitespace-nowrap"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* ==================== GROWTH, OVERLAYS, DISCLAIMER, CSS & GA4 ==================== */

const ALL_PAGES: Array<{ value: OverlayPageTarget; label: string }> = [
  { value: 'all', label: 'All Pages' },
  { value: 'home', label: 'Home' },
  { value: 'movies', label: 'Movies' },
  { value: 'series', label: 'Series' },
  { value: 'categories', label: 'Categories' },
  { value: 'app', label: 'Android App Page' },
];

interface AdminGrowthAndCmsManagerProps {
  section: 'announcements' | 'popups' | 'disclaimer' | 'custom-css' | 'analytics-integrations';
  onSiteConfigChanged: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminGrowthAndCmsManager: React.FC<AdminGrowthAndCmsManagerProps> = ({
  section,
  onSiteConfigChanged,
  onToast,
}) => {
  const [data, setData] = useState<AdminGrowthOverview | null>(null);
  const [loading, setLoading] = useState(true);

  // Announcement draft
  const [annId, setAnnId] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annBg, setAnnBg] = useState('#F5C518');
  const [annColor, setAnnColor] = useState('#09090B');
  const [annFontSize, setAnnFontSize] = useState<'sm' | 'md' | 'lg'>('sm');
  const [annFontWeight, setAnnFontWeight] = useState<'normal' | 'medium' | 'bold'>('bold');
  const [annAlign, setAnnAlign] = useState<'left' | 'center' | 'right'>('center');
  const [annIcon, setAnnIcon] = useState('campaign');
  const [annCtaLabel, setAnnCtaLabel] = useState('');
  const [annCtaUrl, setAnnCtaUrl] = useState('');
  const [annPosition, setAnnPosition] = useState<'top_above_header' | 'top_sticky' | 'below_header'>('top_above_header');
  const [annDevice, setAnnDevice] = useState<OverlayDeviceTarget>('all');
  const [annPages, setAnnPages] = useState<OverlayPageTarget[]>(['all']);
  const [annAudience, setAnnAudience] = useState<OverlayAudienceTarget>('all');
  const [annDismissible, setAnnDismissible] = useState(true);
  const [annStatus, setAnnStatus] = useState<'active' | 'paused'>('active');
  const [annStartsAt, setAnnStartsAt] = useState('');
  const [annExpiresAt, setAnnExpiresAt] = useState('');

  // Popup draft
  const [popId, setPopId] = useState<string | null>(null);
  const [popTitle, setPopTitle] = useState('');
  const [popMessage, setPopMessage] = useState('');
  const [popImageUrl, setPopImageUrl] = useState('');
  const [popCtaLabel, setPopCtaLabel] = useState('Explore Plans');
  const [popCtaUrl, setPopCtaUrl] = useState('/movies');
  const [popBg, setPopBg] = useState('#141418');
  const [popTextColor, setPopTextColor] = useState('#F5F5F7');
  const [popBtnBg, setPopBtnBg] = useState('#F5C518');
  const [popBtnText, setPopBtnText] = useState('#09090B');
  const [popRadius, setPopRadius] = useState<'sm' | 'md' | 'lg' | 'xl'>('lg');
  const [popWidth, setPopWidth] = useState<'sm' | 'md' | 'lg'>('md');
  const [popPosition, setPopPosition] = useState<'center' | 'bottom_right' | 'bottom_left' | 'top_center'>('center');
  const [popAnimation, setPopAnimation] = useState<'fade' | 'scale' | 'slide_up'>('scale');
  const [popShowClose, setPopShowClose] = useState(true);
  const [popAutoCloseSec, setPopAutoCloseSec] = useState('0');
  const [popFreq, setPopFreq] = useState<'once_session' | 'once_day' | 'every_visit' | 'after_delay'>('once_session');
  const [popDelaySec, setPopDelaySec] = useState('2');
  const [popDevice, setPopDevice] = useState<OverlayDeviceTarget>('all');
  const [popPages, setPopPages] = useState<OverlayPageTarget[]>(['all']);
  const [popAudience, setPopAudience] = useState<OverlayAudienceTarget>('all');
  const [popStatus, setPopStatus] = useState<'active' | 'paused'>('active');
  const [popStartsAt, setPopStartsAt] = useState('');
  const [popExpiresAt, setPopExpiresAt] = useState('');
  const [popPreviewMobile, setPopPreviewMobile] = useState(false);

  // Disclaimer draft
  const [discDraft, setDiscDraft] = useState<DisclaimerSettings | null>(null);

  // Custom CSS draft
  const [cssScope, setCssScope] = useState<'frontend' | 'admin'>('frontend');
  const [cssDraft, setCssDraft] = useState<CustomCssSettings | null>(null);
  const [cssNote, setCssNote] = useState('');

  // Analytics draft
  const [gaDraft, setGaDraft] = useState<AnalyticsIntegrationSettings | null>(null);

  const [saving, setSaving] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminGetGrowthOverview();
      setData(res);
      setDiscDraft(res.disclaimer);
      setCssDraft(res.customCss);
      setGaDraft(res.analytics);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load growth settings.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const toggleTargetPage = (
    current: OverlayPageTarget[],
    setter: (next: OverlayPageTarget[]) => void,
    page: OverlayPageTarget,
  ) => {
    if (page === 'all') {
      setter(['all']);
      return;
    }
    const withoutAll = current.filter((p) => p !== 'all');
    if (withoutAll.includes(page)) {
      const remaining = withoutAll.filter((p) => p !== page);
      setter(remaining.length ? remaining : ['all']);
    } else {
      setter([...withoutAll, page]);
    }
  };

  /* ---- Announcement handlers ---- */
  const resetAnnouncementForm = () => {
    setAnnId(null);
    setAnnTitle('');
    setAnnMessage('');
    setAnnBg('#F5C518');
    setAnnColor('#09090B');
    setAnnFontSize('sm');
    setAnnFontWeight('bold');
    setAnnAlign('center');
    setAnnIcon('campaign');
    setAnnCtaLabel('');
    setAnnCtaUrl('');
    setAnnPosition('top_above_header');
    setAnnDevice('all');
    setAnnPages(['all']);
    setAnnAudience('all');
    setAnnDismissible(true);
    setAnnStatus('active');
    setAnnStartsAt('');
    setAnnExpiresAt('');
  };

  const loadAnnouncement = (item: AnnouncementBarItem) => {
    setAnnId(item.id);
    setAnnTitle(item.title);
    setAnnMessage(item.message);
    setAnnBg(item.backgroundColor);
    setAnnColor(item.textColor);
    setAnnFontSize(item.fontSize);
    setAnnFontWeight(item.fontWeight);
    setAnnAlign(item.alignment);
    setAnnIcon(item.icon || '');
    setAnnCtaLabel(item.ctaLabel || '');
    setAnnCtaUrl(item.ctaUrl || '');
    setAnnPosition(item.position);
    setAnnDevice(item.deviceTarget);
    setAnnPages(item.pageTargets?.length ? item.pageTargets : ['all']);
    setAnnAudience(item.audienceTarget);
    setAnnDismissible(item.dismissible);
    setAnnStatus(item.status);
    setAnnStartsAt(item.startsAt ? item.startsAt.slice(0, 16) : '');
    setAnnExpiresAt(item.expiresAt ? item.expiresAt.slice(0, 16) : '');
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.adminSaveAnnouncement({
        id: annId || undefined,
        title: annTitle.trim() || 'Announcement',
        message: annMessage.trim(),
        backgroundColor: annBg,
        textColor: annColor,
        fontSize: annFontSize,
        fontWeight: annFontWeight,
        alignment: annAlign,
        icon: annIcon.trim(),
        ctaLabel: annCtaLabel.trim(),
        ctaUrl: annCtaUrl.trim(),
        position: annPosition,
        deviceTarget: annDevice,
        pageTargets: annPages,
        audienceTarget: annAudience,
        dismissible: annDismissible,
        status: annStatus,
        startsAt: annStartsAt ? new Date(annStartsAt).toISOString() : null,
        expiresAt: annExpiresAt ? new Date(annExpiresAt).toISOString() : null,
      });
      resetAnnouncementForm();
      await loadOverview();
      await onSiteConfigChanged();
      onToast('Announcement bar saved and published live.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save announcement bar.', true);
    } finally {
      setSaving(false);
    }
  };

  /* ---- Popup handlers ---- */
  const resetPopupForm = () => {
    setPopId(null);
    setPopTitle('');
    setPopMessage('');
    setPopImageUrl('');
    setPopCtaLabel('Explore Plans');
    setPopCtaUrl('/movies');
    setPopBg('#141418');
    setPopTextColor('#F5F5F7');
    setPopBtnBg('#F5C518');
    setPopBtnText('#09090B');
    setPopRadius('lg');
    setPopWidth('md');
    setPopPosition('center');
    setPopAnimation('scale');
    setPopShowClose(true);
    setPopAutoCloseSec('0');
    setPopFreq('once_session');
    setPopDelaySec('2');
    setPopDevice('all');
    setPopPages(['all']);
    setPopAudience('all');
    setPopStatus('active');
    setPopStartsAt('');
    setPopExpiresAt('');
  };

  const loadPopup = (item: SitePopupItem) => {
    setPopId(item.id);
    setPopTitle(item.title);
    setPopMessage(item.message);
    setPopImageUrl(item.imageUrl || '');
    setPopCtaLabel(item.ctaLabel || '');
    setPopCtaUrl(item.ctaUrl || '');
    setPopBg(item.backgroundColor);
    setPopTextColor(item.textColor);
    setPopBtnBg(item.buttonColor);
    setPopBtnText(item.buttonTextColor);
    setPopRadius(item.borderRadius);
    setPopWidth(item.width);
    setPopPosition(item.position);
    setPopAnimation(item.animation);
    setPopShowClose(item.showCloseButton);
    setPopAutoCloseSec(String(item.autoCloseSeconds || 0));
    setPopFreq(item.frequency);
    setPopDelaySec(String(item.delaySeconds || 0));
    setPopDevice(item.deviceTarget);
    setPopPages(item.pageTargets?.length ? item.pageTargets : ['all']);
    setPopAudience(item.audienceTarget);
    setPopStatus(item.status);
    setPopStartsAt(item.startsAt ? item.startsAt.slice(0, 16) : '');
    setPopExpiresAt(item.expiresAt ? item.expiresAt.slice(0, 16) : '');
  };

  const handlePopupImageUpload = async (file?: File) => {
    if (!file) return;
    try {
      const asset = await api.uploadImage(file, 'offers');
      setPopImageUrl(asset.url);
      onToast(`Popup banner uploaded (${asset.dimensions}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Image upload failed.', true);
    }
  };

  const handleSavePopup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.adminSavePopup({
        id: popId || undefined,
        title: popTitle.trim(),
        message: popMessage.trim(),
        imageUrl: popImageUrl.trim() || null,
        ctaLabel: popCtaLabel.trim(),
        ctaUrl: popCtaUrl.trim(),
        backgroundColor: popBg,
        textColor: popTextColor,
        buttonColor: popBtnBg,
        buttonTextColor: popBtnText,
        borderRadius: popRadius,
        width: popWidth,
        position: popPosition,
        animation: popAnimation,
        showCloseButton: popShowClose,
        autoCloseSeconds: Math.max(0, Number(popAutoCloseSec) || 0),
        frequency: popFreq,
        delaySeconds: Math.max(0, Number(popDelaySec) || 0),
        deviceTarget: popDevice,
        pageTargets: popPages,
        audienceTarget: popAudience,
        status: popStatus,
        startsAt: popStartsAt ? new Date(popStartsAt).toISOString() : null,
        expiresAt: popExpiresAt ? new Date(popExpiresAt).toISOString() : null,
      });
      resetPopupForm();
      await loadOverview();
      await onSiteConfigChanged();
      onToast('Popup configuration saved live.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save popup.', true);
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return <div className="p-gutter-xl text-center text-dark-on-surface-variant">Loading module settings...</div>;
  }

  /* ==================== SECTION 1: ANNOUNCEMENT BARS ==================== */
  if (section === 'announcements') {
    const announcements = data?.announcements || [];
    return (
      <div className="flex flex-col gap-gutter-lg">
        {/* Live Preview */}
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <span className="font-label text-label-sm uppercase text-dark-on-surface-variant">Live Bar Preview</span>
          <div
            className={`rounded px-4 py-2 flex flex-wrap items-center gap-2 ${
              annAlign === 'left' ? 'justify-start text-left' : annAlign === 'right' ? 'justify-end text-right' : 'justify-center text-center'
            } ${annFontSize === 'lg' ? 'text-body-md' : annFontSize === 'md' ? 'text-body-sm' : 'text-label-md'} ${
              annFontWeight === 'bold' ? 'font-bold' : annFontWeight === 'medium' ? 'font-medium' : 'font-normal'
            }`}
            style={{ backgroundColor: annBg, color: annColor }}
          >
            {annIcon && (
              <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                {annIcon}
              </span>
            )}
            <span>{annMessage || 'Preview your CinaStar announcement bar copy here...'}</span>
            {annCtaLabel && (
              <span className="underline font-bold ml-1">{annCtaLabel}</span>
            )}
          </div>
        </div>

        {/* Form */}
        <form
          onSubmit={handleSaveAnnouncement}
          className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-title text-title-lg">
              {annId ? `Edit Announcement: ${annTitle}` : 'Create Announcement Bar'}
            </h2>
            {annId && (
              <button
                type="button"
                onClick={resetAnnouncementForm}
                className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm">
            <input
              type="text"
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="Internal label (e.g. Android App Launch)"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <input
              type="text"
              value={annIcon}
              onChange={(e) => setAnnIcon(e.target.value)}
              placeholder="Material icon (e.g. campaign, bolt, android)"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <select
              aria-label="Bar status"
              value={annStatus}
              onChange={(e) => setAnnStatus(e.target.value as 'active' | 'paused')}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              <option value="active">Active (Live)</option>
              <option value="paused">Paused</option>
            </select>
          </div>

          <textarea
            rows={2}
            required
            value={annMessage}
            onChange={(e) => setAnnMessage(e.target.value)}
            placeholder="Announcement message shown across storefront..."
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Background Color</span>
              <input type="color" value={annBg} onChange={(e) => setAnnBg(e.target.value)} className="h-9 w-full rounded bg-transparent cursor-pointer" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Text Color</span>
              <input type="color" value={annColor} onChange={(e) => setAnnColor(e.target.value)} className="h-9 w-full rounded bg-transparent cursor-pointer" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Position</span>
              <select
                value={annPosition}
                onChange={(e) => setAnnPosition(e.target.value as 'top_above_header' | 'top_sticky' | 'below_header')}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
              >
                <option value="top_above_header">Top Above Header</option>
                <option value="top_sticky">Sticky Top Bar</option>
                <option value="below_header">Below Header</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Font &amp; Alignment</span>
              <div className="grid grid-cols-2 gap-1">
                <select
                  value={annFontSize}
                  onChange={(e) => setAnnFontSize(e.target.value as 'sm' | 'md' | 'lg')}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-2 text-label-sm"
                >
                  <option value="sm">SM</option>
                  <option value="md">MD</option>
                  <option value="lg">LG</option>
                </select>
                <select
                  value={annAlign}
                  onChange={(e) => setAnnAlign(e.target.value as 'left' | 'center' | 'right')}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-2 text-label-sm"
                >
                  <option value="center">Center</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                </select>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-gutter-sm">
            <input
              type="text"
              value={annCtaLabel}
              onChange={(e) => setAnnCtaLabel(e.target.value)}
              placeholder="Button label (optional)"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <input
              type="text"
              value={annCtaUrl}
              onChange={(e) => setAnnCtaUrl(e.target.value)}
              placeholder="CTA URL (/app, /movies, https://...)"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <select
              aria-label="Device target"
              value={annDevice}
              onChange={(e) => setAnnDevice(e.target.value as OverlayDeviceTarget)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              <option value="all">All Devices</option>
              <option value="desktop">Desktop Only</option>
              <option value="mobile">Mobile Only</option>
            </select>
            <select
              aria-label="Audience target"
              value={annAudience}
              onChange={(e) => setAnnAudience(e.target.value as OverlayAudienceTarget)}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              <option value="all">All Visitors</option>
              <option value="guest">Guests Only</option>
              <option value="user">Signed-In Members</option>
              <option value="premium">Premium Subscribers</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="font-label text-label-sm text-dark-on-surface-variant">Target Pages:</span>
            {ALL_PAGES.map((p) => {
              const checked = annPages.includes(p.value);
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => toggleTargetPage(annPages, setAnnPages, p.value)}
                  className={`px-2.5 py-1 rounded font-label text-label-sm border ${
                    checked
                      ? 'bg-dark-primary-container text-dark-on-primary-container border-dark-primary'
                      : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm items-end pt-1">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Starts At (Optional)</span>
              <input
                type="datetime-local"
                value={annStartsAt}
                onChange={(e) => setAnnStartsAt(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Expires At (Optional)</span>
              <input
                type="datetime-local"
                value={annExpiresAt}
                onChange={(e) => setAnnExpiresAt(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-body-sm">
                <input type="checkbox" checked={annDismissible} onChange={(e) => setAnnDismissible(e.target.checked)} />
                <span>Dismissible</span>
              </label>
              <button
                type="submit"
                disabled={saving}
                className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md whitespace-nowrap disabled:opacity-50"
              >
                {saving ? 'Saving...' : annId ? 'Update Bar' : 'Publish Bar'}
              </button>
            </div>
          </div>
        </form>

        {/* List */}
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <h3 className="font-title text-title-md">Configured Announcement Bars ({announcements.length})</h3>
          {announcements.length === 0 ? (
            <p className="text-body-sm text-dark-on-surface-variant">No announcement bars created yet.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {announcements.map((bar) => (
                <div
                  key={bar.id}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-sm shrink-0 border border-white/20" style={{ backgroundColor: bar.backgroundColor }} />
                      <span className="font-title text-title-sm text-dark-on-surface">{bar.title}</span>
                      <span className={`font-label text-label-sm uppercase ${bar.status === 'active' ? 'text-emerald-400' : 'text-accent-gold'}`}>
                        · {bar.status}
                      </span>
                      <span className="font-label text-label-sm text-dark-on-surface-variant">
                        · {bar.position} · {bar.deviceTarget} · {bar.audienceTarget}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-dark-on-surface-variant truncate max-w-2xl">{bar.message}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminSaveAnnouncement({
                          ...bar,
                          status: bar.status === 'active' ? 'paused' : 'active',
                        });
                        await loadOverview();
                        await onSiteConfigChanged();
                        onToast(`Bar ${bar.status === 'active' ? 'paused' : 'activated'}.`);
                      }}
                      className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                    >
                      {bar.status === 'active' ? 'Pause' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => loadAnnouncement(bar)}
                      className="px-2.5 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminDeleteAnnouncement(bar.id);
                        await loadOverview();
                        await onSiteConfigChanged();
                        onToast('Announcement bar deleted.');
                      }}
                      className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ==================== SECTION 2: POPUP MESSAGES ==================== */
  if (section === 'popups') {
    const popups = data?.popups || [];
    const radiusClass =
      popRadius === 'sm' ? 'rounded' : popRadius === 'md' ? 'rounded-md' : popRadius === 'xl' ? 'rounded-2xl' : 'rounded-xl';
    const widthClass = popWidth === 'sm' ? 'max-w-xs' : popWidth === 'lg' ? 'max-w-lg' : 'max-w-md';

    return (
      <div className="flex flex-col gap-gutter-lg">
        {/* Safe Live Preview */}
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-label-sm uppercase text-dark-on-surface-variant">
              Popup Live Preview ({popPreviewMobile ? 'Mobile 360px' : 'Desktop'})
            </span>
            <button
              type="button"
              onClick={() => setPopPreviewMobile((p) => !p)}
              className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
            >
              Switch to {popPreviewMobile ? 'Desktop' : 'Mobile'} View
            </button>
          </div>
          <div className="p-4 rounded bg-black/50 border border-dark-outline-variant/60 flex justify-center">
            <div
              className={`w-full ${popPreviewMobile ? 'max-w-[320px]' : widthClass} ${radiusClass} border border-white/15 shadow-2xl overflow-hidden flex flex-col`}
              style={{ backgroundColor: popBg, color: popTextColor }}
            >
              {popImageUrl && (
                <img src={popImageUrl} alt="Popup preview" className="w-full h-36 object-cover" />
              )}
              <div className="p-4 flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-title text-title-md">{popTitle || 'Popup Heading'}</h3>
                  {popShowClose && <span className="text-body-sm opacity-75">✕</span>}
                </div>
                <p className="font-body text-body-sm opacity-90 whitespace-pre-line">
                  {popMessage || 'Preview your promotional announcement or app release popup message.'}
                </p>
                {popCtaLabel && (
                  <div className="pt-1">
                    <span
                      className="inline-block px-4 py-1.5 rounded font-label text-label-sm font-semibold"
                      style={{ backgroundColor: popBtnBg, color: popBtnText }}
                    >
                      {popCtaLabel}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Form */}
        <form
          onSubmit={handleSavePopup}
          className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-title text-title-lg">{popId ? `Edit Popup: ${popTitle}` : 'Create Storefront Popup'}</h2>
            {popId && (
              <button
                type="button"
                onClick={resetPopupForm}
                className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm">
            <input
              type="text"
              required
              value={popTitle}
              onChange={(e) => setPopTitle(e.target.value)}
              placeholder="Popup Title"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <select
              aria-label="Popup status"
              value={popStatus}
              onChange={(e) => setPopStatus(e.target.value as 'active' | 'paused')}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              <option value="active">Active</option>
              <option value="paused">Paused</option>
            </select>
            <select
              aria-label="Popup frequency"
              value={popFreq}
              onChange={(e) =>
                setPopFreq(e.target.value as 'once_session' | 'once_day' | 'every_visit' | 'after_delay')
              }
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              <option value="once_session">Once Per Session</option>
              <option value="once_day">Once Per Day</option>
              <option value="every_visit">Every Visit</option>
              <option value="after_delay">After Delay (Seconds)</option>
            </select>
          </div>

          <textarea
            rows={3}
            required
            value={popMessage}
            onChange={(e) => setPopMessage(e.target.value)}
            placeholder="Popup message text (sanitized plain text, safe line breaks supported)..."
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm items-end">
            <input
              type="text"
              value={popImageUrl}
              onChange={(e) => setPopImageUrl(e.target.value)}
              placeholder="Optional Banner Image URL"
              className="md:col-span-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Upload Banner Image</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => handlePopupImageUpload(e.target.files?.[0])}
                className="text-body-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Popup BG</span>
              <input type="color" value={popBg} onChange={(e) => setPopBg(e.target.value)} className="h-9 w-full bg-transparent cursor-pointer" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Popup Text</span>
              <input type="color" value={popTextColor} onChange={(e) => setPopTextColor(e.target.value)} className="h-9 w-full bg-transparent cursor-pointer" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Button BG</span>
              <input type="color" value={popBtnBg} onChange={(e) => setPopBtnBg(e.target.value)} className="h-9 w-full bg-transparent cursor-pointer" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Button Text</span>
              <input type="color" value={popBtnText} onChange={(e) => setPopBtnText(e.target.value)} className="h-9 w-full bg-transparent cursor-pointer" />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
            <input
              type="text"
              value={popCtaLabel}
              onChange={(e) => setPopCtaLabel(e.target.value)}
              placeholder="CTA Label"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <input
              type="text"
              value={popCtaUrl}
              onChange={(e) => setPopCtaUrl(e.target.value)}
              placeholder="CTA Link (/app, /movies...)"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <select
              aria-label="Popup width and radius"
              value={popWidth}
              onChange={(e) => setPopWidth(e.target.value as 'sm' | 'md' | 'lg')}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              <option value="sm">Width: Compact</option>
              <option value="md">Width: Medium</option>
              <option value="lg">Width: Wide</option>
            </select>
            <select
              aria-label="Popup position"
              value={popPosition}
              onChange={(e) =>
                setPopPosition(e.target.value as 'center' | 'bottom_right' | 'bottom_left' | 'top_center')
              }
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              <option value="center">Center Modal</option>
              <option value="bottom_right">Bottom Right</option>
              <option value="bottom_left">Bottom Left</option>
              <option value="top_center">Top Center</option>
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Delay (sec)</span>
              <input
                type="number"
                min={0}
                max={120}
                value={popDelaySec}
                onChange={(e) => setPopDelaySec(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Auto-close (0=off)</span>
              <input
                type="number"
                min={0}
                max={300}
                value={popAutoCloseSec}
                onChange={(e) => setPopAutoCloseSec(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Radius</span>
              <select
                value={popRadius}
                onChange={(e) => setPopRadius(e.target.value as 'sm' | 'md' | 'lg' | 'xl')}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              >
                <option value="sm">Small</option>
                <option value="md">Medium</option>
                <option value="lg">Large</option>
                <option value="xl">Extra Rounded</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Device Target</span>
              <select
                value={popDevice}
                onChange={(e) => setPopDevice(e.target.value as OverlayDeviceTarget)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              >
                <option value="all">All Devices</option>
                <option value="desktop">Desktop Only</option>
                <option value="mobile">Mobile Only</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Audience</span>
              <select
                value={popAudience}
                onChange={(e) => setPopAudience(e.target.value as OverlayAudienceTarget)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              >
                <option value="all">All Visitors</option>
                <option value="guest">Guests Only</option>
                <option value="user">Signed-In Users</option>
                <option value="premium">Premium Only</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="font-label text-label-sm text-dark-on-surface-variant">Target Pages:</span>
            {ALL_PAGES.map((p) => {
              const checked = popPages.includes(p.value);
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => toggleTargetPage(popPages, setPopPages, p.value)}
                  className={`px-2.5 py-1 rounded font-label text-label-sm border ${
                    checked
                      ? 'bg-dark-primary-container text-dark-on-primary-container border-dark-primary'
                      : 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface-variant'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm items-end pt-1">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Starts At (Optional)</span>
              <input
                type="datetime-local"
                value={popStartsAt}
                onChange={(e) => setPopStartsAt(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Expires At (Optional)</span>
              <input
                type="datetime-local"
                value={popExpiresAt}
                onChange={(e) => setPopExpiresAt(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-body-sm">
                <input type="checkbox" checked={popShowClose} onChange={(e) => setPopShowClose(e.target.checked)} />
                <span>Show Close X</span>
              </label>
              <button
                type="submit"
                disabled={saving}
                className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md whitespace-nowrap disabled:opacity-50"
              >
                {saving ? 'Saving...' : popId ? 'Update Popup' : 'Publish Popup'}
              </button>
            </div>
          </div>
        </form>

        {/* Saved Popups */}
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <h3 className="font-title text-title-md">Configured Popups ({popups.length})</h3>
          {popups.length === 0 ? (
            <p className="text-body-sm text-dark-on-surface-variant">No popups configured yet.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {popups.map((p) => (
                <div
                  key={p.id}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-title text-title-sm text-dark-on-surface">
                      {p.title}{' '}
                      <span className={`font-label text-label-sm uppercase ${p.status === 'active' ? 'text-emerald-400' : 'text-accent-gold'}`}>
                        · {p.status}
                      </span>{' '}
                      <span className="font-label text-label-sm text-dark-on-surface-variant">
                        · {p.frequency} · {p.deviceTarget} · {p.audienceTarget}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-dark-on-surface-variant truncate max-w-2xl">{p.message}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminSavePopup({ ...p, status: p.status === 'active' ? 'paused' : 'active' });
                        await loadOverview();
                        await onSiteConfigChanged();
                        onToast(`Popup ${p.status === 'active' ? 'paused' : 'activated'}.`);
                      }}
                      className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                    >
                      {p.status === 'active' ? 'Pause' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => loadPopup(p)}
                      className="px-2.5 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminDeletePopup(p.id);
                        await loadOverview();
                        await onSiteConfigChanged();
                        onToast('Popup deleted.');
                      }}
                      className="px-2.5 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ==================== SECTION 3: FIRST-REFRESH DISCLAIMER ==================== */
  if (section === 'disclaimer' && discDraft) {
    const acceptances = data?.disclaimerAcceptances || [];
    const saveDisclaimer = async (bumpVersion: boolean) => {
      setSaving(true);
      try {
        await api.adminSaveDisclaimer({ ...discDraft, bumpVersion });
        await loadOverview();
        await onSiteConfigChanged();
        onToast(
          bumpVersion
            ? 'Disclaimer updated and bumped to a new version (all users will see it once).'
            : 'Disclaimer settings saved without resetting prior acceptances.',
        );
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to save disclaimer.', true);
      } finally {
        setSaving(false);
      }
    };

    return (
      <div className="flex flex-col gap-gutter-lg">
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-title text-title-lg">First-Refresh Site Disclaimer Manager</h2>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Blocking legal notice shown once per visitor on initial load. Bump version anytime you want every visitor to acknowledge updated terms.
              </p>
            </div>
            <span className="font-label text-label-md text-dark-primary tabular-nums">
              Current Version: v{discDraft.version} · {acceptances.length} logged acceptances
            </span>
          </div>

          <label className="flex items-center gap-2 p-3 rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-body-sm">
            <input
              type="checkbox"
              checked={discDraft.enabled}
              onChange={(e) => setDiscDraft({ ...discDraft, enabled: e.target.checked })}
            />
            <span className="font-title text-title-sm">Enable Blocking First-Visit Disclaimer Modal</span>
          </label>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Modal Title</span>
              <input
                type="text"
                value={discDraft.title}
                onChange={(e) => setDiscDraft({ ...discDraft, title: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Accept Button Label</span>
              <input
                type="text"
                value={discDraft.acceptButtonLabel}
                onChange={(e) => setDiscDraft({ ...discDraft, acceptButtonLabel: e.target.value })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Disclaimer Notice Content</span>
            <textarea
              rows={5}
              value={discDraft.message}
              onChange={(e) => setDiscDraft({ ...discDraft, message: e.target.value })}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => saveDisclaimer(false)}
              className="px-4 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary disabled:opacity-50"
            >
              Save Without Bumping Version
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => saveDisclaimer(true)}
              className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
            >
              Save &amp; Bump Version (Re-Prompt Everyone)
            </button>
          </div>
        </div>

        {/* Acceptance Audit Log */}
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <h3 className="font-title text-title-md">Recent User Disclaimer Acceptances</h3>
          {acceptances.length === 0 ? (
            <p className="text-body-sm text-dark-on-surface-variant">No acceptances recorded yet.</p>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-dark-outline-variant/60 text-body-sm">
              {acceptances.slice(0, 30).map((acc) => (
                <div key={acc.id} className="py-2 flex flex-wrap justify-between gap-2">
                  <span>
                    {acc.userEmail || 'Guest Visitor'} · v{acc.version} · IP {acc.ipAddress}
                  </span>
                  <span className="text-dark-on-surface-variant tabular-nums">
                    {acc.acceptedAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ==================== SECTION 4: CUSTOM CSS ENGINE ==================== */
  if (section === 'custom-css' && cssDraft) {
    const versions: CustomCssVersionItem[] = data?.customCssVersions || [];
    const activeCssText = cssScope === 'frontend' ? cssDraft.frontendCss : cssDraft.adminCss;
    const activeEnabled = cssScope === 'frontend' ? cssDraft.frontendEnabled : cssDraft.adminEnabled;

    const handleSaveCss = async (e: React.FormEvent) => {
      e.preventDefault();
      setSaving(true);
      try {
        await api.adminSaveCustomCss({
          frontendEnabled: cssDraft.frontendEnabled,
          frontendCss: cssDraft.frontendCss,
          adminEnabled: cssDraft.adminEnabled,
          adminCss: cssDraft.adminCss,
          note: cssNote.trim() || `${cssScope} CSS update`,
        });
        setCssNote('');
        await loadOverview();
        await onSiteConfigChanged();
        onToast('Custom CSS sanitized and saved live.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to save Custom CSS.', true);
      } finally {
        setSaving(false);
      }
    };

    const handleRestoreVersion = async (versionId: string) => {
      try {
        await api.adminRestoreCssVersion(versionId);
        await loadOverview();
        await onSiteConfigChanged();
        onToast('Restored CSS version.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Restore failed.', true);
      }
    };

    return (
      <div className="flex flex-col gap-gutter-lg">
        <form
          onSubmit={handleSaveCss}
          className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-title text-title-lg">Sanitized Custom CSS Editor</h2>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Customize storefront or admin styling safely. Any &lt;script&gt;, &lt;/style&gt;, javascript: URLs, or @import rules are automatically stripped server-side.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCssScope('frontend')}
                className={`px-3 py-1.5 rounded font-label text-label-sm ${
                  cssScope === 'frontend'
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'bg-dark-surface-container-lowest border border-dark-outline-variant'
                }`}
              >
                Public Storefront CSS
              </button>
              <button
                type="button"
                onClick={() => setCssScope('admin')}
                className={`px-3 py-1.5 rounded font-label text-label-sm ${
                  cssScope === 'admin'
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'bg-dark-surface-container-lowest border border-dark-outline-variant'
                }`}
              >
                Admin Console CSS
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded bg-dark-surface-container-lowest border border-dark-outline-variant">
            <label className="flex items-center gap-2 text-body-sm">
              <input
                type="checkbox"
                checked={activeEnabled}
                onChange={(e) =>
                  setCssDraft(
                    cssScope === 'frontend'
                      ? { ...cssDraft, frontendEnabled: e.target.checked }
                      : { ...cssDraft, adminEnabled: e.target.checked },
                  )
                }
              />
              <span className="font-title text-title-sm">
                Enable {cssScope === 'frontend' ? 'Public Storefront' : 'Admin Console'} Custom CSS
              </span>
            </label>
            <button
              type="button"
              onClick={() =>
                setCssDraft(
                  cssScope === 'frontend'
                    ? { ...cssDraft, frontendCss: '' }
                    : { ...cssDraft, adminCss: '' },
                )
              }
              className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
            >
              Reset to Empty
            </button>
          </div>

          <textarea
            rows={10}
            value={activeCssText}
            onChange={(e) =>
              setCssDraft(
                cssScope === 'frontend'
                  ? { ...cssDraft, frontendCss: e.target.value }
                  : { ...cssDraft, adminCss: e.target.value },
              )
            }
            placeholder={`/* Example ${cssScope} overrides */\n.cinastar-hero-title { letter-spacing: 0.02em; }`}
            className="font-mono text-xs rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-3 text-dark-on-surface"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <input
              type="text"
              value={cssNote}
              onChange={(e) => setCssNote(e.target.value)}
              placeholder="Optional version note (e.g. Updated hero gold accent)"
              className="flex-1 min-w-[220px] rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <button
              type="submit"
              disabled={saving}
              className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save & Publish CSS'}
            </button>
          </div>
        </form>

        {/* Version History */}
        <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2">
          <h3 className="font-title text-title-md">CSS Version History ({versions.length})</h3>
          {versions.length === 0 ? (
            <p className="text-body-sm text-dark-on-surface-variant">No saved CSS versions yet.</p>
          ) : (
            <div className="divide-y divide-dark-outline-variant/60">
              {versions.map((v) => (
                <div key={v.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-body-sm">
                  <div>
                    <span className="font-title text-dark-on-surface">{v.note || v.scope}</span>{' '}
                    <span className="font-label text-label-sm uppercase text-dark-primary">· {v.scope}</span>{' '}
                    <span className="text-label-sm text-dark-on-surface-variant tabular-nums">
                      · {v.savedByEmail} · {v.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRestoreVersion(v.id)}
                    className="px-3 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ==================== SECTION 5: GOOGLE ANALYTICS 4 ==================== */
  if (section === 'analytics-integrations' && gaDraft) {
    const handleSaveAnalytics = async (e: React.FormEvent) => {
      e.preventDefault();
      setSaving(true);
      try {
        await api.adminSaveAnalyticsSettings(gaDraft);
        await loadOverview();
        await onSiteConfigChanged();
        onToast('Google Analytics 4 settings saved.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to save GA4 settings.', true);
      } finally {
        setSaving(false);
      }
    };

    const gaEvents = [
      'page_view',
      'movie_view',
      'search',
      'category_filter',
      'watch_movie_click',
      'apk_download_click',
      'android_app_qr_open',
      'login',
      'register',
      'subscription_plan_view',
      'subscription_purchase',
    ];

    return (
      <form
        onSubmit={handleSaveAnalytics}
        className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-title-lg">Google Analytics 4 (GA4) Integration</h2>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Connect a real GA4 Measurement ID (G-XXXXXXXXXX). Zero PII (emails, tokens, passwords) is ever sent in analytics events.
            </p>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save GA4 Settings'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">GA4 Measurement ID</span>
            <input
              type="text"
              value={gaDraft.ga4MeasurementId}
              onChange={(e) => setGaDraft({ ...gaDraft, ga4MeasurementId: e.target.value.toUpperCase() })}
              placeholder="G-XXXXXXXXXX"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm font-mono"
            />
          </label>
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-body-sm">
              <input
                type="checkbox"
                checked={gaDraft.ga4Enabled}
                onChange={(e) => setGaDraft({ ...gaDraft, ga4Enabled: e.target.checked })}
              />
              <span>Enable Live Google Analytics 4 gtag.js Script</span>
            </label>
            <label className="flex items-center gap-2 text-body-sm">
              <input
                type="checkbox"
                checked={gaDraft.ga4RequireConsent}
                onChange={(e) => setGaDraft({ ...gaDraft, ga4RequireConsent: e.target.checked })}
              />
              <span>Require Cookie Consent (&quot;Accept All&quot;) Before Loading gtag.js</span>
            </label>
          </div>
        </div>

        <div className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant p-4 flex flex-col gap-2">
          <span className="font-title text-title-sm text-dark-on-surface">
            Active Tracked Events (Privacy-Safe, No PII)
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-label-sm font-mono text-dark-primary">
            {gaEvents.map((ev) => (
              <div key={ev} className="px-2.5 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant">
                {ev}
              </div>
            ))}
          </div>
        </div>
      </form>
    );
  }

  return null;
};
