import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { MediaTrashItem, TrashItemType, TrashSettings } from '../types/platform';

interface AdminTrashViewProps {
  onRefreshAll: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const FILTER_TABS: Array<{ id: 'all' | TrashItemType; label: string }> = [
  { id: 'all', label: 'All Items' },
  { id: 'movie', label: 'Movies' },
  { id: 'series', label: 'Series' },
  { id: 'episode', label: 'Episodes' },
  { id: 'video_file', label: 'Video Sources' },
  { id: 'image_asset', label: 'Images' },
];

export const AdminTrashView: React.FC<AdminTrashViewProps> = ({ onRefreshAll, onToast }) => {
  const [items, setItems] = useState<MediaTrashItem[]>([]);
  const [settings, setSettings] = useState<TrashSettings>({
    autoCleanupEnabled: false,
    retentionDays: 30,
    lastCleanupAt: null,
  });
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'all' | TrashItemType>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<
    null | { kind: 'single'; item: MediaTrashItem } | { kind: 'bulk'; ids?: string[] }
  >(null);

  const loadTrash = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminGetTrash();
      setItems(res.trashItems);
      setSettings(res.trashSettings);
      setSelectedIds([]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load Trash Center.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter !== 'all' && item.itemType !== typeFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.parentTitle || '').toLowerCase().includes(q) ||
        (item.subtitle || '').toLowerCase().includes(q) ||
        item.deletedByEmail.toLowerCase().includes(q)
      );
    });
  }, [items, typeFilter, search]);

  const handleRestore = async (item: MediaTrashItem) => {
    setBusyId(item.id);
    try {
      const res = await api.adminRestoreTrashItem(item.id);
      setItems(res.trashItems);
      setSelectedIds((prev) => prev.filter((id) => id !== item.id));
      await onRefreshAll();
      onToast(res.message || `Restored "${item.title}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Restore failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmMode) return;
    setBusyId('confirm-delete');
    try {
      if (confirmMode.kind === 'single') {
        const res = await api.adminPermanentlyDeleteTrashItem(confirmMode.item.id);
        setItems(res.trashItems);
        setSelectedIds((prev) => prev.filter((id) => id !== confirmMode.item.id));
        onToast(
          `Permanently deleted "${confirmMode.item.title}". Removed ${res.deletedFiles.length} unshared file(s); preserved ${res.preservedSharedFiles.length} shared file(s).`,
        );
      } else {
        const res = await api.adminEmptyTrash(confirmMode.ids);
        setItems(res.trashItems);
        setSelectedIds([]);
        onToast(
          `Emptied ${res.deletedCount} item(s). Deleted ${res.deletedFiles.length} unshared file(s); preserved ${res.preservedSharedFiles.length} shared file(s).`,
        );
      }
      setConfirmMode(null);
      await onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Permanent deletion failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('settings');
    try {
      const res = await api.adminSaveTrashSettings(settings);
      setSettings(res.trashSettings);
      onToast('Trash auto-cleanup retention settings saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save retention settings.', true);
    } finally {
      setBusyId(null);
    }
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allFilteredSelected = filtered.length > 0 && filtered.every((item) => selectedIds.includes(item.id));

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Header & Retention Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-md">
        <div className="lg:col-span-2 bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col justify-between gap-3">
          <div>
            <h2 className="font-title text-title-lg text-dark-on-surface">
              Media Trash &amp; Safe Recovery ({items.length})
            </h2>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Soft-deleted movies, series, episodes, video sources, and images are held here before physical disk cleanup. Shared media files remain protected until their last active reference is purged.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmMode({ kind: 'bulk', ids: selectedIds })}
                className="px-3.5 py-2 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
              >
                Permanently Delete Selected ({selectedIds.length})
              </button>
            )}
            <button
              type="button"
              disabled={!items.length}
              onClick={() => setConfirmMode({ kind: 'bulk' })}
              className="px-3.5 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-error disabled:opacity-40"
            >
              Empty All Trash
            </button>
            <button
              type="button"
              onClick={() => void loadTrash()}
              className="px-3.5 py-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
            >
              Refresh Trash
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSaveSettings}
          className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-2.5"
        >
          <h3 className="font-title text-title-md">Auto-Cleanup Retention</h3>
          <label className="flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              checked={settings.autoCleanupEnabled}
              onChange={(e) => setSettings({ ...settings, autoCleanupEnabled: e.target.checked })}
            />
            <span>Auto-purge expired trash items</span>
          </label>
          <label className="flex items-center justify-between gap-2 text-body-sm">
            <span className="text-dark-on-surface-variant">Retention (days)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={settings.retentionDays}
              onChange={(e) => setSettings({ ...settings, retentionDays: Number(e.target.value) })}
              className="w-24 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm tabular-nums"
            />
          </label>
          <button
            type="submit"
            disabled={busyId === 'settings'}
            className="mt-auto py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
          >
            {busyId === 'settings' ? 'Saving...' : 'Save Retention Rules'}
          </button>
        </form>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 bg-dark-surface-container p-1 rounded border border-dark-outline-variant">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`px-3 py-1.5 rounded font-label text-label-sm whitespace-nowrap ${
                typeFilter === tab.id
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search deleted items, reasons, or actor..."
          className="w-full sm:w-72 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
        />
      </div>

      {/* Trash Table */}
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant overflow-x-auto">
        {loading ? (
          <div className="p-gutter-xl text-center text-dark-on-surface-variant">Loading trash items...</div>
        ) : !filtered.length ? (
          <div className="p-gutter-xl text-center text-dark-on-surface-variant">
            Trash is empty for the current filter. Soft-deleted catalog items and files will appear here for safe recovery.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-body-sm">
            <thead>
              <tr className="border-b border-dark-outline-variant text-dark-on-surface-variant font-label text-label-sm">
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all filtered trash items"
                    checked={allFilteredSelected}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filtered.map((item) => item.id) : [])
                    }
                  />
                </th>
                <th className="p-3">Item &amp; Type</th>
                <th className="p-3">Size &amp; Storage</th>
                <th className="p-3">Deleted</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.id} className="border-b border-dark-outline-variant/60 hover:bg-dark-surface-container-high/30">
                  <td className="p-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${item.title}`}
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleSelected(item.id)}
                    />
                  </td>
                  <td className="p-3">
                    <div className="font-title text-dark-on-surface">{item.title}</div>
                    <div className="text-label-sm text-dark-on-surface-variant">
                      {item.itemType.replace('_', ' ')}
                      {item.parentTitle ? ` · ${item.parentTitle}` : ''}
                      {item.subtitle ? ` · ${item.subtitle}` : ''}
                    </div>
                  </td>
                  <td className="p-3 tabular-nums text-dark-on-surface-variant">
                    <div>{item.fileSizeLabel || '0 B'}</div>
                    <div className="text-label-sm">
                      {item.storageProvider || 'none'} · {item.referencedPaths.length} file ref(s)
                    </div>
                  </td>
                  <td className="p-3 tabular-nums text-label-sm text-dark-on-surface-variant">
                    <div>{item.deletedAt.slice(0, 16).replace('T', ' ')}</div>
                    <div>By {item.deletedByEmail}</div>
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleRestore(item)}
                        className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm disabled:opacity-50"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => setConfirmMode({ kind: 'single', item })}
                        className="px-3 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm disabled:opacity-50"
                      >
                        Delete Forever
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Confirmation Modal */}
      {confirmMode && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-lg text-dark-on-surface">
              {confirmMode.kind === 'single'
                ? `Permanently Delete "${confirmMode.item.title}"?`
                : confirmMode.ids
                  ? `Permanently Delete ${confirmMode.ids.length} Selected Item(s)?`
                  : `Empty Entire Trash (${items.length} Item(s))?`}
            </h3>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              This cannot be undone. Reference-counted cleanup will delete unreferenced local/S3 media files while
              automatically preserving any file path still linked to another active movie, series, or episode.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmMode(null)}
                className="px-3.5 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === 'confirm-delete'}
                onClick={handleConfirmDelete}
                className="px-3.5 py-2 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm disabled:opacity-50"
              >
                {busyId === 'confirm-delete' ? 'Deleting...' : 'Confirm Permanent Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
