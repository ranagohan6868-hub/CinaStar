import React, { useEffect, useRef, useState } from 'react';
import {
  SavedResumableUploadEntry,
  api,
  getResumableUploadFingerprint,
  listSavedResumableUploads,
  removeSavedResumableUpload,
} from '../api/client';
import {
  DownloadAccessLevel,
  EffectiveCapacitySummary,
  GlobalResolutionSettings,
  ResolutionAccessLevel,
  ResolutionAccessMap,
  SourceTestResult,
  StorageSettingsConfig,
  SubtitleTrackItem,
  VIDEO_RESOLUTIONS,
  VideoResolution,
  VideoSourceCategory,
  VideoSourceFormat,
  VideoSourceItem,
} from '../types/platform';

interface VideoSourcesManagerProps {
  title?: string;
  movieId?: string;
  videoSources: VideoSourceItem[];
  resolutionAccess?: Partial<ResolutionAccessMap>;
  globalDefaults?: GlobalResolutionSettings;
  downloadsEnabled: boolean;
  defaultQuality?: VideoResolution | 'auto';
  onChangeDefaultQuality?: (val: VideoResolution | 'auto') => void;
  onChangeDownloadsEnabled: (val: boolean) => void;
  onChangeVideoSources: (next: VideoSourceItem[]) => void;
  onChangeResolutionAccess: (next: Partial<ResolutionAccessMap>) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

interface QueuedVideoUpload {
  id: string;
  file: File;
  resolution: VideoResolution;
  language: string;
  audioQuality: string;
  sourceLabel: string;
  providerName: string;
  replaceResolution?: boolean;
  status: 'queued' | 'uploading' | 'paused' | 'completed' | 'error' | 'cancelled';
  progress: number;
  uploadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  uploadId?: string;
  error?: string;
}

interface DuplicatePromptState {
  files: File[];
  resolution: VideoResolution;
  reason: string;
}

const DEFAULT_FALLBACK_RULES: Record<VideoResolution, { watchAccess: ResolutionAccessLevel; downloadAccess: DownloadAccessLevel }> = {
  '240p': { watchAccess: 'free', downloadAccess: 'free' },
  '360p': { watchAccess: 'free', downloadAccess: 'free' },
  '480p': { watchAccess: 'free', downloadAccess: 'free' },
  '720p': { watchAccess: 'free', downloadAccess: 'free' },
  '1080p': { watchAccess: 'premium', downloadAccess: 'premium' },
  '1440p': { watchAccess: 'premium', downloadAccess: 'premium' },
  '2160p': { watchAccess: 'premium', downloadAccess: 'premium' },
};

const ALLOWED_VIDEO_EXTS = new Set(['mp4', 'webm', 'm3u8', 'mpd', 'mkv', 'mov', 'avi', 'm4v']);

type VideoFormatChoice = 'mp4' | 'webm' | 'mkv' | 'mov' | 'avi' | 'm4v' | 'm3u8' | 'mpd' | 'embed';

function choiceToCategory(choice: VideoFormatChoice): VideoSourceCategory {
  if (choice === 'm3u8') return 'hls';
  if (choice === 'mpd') return 'dash';
  if (choice === 'embed') return 'embed';
  return 'mp4';
}

function choiceToFormat(choice: VideoFormatChoice): VideoSourceFormat {
  return choice;
}

function sourceToChoice(src: VideoSourceItem): VideoFormatChoice {
  if (src.sourceCategory === 'embed' || src.videoFormat === 'embed') return 'embed';
  if (src.sourceCategory === 'hls' || src.videoFormat === 'm3u8') return 'm3u8';
  if (src.sourceCategory === 'dash' || src.videoFormat === 'mpd') return 'mpd';
  if (src.videoFormat === 'webm') return 'webm';
  if (src.videoFormat === 'mkv') return 'mkv';
  if (src.videoFormat === 'mov') return 'mov';
  if (src.videoFormat === 'avi') return 'avi';
  if (src.videoFormat === 'm4v') return 'm4v';
  return 'mp4';
}

function inferChoiceFromUrl(url: string, fallback: VideoFormatChoice): VideoFormatChoice {
  const lower = url.toLowerCase();
  if (lower.includes('.m3u8')) return 'm3u8';
  if (lower.includes('.mpd')) return 'mpd';
  if (lower.includes('.webm')) return 'webm';
  if (lower.includes('.mkv')) return 'mkv';
  if (lower.includes('.mov')) return 'mov';
  if (lower.includes('.avi')) return 'avi';
  if (lower.includes('.m4v')) return 'm4v';
  if (
    lower.includes('youtube.com/embed') ||
    lower.includes('youtube-nocookie.com/embed') ||
    lower.includes('player.vimeo.com') ||
    lower.includes('mediadelivery.net/embed')
  ) {
    return 'embed';
  }
  return fallback;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '—';
  const mbps = bps / (1024 * 1024);
  if (mbps >= 1) return `${mbps.toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(bps / 1024))} KB/s`;
}

function formatEta(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec <= 0) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

export const VideoSourcesManager: React.FC<VideoSourcesManagerProps> = ({
  title = 'Multi-Resolution Video Sources & Smart Access Rules',
  movieId,
  videoSources,
  resolutionAccess = {},
  globalDefaults,
  downloadsEnabled,
  defaultQuality = 'auto',
  onChangeDefaultQuality,
  onChangeDownloadsEnabled,
  onChangeVideoSources,
  onChangeResolutionAccess,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sourcesRef = useRef<VideoSourceItem[]>(videoSources);
  sourcesRef.current = videoSources;

  const controllersRef = useRef<Record<string, AbortController>>({});
  const pausedFlagsRef = useRef<Record<string, boolean>>({});
  const cancelledFlagsRef = useRef<Record<string, boolean>>({});
  const uploadIdsRef = useRef<Record<string, string>>({});

  const [targetRes, setTargetRes] = useState<VideoResolution>('720p');
  const [sourceLang, setSourceLang] = useState('Original');
  const [audioQuality, setAudioQuality] = useState('AAC 2.0');
  const [sourceChoice, setSourceChoice] = useState<VideoFormatChoice>('mp4');
  const [sourceLabel, setSourceLabel] = useState('Main Server');
  const [providerName, setProviderName] = useState('Direct CDN');
  const [externalUrl, setExternalUrl] = useState('');
  const [externalDownloadUrl, setExternalDownloadUrl] = useState('');
  const [priority, setPriority] = useState<number>(1);
  const [makeDefault, setMakeDefault] = useState<boolean>(false);

  const [testingUrl, setTestingUrl] = useState(false);
  const [testResult, setTestResult] = useState<SourceTestResult | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<VideoSourceItem | null>(null);

  const [draggingZone, setDraggingZone] = useState(false);
  const [queue, setQueue] = useState<QueuedVideoUpload[]>([]);
  const [duplicatePrompt, setDuplicatePrompt] = useState<DuplicatePromptState | null>(null);
  const [storageCapacity, setStorageCapacity] = useState<{
    settings: StorageSettingsConfig;
    capacity: EffectiveCapacitySummary;
  } | null>(null);
  const [savedResumables, setSavedResumables] = useState<SavedResumableUploadEntry[]>(() => listSavedResumableUploads());

  useEffect(() => {
    let active = true;
    api
      .getVideoUploadCapacity()
      .then((res) => {
        if (active) setStorageCapacity({ settings: res.settings, capacity: res.capacity });
      })
      .catch(() => {});
    return () => {
      active = false;
      Object.values(controllersRef.current).forEach((c) => c.abort());
    };
  }, []);

  const inferResolutionFromFile = (fileName: string, fallback: VideoResolution): VideoResolution => {
    const lower = fileName.toLowerCase();
    for (const res of VIDEO_RESOLUTIONS) {
      if (lower.includes(res)) return res;
    }
    if (lower.includes('4k') || lower.includes('uhd')) return '2160p';
    return fallback;
  };

  const runQueueItem = async (item: QueuedVideoUpload, resumeExistingId?: string) => {
    const controller = new AbortController();
    controllersRef.current[item.id] = controller;
    pausedFlagsRef.current[item.id] = false;
    cancelledFlagsRef.current[item.id] = false;

    setQueue((prev) =>
      prev.map((q) =>
        q.id === item.id ? { ...q, status: 'uploading', error: undefined } : q,
      ),
    );

    const waitWhilePaused = async (): Promise<boolean> => {
      while (pausedFlagsRef.current[item.id]) {
        if (cancelledFlagsRef.current[item.id] || controller.signal.aborted) return false;
        await new Promise((r) => window.setTimeout(r, 250));
      }
      return !cancelledFlagsRef.current[item.id] && !controller.signal.aborted;
    };

    try {
      const fingerprint = getResumableUploadFingerprint(item.file);
      const matchedSaved = listSavedResumableUploads().find(
        (s) => s.fingerprint === fingerprint && s.resolution === item.resolution,
      );
      const effectiveResumeId = resumeExistingId || uploadIdsRef.current[item.id] || matchedSaved?.uploadId;
      const uploaded = await api.uploadVideoChunked(item.file, item.resolution, {
        language: item.language,
        audioQuality: item.audioQuality,
        existingUploadId: effectiveResumeId,
        chunkSizeMb: storageCapacity?.settings.chunkSizeMb || 4,
        provider: storageCapacity?.settings.activeProvider || 'local',
        s3Ready: Boolean(
          storageCapacity?.settings.activeProvider === 's3' &&
            storageCapacity?.settings.s3.hasCredentials &&
            storageCapacity?.settings.s3.bucket,
        ),
        signal: controller.signal,
        waitWhilePaused,
        onInit: (uploadId) => {
          uploadIdsRef.current[item.id] = uploadId;
          setQueue((prev) => prev.map((q) => (q.id === item.id ? { ...q, uploadId } : q)));
          setSavedResumables(listSavedResumableUploads());
        },
        onProgress: (pct, telemetry) => {
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    progress: pct,
                    uploadedBytes: telemetry.uploadedBytes,
                    totalBytes: telemetry.totalBytes,
                    speedBps: telemetry.speedBps,
                    etaSeconds: telemetry.etaSeconds,
                    uploadId: telemetry.uploadId,
                  }
                : q,
            ),
          );
        },
      });
      setSavedResumables(listSavedResumableUploads());

      const currentSources = sourcesRef.current;
      const sourceCategoryFromFmt: VideoSourceCategory =
        uploaded.videoFormat === 'm3u8'
          ? 'hls'
          : uploaded.videoFormat === 'mpd'
            ? 'dash'
            : uploaded.videoFormat === 'embed'
              ? 'embed'
              : 'mp4';
      const source: VideoSourceItem = {
        ...uploaded,
        sourceCategory: sourceCategoryFromFmt,
        sourceLabel: item.sourceLabel || `${item.resolution} Local File`,
        providerName:
          item.providerName ||
          (uploaded.storageProvider === 's3' ? 'S3 Object Storage' : 'Private Storage'),
        priority: currentSources.length + 1,
        isDefault: currentSources.length === 0,
      };

      const baseList = item.replaceResolution
        ? currentSources.filter((s) => s.resolution !== item.resolution)
        : currentSources;
      const updated = [...baseList, source];
      sourcesRef.current = updated;
      onChangeVideoSources(updated);

      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'completed',
                progress: 100,
                uploadedBytes: item.file.size,
                speedBps: 0,
                etaSeconds: 0,
              }
            : q,
        ),
      );
      onToast(`Uploaded ${item.resolution} video source (${source.fileSizeLabel}).`);
    } catch (err) {
      if (cancelledFlagsRef.current[item.id]) {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'cancelled', speedBps: 0, etaSeconds: null } : q,
          ),
        );
      } else {
        const msg = err instanceof Error ? err.message : 'Video upload failed.';
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'error', error: msg, speedBps: 0 } : q,
          ),
        );
        onToast(msg, true);
      }
    } finally {
      delete controllersRef.current[item.id];
    }
  };

  const enqueueFiles = (files: File[], mode: 'prompt' | 'replace' | 'keep' = 'prompt') => {
    const validFiles: File[] = [];
    const effectiveMaxBytes = storageCapacity?.capacity.effectiveMaxUploadBytes || 0;
    for (const f of files) {
      const ext = f.name.split('.').pop()?.toLowerCase() || '';
      if (!ALLOWED_VIDEO_EXTS.has(ext)) {
        onToast(`"${f.name}" has unsupported format. Allowed: .mp4, .webm, .mkv, .mov, .avi, .m4v, .m3u8, .mpd`, true);
        continue;
      }
      if (effectiveMaxBytes > 0 && f.size > effectiveMaxBytes) {
        onToast(
          `"${f.name}" (${formatBytes(f.size)}) exceeds real server limit ${storageCapacity?.capacity.effectiveMaxUploadFormatted} (${storageCapacity?.capacity.limitingFactorLabel}).`,
          true,
        );
        continue;
      }
      validFiles.push(f);
    }
    if (validFiles.length === 0) return;

    if (mode === 'prompt') {
      const firstRes = validFiles.length === 1 ? targetRes : inferResolutionFromFile(validFiles[0].name, targetRes);
      const duplicateByName = validFiles.find((f) =>
        sourcesRef.current.some((s) => (s.fileName || '').toLowerCase() === f.name.toLowerCase()),
      );
      const duplicateBySlot = validFiles.find((f, idx) => {
        const res = idx === 0 && validFiles.length === 1 ? targetRes : inferResolutionFromFile(f.name, targetRes);
        return sourcesRef.current.some((s) => s.resolution === res);
      });

      if (duplicateByName || duplicateBySlot) {
        const conflictFile = duplicateByName || duplicateBySlot!;
        const reason = duplicateByName
          ? `A video file named "${conflictFile.name}" is already attached to this title.`
          : `A ${firstRes} video source is already attached. Choose whether to add an alternate source or replace the existing ${firstRes} slot.`;
        setDuplicatePrompt({ files: validFiles, resolution: firstRes, reason });
        return;
      }
    }

    const newItems: QueuedVideoUpload[] = validFiles.map((file, idx) => {
      const res =
        validFiles.length === 1
          ? targetRes
          : inferResolutionFromFile(file.name, VIDEO_RESOLUTIONS[idx % VIDEO_RESOLUTIONS.length] || targetRes);
      return {
        id: `vq-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        resolution: res,
        language: sourceLang.trim() || 'Original',
        audioQuality: audioQuality.trim() || 'AAC 2.0',
        sourceLabel: sourceLabel.trim() || `${res} Upload`,
        providerName: 'Private Storage',
        replaceResolution: mode === 'replace',
        status: 'queued',
        progress: 0,
        uploadedBytes: 0,
        totalBytes: file.size,
        speedBps: 0,
        etaSeconds: null,
      };
    });

    setQueue((prev) => [...newItems, ...prev]);

    void (async () => {
      for (const item of newItems) {
        await runQueueItem(item);
      }
    })();
  };

  const togglePauseItem = (item: QueuedVideoUpload) => {
    const currentlyPaused = Boolean(pausedFlagsRef.current[item.id]);
    const nextPaused = !currentlyPaused;
    pausedFlagsRef.current[item.id] = nextPaused;
    const uploadId = item.uploadId || uploadIdsRef.current[item.id];
    if (nextPaused && uploadId && storageCapacity?.settings.activeProvider !== 's3') {
      void api.pauseVideoUpload(uploadId).catch(() => {});
    }
    setQueue((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? { ...q, status: nextPaused ? 'paused' : 'uploading', speedBps: nextPaused ? 0 : q.speedBps }
          : q,
      ),
    );
  };

  const cancelQueueItem = async (item: QueuedVideoUpload) => {
    cancelledFlagsRef.current[item.id] = true;
    pausedFlagsRef.current[item.id] = false;
    controllersRef.current[item.id]?.abort();
    const uploadId = item.uploadId || uploadIdsRef.current[item.id];
    if (uploadId) {
      removeSavedResumableUpload(uploadId);
      setSavedResumables(listSavedResumableUploads());
      await api.cancelVideoUpload(uploadId).catch(() => {});
    }
    setQueue((prev) =>
      prev.map((q) =>
        q.id === item.id ? { ...q, status: 'cancelled', speedBps: 0, etaSeconds: null } : q,
      ),
    );
  };

  const handleTestUrl = async (urlToTest: string, catToTest: VideoSourceCategory) => {
    const clean = urlToTest.trim();
    if (!clean || !/^https?:\/\//i.test(clean)) {
      onToast('Enter a valid http:// or https:// URL before testing.', true);
      return;
    }
    setTestingUrl(true);
    setTestResult(null);
    try {
      const res = await api.adminTestSource(clean, catToTest);
      setTestResult(res.result);
      onToast(res.result.message, !res.result.ok);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Source test failed.';
      setTestResult({
        ok: false,
        playable: false,
        sourceCategory: catToTest,
        message: msg,
      });
      onToast(msg, true);
    } finally {
      setTestingUrl(false);
    }
  };

  const handleAddExternalUrl = () => {
    const clean = externalUrl.trim();
    if (!clean || !/^https?:\/\//i.test(clean)) {
      onToast('Enter a valid http:// or https:// video stream or embed URL.', true);
      return;
    }
    const cat = choiceToCategory(sourceChoice);
    const fmt = choiceToFormat(sourceChoice);
    if (cat === 'embed' && !/^https:\/\//i.test(clean)) {
      onToast('Embedded iframe player URLs must use HTTPS.', true);
      return;
    }
    const cleanDl = externalDownloadUrl.trim();
    if (cleanDl && !/^https?:\/\//i.test(cleanDl)) {
      onToast('Download URL must start with http:// or https://.', true);
      return;
    }

    const isEmbed = cat === 'embed';
    const shouldBeDefault = makeDefault || videoSources.length === 0;
    const baseSources = shouldBeDefault
      ? videoSources.map((s) => ({ ...s, isDefault: false }))
      : videoSources;

    const downloadableFmt = ['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v'].includes(fmt);
    const newSource: VideoSourceItem = {
      id: `src-${targetRes}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      resolution: targetRes,
      sourceType: isEmbed ? 'embed' : 'url',
      sourceCategory: cat,
      sourceLabel: sourceLabel.trim() || `${targetRes} ${cat.toUpperCase()}`,
      providerName: providerName.trim() || (isEmbed ? 'Authorized Embed' : 'External CDN'),
      storageKey: null,
      externalUrl: clean,
      streamUrl: isEmbed ? null : clean,
      embedUrl: isEmbed ? clean : null,
      downloadUrl: !isEmbed && cleanDl ? cleanDl : (!isEmbed && downloadableFmt ? clean : null),
      fileName: `${targetRes}.${fmt}`,
      fileSizeBytes: 0,
      fileSizeLabel: isEmbed ? 'Embed Player' : fmt === 'm3u8' ? 'HLS Adaptive' : fmt === 'mpd' ? 'DASH Adaptive' : 'External URL',
      videoFormat: fmt,
      language: sourceLang.trim() || 'Original',
      audioQuality: audioQuality.trim() || 'AAC 2.0',
      priority: Number.isFinite(priority) && priority > 0 ? Math.round(priority) : baseSources.length + 1,
      isDefault: shouldBeDefault,
      status: 'active',
      watchEnabled: true,
      downloadEnabled: !isEmbed && Boolean(cleanDl || downloadableFmt),
      uploadedAt: new Date().toISOString(),
    };

    onChangeVideoSources([...baseSources, newSource]);
    setExternalUrl('');
    setExternalDownloadUrl('');
    setTestResult(null);
    onToast(`Added ${targetRes} ${fmt.toUpperCase()} source (${newSource.sourceLabel}).`);
  };

  const toggleSourceField = (id: string, field: 'status' | 'watchEnabled' | 'downloadEnabled') => {
    onChangeVideoSources(
      videoSources.map((s) => {
        if (s.id !== id) return s;
        if (field === 'status') {
          return { ...s, status: s.status === 'active' ? 'disabled' : 'active' };
        }
        return { ...s, [field]: !s[field] };
      }),
    );
  };

  const setDefaultSource = (id: string) => {
    onChangeVideoSources(
      videoSources.map((s) => ({
        ...s,
        isDefault: s.id === id,
      })),
    );
    onToast('Default playback source updated.');
  };

  const saveEditDraft = () => {
    if (!editDraft) return;
    const choice = sourceToChoice(editDraft);
    const updatedCategory = choiceToCategory(choice);
    const isEmbed = updatedCategory === 'embed';
    const nextFmt = choiceToFormat(choice);
    const cleaned: VideoSourceItem = {
      ...editDraft,
      sourceCategory: updatedCategory,
      sourceType: editDraft.sourceType === 'upload' ? 'upload' : isEmbed ? 'embed' : 'url',
      videoFormat: nextFmt,
      streamUrl: editDraft.sourceType === 'upload' ? editDraft.streamUrl : isEmbed ? null : (editDraft.streamUrl || editDraft.externalUrl || null),
      embedUrl: isEmbed ? (editDraft.embedUrl || editDraft.externalUrl || null) : null,
      externalUrl: isEmbed
        ? (editDraft.embedUrl || editDraft.externalUrl || null)
        : (editDraft.streamUrl || editDraft.externalUrl || null),
    };
    const nextList = videoSources.map((s) => {
      if (s.id === cleaned.id) return cleaned;
      if (cleaned.isDefault) return { ...s, isDefault: false };
      return s;
    });
    onChangeVideoSources(nextList);
    setEditingId(null);
    setEditDraft(null);
    onToast(`Updated source "${cleaned.sourceLabel || cleaned.resolution}".`);
  };

  const removeSource = (id: string) => {
    onChangeVideoSources(videoSources.filter((s) => s.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setEditDraft(null);
    }
  };

  const setRuleOverride = (
    resKey: VideoResolution,
    watchVal: 'inherit' | ResolutionAccessLevel,
    dlVal: 'inherit' | DownloadAccessLevel,
  ) => {
    const next = { ...resolutionAccess };
    if (watchVal === 'inherit' && dlVal === 'inherit') {
      delete next[resKey];
    } else {
      const globalRule = globalDefaults?.rules[resKey] || DEFAULT_FALLBACK_RULES[resKey];
      next[resKey] = {
        watchAccess: watchVal === 'inherit' ? globalRule.watchAccess : watchVal,
        downloadAccess: dlVal === 'inherit' ? globalRule.downloadAccess : dlVal,
      };
    }
    onChangeResolutionAccess(next);
  };

  const sortedSources = videoSources.slice().sort((a, b) => {
    if (Boolean(a.isDefault) !== Boolean(b.isDefault)) return a.isDefault ? -1 : 1;
    const pa = a.priority ?? 99;
    const pb = b.priority ?? 99;
    if (pa !== pb) return pa - pb;
    return VIDEO_RESOLUTIONS.indexOf(a.resolution) - VIDEO_RESOLUTIONS.indexOf(b.resolution);
  });

  return (
    <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dark-outline-variant pb-2">
        <div>
          <h3 className="font-title text-title-md text-dark-on-surface">{title}</h3>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            Upload local video files (.mp4, .mkv, .webm, .mov, .avi, .m4v, .m3u8, .mpd) or attach external CDN, HLS, MPEG-DASH, and allowlisted embed sources.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {onChangeDefaultQuality && (
            <label className="flex items-center gap-2 text-body-sm font-label">
              <span className="text-dark-on-surface-variant">Default Quality:</span>
              <select
                aria-label="Default playback quality"
                value={defaultQuality}
                onChange={(e) => onChangeDefaultQuality(e.target.value as VideoResolution | 'auto')}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm"
              >
                <option value="auto">Auto (Default / ABR)</option>
                {VIDEO_RESOLUTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex items-center gap-2 text-body-sm font-label">
            <input
              type="checkbox"
              checked={downloadsEnabled}
              onChange={(e) => onChangeDownloadsEnabled(e.target.checked)}
            />
            <span>Allow Downloads for this Title</span>
          </label>
        </div>
      </div>

      {/* Add / Upload Video Source Bar + Drag & Drop */}
      <div className="bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-gutter-sm flex flex-col gap-3">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".mp4,.webm,.m3u8,.mpd,.mkv,.mov,.avi,.m4v,video/mp4,video/webm,video/x-matroska,video/quicktime,video/x-msvideo,video/x-m4v,video/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              enqueueFiles(Array.from(e.target.files));
            }
            e.target.value = '';
          }}
        />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Target Resolution</span>
            <select
              value={targetRes}
              onChange={(e) => setTargetRes(e.target.value as VideoResolution)}
              className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            >
              {VIDEO_RESOLUTIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Audio Language</span>
            <input
              type="text"
              value={sourceLang}
              onChange={(e) => setSourceLang(e.target.value)}
              placeholder="Original / English"
              className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Audio Profile</span>
            <input
              type="text"
              value={audioQuality}
              onChange={(e) => setAudioQuality(e.target.value)}
              placeholder="AAC 2.0 / Dolby 5.1"
              className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-1.5 px-3 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
            >
              Select Local Video(s)
            </button>
          </div>
        </div>

        {/* Infrastructure Capacity & Resumable Status Strip */}
        {storageCapacity && (
          <div className="rounded bg-dark-surface-container border border-dark-outline-variant px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-label-sm">
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span className="font-label text-dark-primary">
                {storageCapacity.settings.activeProvider === 's3' && storageCapacity.settings.s3.hasCredentials
                  ? `S3 Direct (${storageCapacity.settings.s3.bucket || 'bucket'})`
                  : `Private Vault (${storageCapacity.settings.chunkSizeMb} MB chunks)`}
              </span>
              <span className="text-dark-on-surface">
                Effective Max: <strong>{storageCapacity.capacity.effectiveMaxUploadFormatted}</strong> ({storageCapacity.capacity.limitingFactorLabel})
              </span>
              <span className="text-dark-on-surface-variant">
                Configured Ceiling: {storageCapacity.capacity.configuredMaxUploadFormatted}
              </span>
            </div>
            <span className="text-dark-on-surface-variant tabular-nums">
              Free Space: {formatBytes(storageCapacity.capacity.diskFreeBytes)}
            </span>
          </div>
        )}

        {savedResumables.length > 0 && queue.length === 0 && (
          <div className="rounded bg-accent-gold/10 border border-accent-gold/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-label-sm">
            <span className="text-dark-on-surface">
              Interrupted upload session saved ({savedResumables[0].fileName} · {savedResumables[0].resolution}). Re-select the same file to auto-resume remaining chunks.
            </span>
            <button
              type="button"
              onClick={() => {
                savedResumables.forEach((entry) => removeSavedResumableUpload(entry.uploadId));
                setSavedResumables([]);
              }}
              className="font-label text-accent-gold hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Drag & Drop Local Video Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDraggingZone(true);
          }}
          onDragLeave={() => setDraggingZone(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDraggingZone(false);
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              enqueueFiles(Array.from(e.dataTransfer.files));
            }
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded border border-dashed px-4 py-4 text-center cursor-pointer transition-colors ${
            draggingZone
              ? 'border-dark-primary bg-dark-primary-container/15 text-dark-primary'
              : 'border-dark-outline-variant bg-dark-surface-container text-dark-on-surface-variant hover:border-dark-primary'
          }`}
        >
          <div className="flex flex-col items-center gap-1">
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              movie
            </span>
            <span className="font-label text-label-sm">
              Drag &amp; drop local video files here (.mp4, .mkv, .webm, .mov, .avi, .m4v, .m3u8, .mpd)
            </span>
            <span className="text-label-sm text-dark-on-surface-variant/80">
              Filenames containing 720p / 1080p / 4K auto-map when queueing multiple files · Chunked &amp; resumable uploads bypass PHP/proxy single-request limits
            </span>
          </div>
        </div>

        {/* Duplicate Confirmation Prompt */}
        {duplicatePrompt && (
          <div className="rounded bg-accent-gold/10 border border-accent-gold/40 p-3 flex flex-wrap items-center justify-between gap-2 text-body-sm">
            <div className="min-w-0">
              <div className="font-title text-title-sm text-accent-gold">Existing Video Source Detected</div>
              <div className="text-dark-on-surface-variant">{duplicatePrompt.reason}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDuplicatePrompt(null)}
                className="px-3 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const filesToRun = duplicatePrompt.files;
                  setDuplicatePrompt(null);
                  enqueueFiles(filesToRun, 'keep');
                }}
                className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-primary text-dark-primary font-label text-label-sm"
              >
                Keep Existing &amp; Add Alternate
              </button>
              <button
                type="button"
                onClick={() => {
                  const filesToRun = duplicatePrompt.files;
                  setDuplicatePrompt(null);
                  enqueueFiles(filesToRun, 'replace');
                }}
                className="px-3 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
              >
                Replace Slot &amp; Upload
              </button>
            </div>
          </div>
        )}

        {/* Active & Recent Upload Queue */}
        {queue.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-label-sm font-label text-dark-on-surface-variant">
              <span>Local Video Upload Queue ({queue.length})</span>
              {queue.some((q) => ['completed', 'cancelled'].includes(q.status)) && (
                <button
                  type="button"
                  onClick={() =>
                    setQueue((prev) => prev.filter((q) => !['completed', 'cancelled'].includes(q.status)))
                  }
                  className="text-dark-primary hover:underline"
                >
                  Clear Finished
                </button>
              )}
            </div>
            {queue.map((item) => (
              <div
                key={item.id}
                className="rounded bg-dark-surface-container border border-dark-outline-variant p-2.5 flex flex-col gap-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-label-sm font-label">
                  <span className="truncate text-dark-on-surface">
                    {item.file.name} · <span className="text-dark-primary">{item.resolution}</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0 tabular-nums">
                    <span className="text-dark-on-surface-variant">
                      {formatBytes(item.uploadedBytes)} / {formatBytes(item.totalBytes)}
                    </span>
                    {item.status === 'uploading' && (
                      <span className="text-dark-primary">
                        {formatSpeed(item.speedBps)} · ETA {formatEta(item.etaSeconds)}
                      </span>
                    )}
                    <span
                      className={
                        item.status === 'completed'
                          ? 'text-emerald-400'
                          : item.status === 'error' || item.status === 'cancelled'
                            ? 'text-dark-error'
                            : item.status === 'paused'
                              ? 'text-accent-gold'
                              : 'text-dark-primary'
                      }
                    >
                      {item.status === 'paused'
                        ? `Paused (${item.progress}%)`
                        : item.status === 'completed'
                          ? 'Completed 100%'
                          : item.status === 'cancelled'
                            ? 'Cancelled'
                            : item.status === 'error'
                              ? 'Failed'
                              : `${item.progress}%`}
                    </span>
                  </div>
                </div>

                <div className="w-full h-1.5 rounded bg-dark-surface-container-lowest overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      item.status === 'completed'
                        ? 'bg-emerald-400'
                        : item.status === 'error' || item.status === 'cancelled'
                          ? 'bg-dark-error'
                          : item.status === 'paused'
                            ? 'bg-accent-gold'
                            : 'bg-dark-primary'
                    }`}
                    style={{ width: `${item.progress}%` }}
                  />
                </div>

                {item.error && <div className="text-label-sm text-dark-error">{item.error}</div>}

                <div className="flex items-center justify-end gap-2">
                  {(item.status === 'uploading' || item.status === 'paused') && (
                    <button
                      type="button"
                      onClick={() => togglePauseItem(item)}
                      className="px-2 py-0.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                    >
                      {item.status === 'paused' ? 'Resume' : 'Pause'}
                    </button>
                  )}
                  {(item.status === 'uploading' || item.status === 'paused' || item.status === 'queued') && (
                    <button
                      type="button"
                      onClick={() => cancelQueueItem(item)}
                      className="px-2 py-0.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Cancel
                    </button>
                  )}
                  {(item.status === 'error' || item.status === 'cancelled') && (
                    <button
                      type="button"
                      onClick={() => runQueueItem(item, item.uploadId)}
                      className="px-2 py-0.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                    >
                      Retry Upload
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* External Video / HLS / DASH / Embed URL Attachment */}
        <div className="border-t border-dark-outline-variant/60 pt-3 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-label text-label-sm text-dark-on-surface-variant">
              Attach External Video Link, HLS (.m3u8), MPEG-DASH (.mpd), or Authorized Embed URL
            </span>
            <label className="flex items-center gap-1.5 text-label-sm font-label">
              <input
                type="checkbox"
                checked={makeDefault}
                onChange={(e) => setMakeDefault(e.target.checked)}
              />
              <span>Set as Default Server</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select
              aria-label="Source format or transport"
              value={sourceChoice}
              onChange={(e) => {
                setSourceChoice(e.target.value as VideoFormatChoice);
                setTestResult(null);
              }}
              className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            >
              <option value="mp4">External Video (MP4)</option>
              <option value="m3u8">HLS Stream (.m3u8)</option>
              <option value="mpd">MPEG-DASH (.mpd)</option>
              <option value="webm">External WebM</option>
              <option value="mkv">External MKV</option>
              <option value="mov">External MOV</option>
              <option value="avi">External AVI</option>
              <option value="m4v">External M4V</option>
              <option value="embed">Authorized Embed (iframe)</option>
            </select>
            <input
              type="text"
              value={sourceLabel}
              onChange={(e) => setSourceLabel(e.target.value)}
              placeholder="Label (e.g. Main Server)"
              className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            />
            <input
              type="text"
              value={providerName}
              onChange={(e) => setProviderName(e.target.value)}
              placeholder="Provider (e.g. Cloudflare / Vimeo)"
              className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            />
            <input
              type="number"
              min={1}
              max={99}
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value) || 1)}
              aria-label="Priority order"
              placeholder="Priority (1)"
              className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
            <input
              type="url"
              value={externalUrl}
              onChange={(e) => {
                const val = e.target.value;
                setExternalUrl(val);
                const inferred = inferChoiceFromUrl(val, sourceChoice);
                if (inferred !== sourceChoice && val.trim().startsWith('http')) {
                  setSourceChoice(inferred);
                }
              }}
              placeholder={
                sourceChoice === 'embed'
                  ? 'https://player.vimeo.com/video/... (Allowlisted HTTPS)'
                  : sourceChoice === 'm3u8'
                    ? 'https://cdn.example.com/master.m3u8'
                    : sourceChoice === 'mpd'
                      ? 'https://cdn.example.com/manifest.mpd'
                      : `https://cdn.example.com/movie-${targetRes}.mp4`
              }
              className="sm:col-span-4 rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            />
            <button
              type="button"
              disabled={testingUrl || !externalUrl.trim()}
              onClick={() => handleTestUrl(externalUrl, choiceToCategory(sourceChoice))}
              className="rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary py-1.5 disabled:opacity-50"
            >
              {testingUrl ? 'Testing...' : 'Test Source'}
            </button>
            <button
              type="button"
              onClick={handleAddExternalUrl}
              className="rounded bg-dark-primary text-dark-on-primary font-label text-label-sm hover:bg-dark-primary-container py-1.5"
            >
              Attach Source
            </button>
          </div>

          {sourceChoice !== 'embed' && (
            <input
              type="url"
              value={externalDownloadUrl}
              onChange={(e) => setExternalDownloadUrl(e.target.value)}
              placeholder="Optional direct Download File URL (if different from HLS/DASH stream URL)"
              className="rounded bg-dark-surface-container border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
            />
          )}

          {testResult && (
            <div
              className={`rounded p-2.5 text-label-sm border flex flex-col gap-1 ${
                testResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                  : 'bg-dark-error-container border-dark-error/40 text-dark-on-error-container'
              }`}
            >
              <div className="font-title">{testResult.message}</div>
              <div className="text-dark-on-surface-variant flex flex-wrap gap-3 tabular-nums">
                {testResult.httpStatus !== undefined && testResult.httpStatus !== null && (
                  <span>HTTP {testResult.httpStatus}</span>
                )}
                {testResult.contentType && <span>Type: {testResult.contentType}</span>}
                {typeof testResult.acceptRanges === 'boolean' && (
                  <span>Range Requests: {testResult.acceptRanges ? 'Yes' : 'No'}</span>
                )}
                {testResult.corsHeader && <span>CORS: {testResult.corsHeader}</span>}
              </div>
              {testResult.warnings && testResult.warnings.length > 0 && (
                <div className="text-accent-gold">{testResult.warnings.join(' · ')}</div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Attached Video Sources List */}
      {sortedSources.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-label text-label-sm text-dark-on-surface-variant">
            Attached Resolution &amp; Playback Sources ({sortedSources.length})
          </span>
          <div className="divide-y divide-dark-outline-variant/60 rounded border border-dark-outline-variant bg-dark-surface-container-lowest">
            {sortedSources.map((src) => {
              const cat = src.sourceCategory || (src.sourceType === 'embed' ? 'embed' : (src.videoFormat as VideoSourceCategory)) || 'mp4';
              const isEditingThis = editingId === src.id && editDraft;

              return (
                <div key={src.id} className="p-2.5 flex flex-col gap-2 text-body-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-title text-dark-on-surface flex flex-wrap items-center gap-1.5">
                        <span className="text-dark-primary">{src.resolution}</span>
                        <span>· {cat.toUpperCase()} · {src.fileSizeLabel}</span>
                        <span className="text-label-sm text-dark-on-surface-variant">
                          ({src.sourceLabel || 'Server'} · {src.providerName || (src.sourceType === 'upload' ? 'Private Storage' : 'External')})
                        </span>
                        {src.isDefault && (
                          <span className="px-1.5 py-0.5 rounded-sm bg-dark-primary/20 text-dark-primary font-label text-label-sm">
                            Default
                          </span>
                        )}
                        <span className="px-1.5 py-0.5 rounded-sm bg-dark-surface-container text-dark-on-surface-variant font-label text-label-sm tabular-nums">
                          Priority #{src.priority ?? 1}
                        </span>
                      </div>
                      <div className="text-label-sm text-dark-on-surface-variant truncate">
                        {src.streamUrl || src.embedUrl || src.externalUrl || src.fileName || src.storageKey} · {src.language} · {src.audioQuality}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!src.isDefault && (
                        <button
                          type="button"
                          onClick={() => setDefaultSource(src.id)}
                          className="px-2 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                        >
                          Set Default
                        </button>
                      )}
                      {(src.streamUrl || src.embedUrl || src.externalUrl) && (
                        <button
                          type="button"
                          onClick={() => handleTestUrl((src.streamUrl || src.embedUrl || src.externalUrl)!, cat)}
                          className="px-2 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                        >
                          Test
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingThis) {
                            setEditingId(null);
                            setEditDraft(null);
                          } else {
                            setEditingId(src.id);
                            setEditDraft({ ...src });
                          }
                        }}
                        className="px-2 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                      >
                        {isEditingThis ? 'Close' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSourceField(src.id, 'status')}
                        className={`px-2 py-1 rounded font-label text-label-sm ${
                          src.status === 'active'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-dark-error-container text-dark-on-error-container'
                        }`}
                      >
                        {src.status === 'active' ? 'Active' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSourceField(src.id, 'watchEnabled')}
                        className={`px-2 py-1 rounded font-label text-label-sm border ${
                          src.watchEnabled
                            ? 'border-dark-primary text-dark-primary'
                            : 'border-dark-outline-variant text-dark-on-surface-variant'
                        }`}
                      >
                        Watch: {src.watchEnabled ? 'On' : 'Off'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSourceField(src.id, 'downloadEnabled')}
                        className={`px-2 py-1 rounded font-label text-label-sm border ${
                          src.downloadEnabled
                            ? 'border-dark-primary text-dark-primary'
                            : 'border-dark-outline-variant text-dark-on-surface-variant'
                        }`}
                      >
                        DL: {src.downloadEnabled ? 'On' : 'Off'}
                      </button>
                      {movieId && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await api.adminTrashMovieSource(movieId, src.id);
                              onChangeVideoSources(res.movie.videoSources || []);
                              if (editingId === src.id) {
                                setEditingId(null);
                                setEditDraft(null);
                              }
                              onToast(`Moved "${src.sourceLabel || src.resolution}" to Trash.`);
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : 'Save the movie before moving unsaved sources to Trash.', true);
                            }
                          }}
                          className="px-2 py-1 rounded bg-dark-surface-container border border-dark-outline-variant text-accent-gold font-label text-label-sm hover:border-accent-gold"
                        >
                          Move to Trash
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeSource(src.id)}
                        className="px-2 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                      >
                        Remove
                      </button>
                    </div>
                  </div>

                  {/* Inline Source Editor */}
                  {isEditingThis && editDraft && (
                    <div className="rounded bg-dark-surface-container border border-dark-outline-variant p-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <label className="flex flex-col gap-0.5">
                        <span className="font-label text-label-sm">Resolution</span>
                        <select
                          value={editDraft.resolution}
                          onChange={(e) => setEditDraft({ ...editDraft, resolution: e.target.value as VideoResolution })}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm"
                        >
                          {VIDEO_RESOLUTIONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className="font-label text-label-sm">Server Label</span>
                        <input
                          type="text"
                          value={editDraft.sourceLabel || ''}
                          onChange={(e) => setEditDraft({ ...editDraft, sourceLabel: e.target.value })}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className="font-label text-label-sm">Provider</span>
                        <input
                          type="text"
                          value={editDraft.providerName || ''}
                          onChange={(e) => setEditDraft({ ...editDraft, providerName: e.target.value })}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm"
                        />
                      </label>
                      {editDraft.sourceType !== 'upload' && (
                        <>
                          <label className="flex flex-col gap-0.5">
                            <span className="font-label text-label-sm">Source Type / Format</span>
                            <select
                              value={sourceToChoice(editDraft)}
                              onChange={(e) => {
                                const c = e.target.value as VideoFormatChoice;
                                setEditDraft({
                                  ...editDraft,
                                  sourceCategory: choiceToCategory(c),
                                  videoFormat: choiceToFormat(c),
                                });
                              }}
                              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm"
                            >
                              <option value="mp4">MP4 URL</option>
                              <option value="m3u8">HLS (.m3u8)</option>
                              <option value="mpd">MPEG-DASH (.mpd)</option>
                              <option value="webm">WebM URL</option>
                              <option value="mkv">MKV URL</option>
                              <option value="mov">MOV URL</option>
                              <option value="avi">AVI URL</option>
                              <option value="m4v">M4V URL</option>
                              <option value="embed">Embed (iframe)</option>
                            </select>
                          </label>
                          <label className="sm:col-span-2 flex flex-col gap-0.5">
                            <span className="font-label text-label-sm">
                              {editDraft.sourceCategory === 'embed' ? 'Embed URL' : 'Stream / Video URL'}
                            </span>
                            <input
                              type="url"
                              value={
                                editDraft.sourceCategory === 'embed'
                                  ? editDraft.embedUrl || editDraft.externalUrl || ''
                                  : editDraft.streamUrl || editDraft.externalUrl || ''
                              }
                              onChange={(e) =>
                                setEditDraft(
                                  editDraft.sourceCategory === 'embed'
                                    ? { ...editDraft, embedUrl: e.target.value, externalUrl: e.target.value }
                                    : { ...editDraft, streamUrl: e.target.value, externalUrl: e.target.value },
                                )
                              }
                              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm"
                            />
                          </label>
                          {editDraft.sourceCategory !== 'embed' && (
                            <label className="sm:col-span-2 flex flex-col gap-0.5">
                              <span className="font-label text-label-sm">Download File URL (Optional)</span>
                              <input
                                type="url"
                                value={editDraft.downloadUrl || ''}
                                onChange={(e) => setEditDraft({ ...editDraft, downloadUrl: e.target.value })}
                                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm"
                              />
                            </label>
                          )}
                        </>
                      )}
                      <label className="flex flex-col gap-0.5">
                        <span className="font-label text-label-sm">Priority Order</span>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          value={editDraft.priority ?? 1}
                          onChange={(e) => setEditDraft({ ...editDraft, priority: Number(e.target.value) || 1 })}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm tabular-nums"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className="font-label text-label-sm">Language</span>
                        <input
                          type="text"
                          value={editDraft.language}
                          onChange={(e) => setEditDraft({ ...editDraft, language: e.target.value })}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className="font-label text-label-sm">Audio Profile</span>
                        <input
                          type="text"
                          value={editDraft.audioQuality}
                          onChange={(e) => setEditDraft({ ...editDraft, audioQuality: e.target.value })}
                          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-body-sm"
                        />
                      </label>
                      <div className="sm:col-span-3 flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditDraft(null);
                          }}
                          className="px-3 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={saveEditDraft}
                          className="px-3 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                        >
                          Apply Source Changes
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Per-Resolution Watch & Download Access Matrix */}
      <div className="flex flex-col gap-1.5">
        <span className="font-label text-label-sm text-dark-on-surface-variant">
          Dynamic Resolution Access Override (Watch &amp; Download per Resolution)
        </span>
        <div className="overflow-x-auto rounded border border-dark-outline-variant bg-dark-surface-container-lowest">
          <table className="w-full text-left border-collapse text-body-sm">
            <thead>
              <tr className="border-b border-dark-outline-variant text-dark-on-surface-variant font-label text-label-sm">
                <th className="p-2">Resolution</th>
                <th className="p-2">Source</th>
                <th className="p-2">Watch Access</th>
                <th className="p-2">Download Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-outline-variant/50">
              {VIDEO_RESOLUTIONS.map((resKey) => {
                const count = videoSources.filter((s) => s.resolution === resKey && s.status === 'active').length;
                const globalRule = globalDefaults?.rules[resKey] || DEFAULT_FALLBACK_RULES[resKey];
                const override = resolutionAccess?.[resKey];
                const watchMode: 'inherit' | ResolutionAccessLevel = override ? override.watchAccess : 'inherit';
                const dlMode: 'inherit' | DownloadAccessLevel = override ? override.downloadAccess : 'inherit';
                return (
                  <tr key={resKey}>
                    <td className="p-2 font-label text-dark-primary tabular-nums">{resKey}</td>
                    <td className="p-2 text-label-sm text-dark-on-surface-variant">
                      {count > 0 ? `${count} Attached` : '—'}
                    </td>
                    <td className="p-2">
                      <select
                        aria-label={`Watch access ${resKey}`}
                        value={watchMode}
                        onChange={(e) =>
                          setRuleOverride(resKey, e.target.value as 'inherit' | ResolutionAccessLevel, dlMode)
                        }
                        className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-label-sm"
                      >
                        <option value="inherit">Global Default ({globalRule.watchAccess.toUpperCase()})</option>
                        <option value="free">FREE Watch</option>
                        <option value="premium">PREMIUM Watch</option>
                      </select>
                    </td>
                    <td className="p-2">
                      <select
                        aria-label={`Download access ${resKey}`}
                        value={dlMode}
                        onChange={(e) =>
                          setRuleOverride(resKey, watchMode, e.target.value as 'inherit' | DownloadAccessLevel)
                        }
                        className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-label-sm"
                      >
                        <option value="inherit">Global Default ({globalRule.downloadAccess.toUpperCase()})</option>
                        <option value="free">FREE Download</option>
                        <option value="premium">PREMIUM Download</option>
                        <option value="disabled">DISABLED</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface SubtitleTracksManagerProps {
  subtitles: SubtitleTrackItem[];
  onChange: (next: SubtitleTrackItem[]) => void;
}

export const SubtitleTracksManager: React.FC<SubtitleTracksManagerProps> = ({ subtitles, onChange }) => {
  const [lang, setLang] = useState('en');
  const [label, setLabel] = useState('English');
  const [url, setUrl] = useState('');

  const addTrack = () => {
    if (!url.trim()) return;
    onChange([
      ...subtitles,
      {
        id: `sub-${Date.now()}`,
        language: lang.trim() || 'en',
        label: label.trim() || 'English',
        url: url.trim(),
      },
    ]);
    setUrl('');
  };

  return (
    <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-2.5">
      <h3 className="font-title text-title-md text-dark-on-surface">Subtitle Tracks (.vtt / .srt URL)</h3>
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        <input
          type="text"
          value={lang}
          onChange={(e) => setLang(e.target.value)}
          placeholder="Code (en)"
          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
        />
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Label (English)"
          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
        />
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://cdn.example.com/subs/en.vtt"
          className="sm:col-span-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 text-body-sm"
        />
        <button
          type="button"
          onClick={addTrack}
          className="rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm py-1.5 hover:border-dark-primary"
        >
          Add Subtitle
        </button>
      </div>
      {subtitles.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {subtitles.map((sb) => (
            <span
              key={sb.id}
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-label-sm"
            >
              <span>
                {sb.label} ({sb.language})
              </span>
              <button
                type="button"
                onClick={() => onChange(subtitles.filter((x) => x.id !== sb.id))}
                className="text-dark-error font-label"
              >
                Remove
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
