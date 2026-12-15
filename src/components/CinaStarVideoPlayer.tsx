import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import * as dashjs from 'dashjs';
import { api } from '../api/client';
import {
  AuthorizedPlaybackSource,
  CatalogAccessSummary,
  ResolvedSourceAccess,
  VideoResolution,
  VideoSourceCategory,
} from '../types/platform';

export interface PlayerEpisodeRef {
  code: string;
  title: string;
  duration: string;
  thumbnailUrl?: string | null;
}

export interface CinaStarVideoPlayerProps {
  title: string;
  subtitle?: string;
  posterUrl?: string | null;
  targetType?: 'movie' | 'series';
  targetId?: string;
  episodeCode?: string;
  initialResolution?: VideoResolution | null;
  trailerUrl?: string | null;
  isTrailerMode?: boolean;
  directStreamUrl?: string | null;
  defaultSubtitles?: boolean;
  isAuthenticated?: boolean;
  syncVersion?: number;
  autoplayNext?: boolean;
  episodes?: PlayerEpisodeRef[];
  downloadHref?: string;
  compactHeader?: boolean;
  headerRightSlot?: React.ReactNode;
  onSwitchEpisode?: (episodeCode: string) => void;
  onUpgradeRequired?: () => void;
  onAccessLoaded?: (access: CatalogAccessSummary) => void;
}

interface AdaptiveLevelOption {
  index: number;
  label: string;
  height: number;
  bitrateKbps: number;
}

interface AudioTrackOption {
  index: number;
  label: string;
}

function formatClock(secs: number): string {
  const safe = Number.isFinite(secs) && secs > 0 ? Math.floor(secs) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function inferTrailerCategory(url: string): VideoSourceCategory {
  const lower = url.toLowerCase();
  if (lower.includes('.m3u8')) return 'hls';
  if (lower.includes('.mpd')) return 'dash';
  if (lower.includes('youtube.com/embed') || lower.includes('youtube-nocookie.com/embed') || lower.includes('player.vimeo.com')) {
    return 'embed';
  }
  return 'mp4';
}

function isClientAllowedEmbedUrl(url: string | null | undefined, allowedDomains?: string[]): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const list =
      allowedDomains && allowedDomains.length > 0
        ? allowedDomains
        : ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'iframe.mediadelivery.net'];
    return list.some((d) => {
      const domain = d.trim().toLowerCase();
      return domain && (host === domain || host.endsWith(`.${domain}`));
    });
  } catch {
    return false;
  }
}

export const CinaStarVideoPlayer: React.FC<CinaStarVideoPlayerProps> = ({
  title,
  subtitle = '',
  posterUrl = null,
  targetType = 'movie',
  targetId,
  episodeCode,
  initialResolution = null,
  trailerUrl = null,
  isTrailerMode = false,
  directStreamUrl = null,
  defaultSubtitles = true,
  isAuthenticated = false,
  syncVersion = 0,
  autoplayNext = true,
  episodes,
  downloadHref,
  compactHeader = false,
  headerRightSlot,
  onSwitchEpisode,
  onUpgradeRequired,
  onAccessLoaded,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const dashRef = useRef<dashjs.MediaPlayerClass | null>(null);
  const lastSyncRef = useRef<number>(0);
  const pendingSeekRef = useRef<number | null>(null);
  const failedSourceIdsRef = useRef<Set<string>>(new Set());

  const [access, setAccess] = useState<CatalogAccessSummary | null>(null);
  const [fallbackSources, setFallbackSources] = useState<AuthorizedPlaybackSource[]>([]);
  const [activeSource, setActiveSource] = useState<AuthorizedPlaybackSource | null>(null);
  const [isLoadingAccess, setIsLoadingAccess] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [subtitlesOn, setSubtitlesOn] = useState(defaultSubtitles);
  const [selectedSubId, setSelectedSubId] = useState<string>('auto');
  const [adaptiveLevels, setAdaptiveLevels] = useState<AdaptiveLevelOption[]>([]);
  const [activeAdaptiveLevel, setActiveAdaptiveLevel] = useState<number>(-1); // -1 = Auto ABR
  const [audioTracks, setAudioTracks] = useState<AudioTrackOption[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState<number>(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [autoplayCountdown, setAutoplayCountdown] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const nextEpisode = useMemo(() => {
    if (!episodes || !episodeCode) return null;
    const idx = episodes.findIndex((e) => e.code === episodeCode);
    return idx >= 0 && idx + 1 < episodes.length ? episodes[idx + 1] : null;
  }, [episodes, episodeCode]);

  const prevEpisode = useMemo(() => {
    if (!episodes || !episodeCode) return null;
    const idx = episodes.findIndex((e) => e.code === episodeCode);
    return idx > 0 ? episodes[idx - 1] : null;
  }, [episodes, episodeCode]);

  const destroyStreamingEngines = useCallback(() => {
    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {
        // ignore cleanup errors
      }
      hlsRef.current = null;
    }
    if (dashRef.current) {
      try {
        dashRef.current.reset();
      } catch {
        // ignore cleanup errors
      }
      dashRef.current = null;
    }
    setAdaptiveLevels([]);
    setActiveAdaptiveLevel(-1);
    setAudioTracks([]);
    setActiveAudioTrack(0);
  }, []);

  const flushProgress = useCallback(
    async (sec: number, dur: number, delta = 0) => {
      if (!isAuthenticated || !targetId || isTrailerMode || dur <= 0) return;
      try {
        await api.saveWatchProgress({
          targetType,
          targetId,
          episodeCode,
          title,
          subtitle,
          posterUrl,
          quality: activeSource?.resolution || '720p',
          progressSeconds: Math.round(sec),
          durationSeconds: Math.max(60, Math.round(dur)),
          deltaSeconds: delta,
        });
      } catch {
        // Non-blocking progress sync
      }
    },
    [isAuthenticated, targetType, targetId, episodeCode, title, subtitle, posterUrl, activeSource?.resolution, isTrailerMode],
  );

  // Advance automatically to next working authorized source on error
  const tryFallbackSource = useCallback(
    (failedId: string, reason: string) => {
      failedSourceIdsRef.current.add(failedId);
      const next = fallbackSources.find((s) => !failedSourceIdsRef.current.has(s.sourceId));
      if (next) {
        pendingSeekRef.current = videoRef.current ? videoRef.current.currentTime : currentSec;
        setStatusNotice(`${reason} — switching automatically to ${next.sourceLabel} (${next.providerName}).`);
        setErrorMessage(null);
        setActiveSource(next);
        return true;
      }
      setIsBuffering(false);
      setIsPlaying(false);
      setErrorMessage(
        `${reason}. All available playback servers failed or returned an unsupported format for this browser.`,
      );
      return false;
    },
    [fallbackSources, currentSec],
  );

  // Authorize initial playback & resolve sources
  useEffect(() => {
    let cancelled = false;
    destroyStreamingEngines();
    failedSourceIdsRef.current = new Set();
    setIsLoadingAccess(true);
    setErrorMessage(null);
    setLockNotice(null);
    setStatusNotice(null);
    setAutoplayCountdown(null);
    setCurrentSec(0);
    setBufferedPct(0);
    pendingSeekRef.current = null;
    lastSyncRef.current = 0;

    if (isTrailerMode) {
      const url = trailerUrl || directStreamUrl;
      if (url) {
        const cat = inferTrailerCategory(url);
        const trailerSrc: AuthorizedPlaybackSource = {
          sourceId: 'trailer-primary',
          resolution: '1080p',
          sourceType: cat === 'embed' ? 'embed' : 'url',
          sourceCategory: cat,
          videoFormat: cat === 'hls' ? 'm3u8' : cat === 'dash' ? 'mpd' : cat === 'embed' ? 'embed' : 'mp4',
          mimeType: cat === 'hls' ? 'application/vnd.apple.mpegurl' : cat === 'dash' ? 'application/dash+xml' : 'video/mp4',
          sourceLabel: 'Official Trailer',
          providerName: 'CinaStar Trailer',
          language: 'Original',
          audioQuality: 'AAC 2.0',
          streamUrl: cat === 'embed' ? null : url,
          embedUrl: cat === 'embed' ? url : null,
          isDefault: true,
          priority: 1,
        };
        setFallbackSources([trailerSrc]);
        setActiveSource(trailerSrc);
        setIsPlaying(true);
      } else {
        setErrorMessage('No trailer video source is configured for this title yet.');
      }
      setIsLoadingAccess(false);
      return;
    }

    if (!targetId) {
      setIsLoadingAccess(false);
      setErrorMessage('No title identifier was provided for playback.');
      return;
    }

    (async () => {
      try {
        const accessRes = await api.getCatalogAccess(targetType, targetId, episodeCode);
        if (cancelled) return;
        setAccess(accessRes.access);
        onAccessLoaded?.(accessRes.access);

        if (accessRes.access.durationSec > 0) setDurationSec(accessRes.access.durationSec);
        if (accessRes.access.subtitles.length > 0) setSelectedSubId(accessRes.access.subtitles[0].id);

        if (isAuthenticated && (accessRes.access.resumePositionSec || 0) > 10) {
          pendingSeekRef.current = accessRes.access.resumePositionSec;
          setCurrentSec(accessRes.access.resumePositionSec);
        }

        const watchable = accessRes.access.resolutions.filter((r) => r.watchAllowed);
        if (accessRes.access.resolutions.length === 0 && !directStreamUrl) {
          setErrorMessage('No playable video sources have been attached to this title yet.');
          setIsLoadingAccess(false);
          return;
        }

        if (accessRes.access.resolutions.length > 0 && watchable.length === 0) {
          setLockNotice(
            accessRes.access.resolutions[0].lockReason ||
              `Sign in or upgrade to CinaStar Premium to unlock playback for "${accessRes.access.title}".`,
          );
          setIsLoadingAccess(false);
          return;
        }

        const authRes = await api.authorizeStream({
          targetType,
          targetId,
          episodeCode,
          resolution: initialResolution || undefined,
          displayTitle: title,
          subtitle,
          posterUrl,
        });
        if (cancelled) return;

        const queue = authRes.fallbackSources || [];
        setFallbackSources(queue);
        if (queue.length > 0) {
          setActiveSource(queue[0]);
          setIsPlaying(true);
        } else if (authRes.streamUrl || authRes.embedUrl) {
          const single: AuthorizedPlaybackSource = {
            sourceId: authRes.sourceId || 'primary-source',
            resolution: authRes.resolution || '720p',
            sourceType: authRes.sourceType || 'url',
            sourceCategory: authRes.sourceCategory || 'mp4',
            videoFormat: authRes.videoFormat || 'mp4',
            mimeType: authRes.mimeType || 'video/mp4',
            sourceLabel: authRes.resolution ? `${authRes.resolution} Stream` : 'Primary Stream',
            providerName: 'Primary Server',
            language: 'Original',
            audioQuality: 'AAC 2.0',
            streamUrl: authRes.streamUrl,
            embedUrl: authRes.embedUrl,
            isDefault: true,
            priority: 1,
          };
          setFallbackSources([single]);
          setActiveSource(single);
          setIsPlaying(true);
        } else {
          setErrorMessage('No playable stream URL returned by the server for this title.');
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Unable to authorize video stream.';
        if ((err as { code?: string })?.code === 'PREMIUM_REQUIRED') {
          setLockNotice(msg);
        } else {
          setErrorMessage(msg);
        }
      } finally {
        if (!cancelled) setIsLoadingAccess(false);
      }
    })();

    return () => {
      cancelled = true;
      destroyStreamingEngines();
    };
  }, [
    targetType,
    targetId,
    episodeCode,
    initialResolution,
    trailerUrl,
    isTrailerMode,
    directStreamUrl,
    isAuthenticated,
    reloadNonce,
    destroyStreamingEngines,
    onAccessLoaded,
    posterUrl,
    subtitle,
    title,
  ]);

  // Live SSE re-check when Admin changes access rules while user is watching
  useEffect(() => {
    if (syncVersion === 0 || !targetId || isTrailerMode) return;
    let cancelled = false;
    api
      .getCatalogAccess(targetType, targetId, episodeCode)
      .then((res) => {
        if (cancelled) return;
        setAccess(res.access);
        onAccessLoaded?.(res.access);
        if (activeSource) {
          const matched = res.access.resolutions.find((r) => r.sourceId === activeSource.sourceId);
          if (matched && !matched.watchAllowed) {
            destroyStreamingEngines();
            setActiveSource(null);
            setIsPlaying(false);
            setLockNotice(matched.lockReason || 'Playback access for this quality was updated by an administrator.');
          }
        }
      })
      .catch(() => {
        // ignore transient refresh failure
      });
    return () => {
      cancelled = true;
    };
  }, [syncVersion, targetType, targetId, episodeCode, isTrailerMode, activeSource, destroyStreamingEngines, onAccessLoaded]);

  // Mount active source onto <video> (Native MP4/WebM/MKV, hls.js, or dashjs v5)
  useEffect(() => {
    destroyStreamingEngines();
    const vid = videoRef.current;
    if (!activeSource || activeSource.sourceCategory === 'embed' || !activeSource.streamUrl || !vid) {
      return;
    }

    const srcUrl = activeSource.streamUrl;
    const cat = activeSource.sourceCategory;
    let mounted = true;
    setIsBuffering(true);
    setErrorMessage(null);

    const applyInitialSeekAndPlay = () => {
      if (!mounted || !videoRef.current) return;
      if (pendingSeekRef.current !== null && pendingSeekRef.current > 0) {
        videoRef.current.currentTime = pendingSeekRef.current;
        pendingSeekRef.current = null;
      }
      videoRef.current.volume = muted ? 0 : volume;
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.play().catch(() => {
        if (mounted) setIsPlaying(false);
      });
    };

    if (cat === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 90,
        });
        hlsRef.current = hls;
        hls.loadSource(srcUrl);
        hls.attachMedia(vid);

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          if (!mounted) return;
          const lvls: AdaptiveLevelOption[] = (data.levels || []).map((l, idx) => ({
            index: idx,
            label: l.height ? `${l.height}p` : `${Math.round((l.bitrate || 0) / 1000)} kbps`,
            height: l.height || 0,
            bitrateKbps: Math.round((l.bitrate || 0) / 1000),
          }));
          setAdaptiveLevels(lvls);
          setActiveAdaptiveLevel(hls.currentLevel);

          const audios: AudioTrackOption[] = (hls.audioTracks || []).map((t, idx) => ({
            index: idx,
            label: t.name || t.lang || `Audio ${idx + 1}`,
          }));
          setAudioTracks(audios);
          setActiveAudioTrack(hls.audioTrack >= 0 ? hls.audioTrack : 0);
          setIsBuffering(false);
          applyInitialSeekAndPlay();
        });

        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
          if (!mounted) return;
          setAudioTracks(
            (hls.audioTracks || []).map((t, idx) => ({
              index: idx,
              label: t.name || t.lang || `Audio ${idx + 1}`,
            })),
          );
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (!mounted || !data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          tryFallbackSource(
            activeSource.sourceId,
            `HLS playback error (${data.details || 'network/manifest unavailable'})`,
          );
        });
      } else if (vid.canPlayType('application/vnd.apple.mpegurl')) {
        vid.src = srcUrl;
        vid.load();
      } else {
        tryFallbackSource(activeSource.sourceId, 'HLS playback is not supported on this browser');
      }
    } else if (cat === 'dash') {
      try {
        const player = dashjs.MediaPlayer().create();
        dashRef.current = player;
        player.updateSettings({
          streaming: {
            abr: {
              autoSwitchBitrate: { video: true },
            },
          },
        });
        player.initialize(vid, srcUrl, false, pendingSeekRef.current || 0);

        player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
          if (!mounted) return;
          const reps = player.getRepresentationsByType('video') || [];
          const lvls: AdaptiveLevelOption[] = reps.map((rep, idx) => ({
            index: idx,
            label: rep.height ? `${rep.height}p` : `${Math.round((rep.bitrateInKbit || 0))} kbps`,
            height: rep.height || 0,
            bitrateKbps: Math.round(rep.bitrateInKbit || 0),
          }));
          setAdaptiveLevels(lvls);
          setActiveAdaptiveLevel(-1);

          const audios = (player.getTracksFor('audio') || []).map((tr, idx) => ({
            index: idx,
            label: tr.lang || `Audio ${idx + 1}`,
          }));
          setAudioTracks(audios);
          setIsBuffering(false);
          applyInitialSeekAndPlay();
        });

        player.on(dashjs.MediaPlayer.events.ERROR, (ev: { error?: { message?: string } }) => {
          if (!mounted) return;
          tryFallbackSource(
            activeSource.sourceId,
            `MPEG-DASH error (${ev?.error?.message || 'manifest/stream failed'})`,
          );
        });
      } catch (err) {
        tryFallbackSource(
          activeSource.sourceId,
          err instanceof Error ? err.message : 'Unable to initialize DASH engine',
        );
      }
    } else {
      vid.src = srcUrl;
      vid.load();
    }

    return () => {
      mounted = false;
      destroyStreamingEngines();
    };
  }, [activeSource, destroyStreamingEngines, muted, volume, playbackRate, tryFallbackSource]);

  // Sync play/pause, volume, speed when active HTML5/HLS/DASH video changes
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeSource || activeSource.sourceCategory === 'embed') return;
    vid.volume = muted ? 0 : volume;
    vid.playbackRate = playbackRate;
    if (isPlaying && vid.paused && vid.readyState >= 2) {
      vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [isPlaying, volume, muted, playbackRate, activeSource]);

  // Throttled watch progress sync (~every 10s)
  useEffect(() => {
    if (!isPlaying || !isAuthenticated || durationSec <= 0) return;
    if (Math.abs(currentSec - lastSyncRef.current) >= 10) {
      const delta = Math.max(0, Math.round(currentSec - lastSyncRef.current));
      lastSyncRef.current = currentSec;
      flushProgress(currentSec, durationSec, delta);
    }
  }, [isPlaying, isAuthenticated, currentSec, durationSec, flushProgress]);

  // Up Next countdown for episodic series
  useEffect(() => {
    if (autoplayCountdown === null) return;
    if (autoplayCountdown <= 0) {
      setAutoplayCountdown(null);
      if (nextEpisode && onSwitchEpisode) onSwitchEpisode(nextEpisode.code);
      return;
    }
    const timer = window.setTimeout(() => setAutoplayCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [autoplayCountdown, nextEpisode, onSwitchEpisode]);

  const toggleFullscreen = useCallback(async () => {
    if (!containerRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // ignore unsupported fullscreen
    }
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'ArrowRight' && videoRef.current) {
        videoRef.current.currentTime = Math.min(durationSec, videoRef.current.currentTime + 10);
      } else if (e.key === 'ArrowLeft' && videoRef.current) {
        videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [durationSec, toggleFullscreen]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const handleSelectServerSource = async (item: ResolvedSourceAccess) => {
    setLockNotice(null);
    setErrorMessage(null);
    setStatusNotice(null);
    if (!item.watchAllowed) {
      setLockNotice(item.lockReason || `${item.resolution} requires CinaStar Premium.`);
      return;
    }
    if (!targetId) return;
    const savedTime = videoRef.current ? videoRef.current.currentTime : currentSec;
    try {
      const authRes = await api.authorizeStream({
        targetType,
        targetId,
        episodeCode,
        sourceId: item.sourceId,
        resolution: item.resolution,
        displayTitle: title,
        subtitle,
        posterUrl,
      });
      pendingSeekRef.current = savedTime;
      if (authRes.fallbackSources?.length) {
        setFallbackSources(authRes.fallbackSources);
        setActiveSource(authRes.fallbackSources[0]);
        setIsPlaying(true);
      }
    } catch (err) {
      setLockNotice(err instanceof Error ? err.message : 'Unable to switch video source.');
    }
  };

  const handleSelectAdaptiveLevel = (levelIdx: number) => {
    setActiveAdaptiveLevel(levelIdx);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIdx;
    } else if (dashRef.current) {
      if (levelIdx < 0) {
        dashRef.current.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: true } } } });
      } else {
        dashRef.current.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: false } } } });
        dashRef.current.setRepresentationForTypeByIndex('video', levelIdx, true);
      }
    }
  };

  const handleSelectAudioTrack = (trackIdx: number) => {
    setActiveAudioTrack(trackIdx);
    if (hlsRef.current) {
      hlsRef.current.audioTrack = trackIdx;
    } else if (dashRef.current) {
      const tracks = dashRef.current.getTracksFor('audio') || [];
      if (tracks[trackIdx]) {
        dashRef.current.setCurrentTrack(tracks[trackIdx]);
      }
    }
  };

  const handleSeek = (pct: number) => {
    const nextTime = (pct / 100) * durationSec;
    setCurrentSec(nextTime);
    if (videoRef.current) {
      videoRef.current.currentTime = nextTime;
    }
  };

  const skipSeconds = (delta: number) => {
    if (!videoRef.current) return;
    const target = Math.max(0, Math.min(durationSec || Infinity, videoRef.current.currentTime + delta));
    videoRef.current.currentTime = target;
    setCurrentSec(target);
  };

  const togglePiP = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (videoRef.current && 'requestPictureInPicture' in videoRef.current) {
        await videoRef.current.requestPictureInPicture();
      }
    } catch {
      // ignore unsupported PiP
    }
  };

  const progressPct = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0;
  const subtitles = access?.subtitles || [];
  const activeSubtitleTrack = subtitles.find((s) => s.id === selectedSubId) || subtitles[0];
  const isEmbedMode = Boolean(activeSource?.sourceCategory === 'embed' && activeSource?.embedUrl);
  const embedSafe = isEmbedMode && isClientAllowedEmbedUrl(activeSource?.embedUrl, access?.allowedEmbedDomains);

  return (
    <div
      ref={containerRef}
      className="w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant overflow-hidden flex flex-col"
    >
      {/* Player Header */}
      <div className="px-gutter-md py-gutter-sm border-b border-dark-outline-variant flex flex-wrap items-center justify-between gap-2 bg-dark-surface-container-low">
        <div className="flex flex-col min-w-0">
          <span className={`font-title ${compactHeader ? 'text-title-md' : 'text-title-lg'} text-dark-on-surface truncate`}>
            {title}
            {isTrailerMode ? ' — Official Trailer' : ''}
          </span>
          <span className="font-body text-body-sm text-dark-on-surface-variant truncate">
            {subtitle || (access ? `${access.year || ''} ${access.duration ? `· ${access.duration}` : ''}` : '')}
            {activeSource ? ` · ${activeSource.sourceLabel} (${activeSource.providerName})` : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {prevEpisode && onSwitchEpisode && (
            <button
              type="button"
              onClick={() => onSwitchEpisode(prevEpisode.code)}
              className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
            >
              Prev ({prevEpisode.code})
            </button>
          )}
          {nextEpisode && onSwitchEpisode && (
            <button
              type="button"
              onClick={() => onSwitchEpisode(nextEpisode.code)}
              className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
            >
              Next ({nextEpisode.code})
            </button>
          )}
          {activeSource && (
            <span className="px-2 py-0.5 rounded-sm bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm uppercase">
              {activeSource.resolution} · {activeSource.sourceCategory}
            </span>
          )}
          {downloadHref && (
            <a
              href={downloadHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm text-dark-on-surface hover:border-dark-primary"
            >
              <span className="material-symbols-outlined text-label-lg" aria-hidden="true">
                download
              </span>
              Download
            </a>
          )}
          {headerRightSlot}
        </div>
      </div>

      {/* Multi-Source & Resolution Switcher Bar */}
      {!isTrailerMode && access && access.resolutions.length > 0 && (
        <div className="px-gutter-md py-2 bg-dark-surface-container border-b border-dark-outline-variant flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-label text-label-sm text-dark-on-surface-variant mr-1">Sources:</span>
            {access.resolutions.map((srcItem) => {
              const isActive = activeSource?.sourceId === srcItem.sourceId;
              return (
                <button
                  key={srcItem.sourceId}
                  type="button"
                  onClick={() => handleSelectServerSource(srcItem)}
                  className={`px-2.5 py-1 rounded font-label text-label-sm border transition-colors ${
                    isActive
                      ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                      : srcItem.watchAllowed
                        ? 'bg-dark-surface-container-lowest border-dark-outline-variant text-dark-on-surface hover:border-dark-primary'
                        : 'bg-dark-surface-container-lowest border-accent-gold/40 text-accent-gold'
                  }`}
                >
                  {srcItem.resolution} · {srcItem.sourceCategory.toUpperCase()}
                  {srcItem.providerName ? ` (${srcItem.providerName})` : ''}
                  {!srcItem.watchAllowed ? ' · Locked' : ''}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {adaptiveLevels.length > 1 && (
              <div className="flex items-center gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">ABR:</span>
                <select
                  aria-label="Adaptive stream quality"
                  value={activeAdaptiveLevel}
                  onChange={(e) => handleSelectAdaptiveLevel(Number(e.target.value))}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-label-sm"
                >
                  <option value={-1}>Auto (Adaptive)</option>
                  {adaptiveLevels.map((lvl) => (
                    <option key={lvl.index} value={lvl.index}>
                      {lvl.label} ({lvl.bitrateKbps} kbps)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {audioTracks.length > 1 && (
              <div className="flex items-center gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Audio:</span>
                <select
                  aria-label="Audio track"
                  value={activeAudioTrack}
                  onChange={(e) => handleSelectAudioTrack(Number(e.target.value))}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-label-sm"
                >
                  {audioTracks.map((trk) => (
                    <option key={trk.index} value={trk.index}>
                      {trk.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {subtitles.length > 0 && !isEmbedMode && (
              <div className="flex items-center gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Subtitles:</span>
                <select
                  aria-label="Subtitle track"
                  value={subtitlesOn ? selectedSubId : 'off'}
                  onChange={(e) => {
                    if (e.target.value === 'off') {
                      setSubtitlesOn(false);
                    } else {
                      setSubtitlesOn(true);
                      setSelectedSubId(e.target.value);
                    }
                  }}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2 py-1 text-label-sm"
                >
                  <option value="off">Off</option>
                  {subtitles.map((sb) => (
                    <option key={sb.id} value={sb.id}>
                      {sb.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {lockNotice && (
        <div className="px-gutter-md py-2 bg-accent-gold/15 border-b border-accent-gold/40 flex flex-wrap items-center justify-between gap-2 text-body-sm">
          <span className="text-dark-on-surface">{lockNotice}</span>
          {onUpgradeRequired && (
            <button
              type="button"
              onClick={onUpgradeRequired}
              className="px-3 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
            >
              {isAuthenticated ? 'Upgrade Plan' : 'Sign In / Upgrade'}
            </button>
          )}
        </div>
      )}

      {statusNotice && (
        <div className="px-gutter-md py-1.5 bg-dark-primary/15 border-b border-dark-primary/30 text-body-sm text-dark-primary">
          {statusNotice}
        </div>
      )}

      {/* Video / Embed Viewport */}
      <div className="relative aspect-video bg-black overflow-hidden">
        {isEmbedMode ? (
          embedSafe ? (
            <iframe
              src={activeSource!.embedUrl!}
              title={title}
              className="w-full h-full border-0"
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              sandbox="allow-scripts allow-same-origin allow-presentation allow-fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-dark-surface-container-lowest">
              <span className="material-symbols-outlined text-4xl text-dark-error" aria-hidden="true">
                shield
              </span>
              <p className="font-title text-title-md text-dark-on-surface">Embed Blocked by Security Policy</p>
              <p className="font-body text-body-sm text-dark-on-surface-variant max-w-md">
                This embedded player domain is not listed in the administrator Allowed Embed Domains allowlist.
              </p>
            </div>
          )
        ) : (
          <video
            ref={videoRef}
            poster={posterUrl || undefined}
            playsInline
            crossOrigin="anonymous"
            onLoadStart={() => setIsBuffering(true)}
            onCanPlay={() => setIsBuffering(false)}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => {
              setIsBuffering(false);
              setIsPlaying(true);
            }}
            onPause={() => setIsPlaying(false)}
            onLoadedMetadata={(e) => {
              const vid = e.currentTarget;
              if (Number.isFinite(vid.duration) && vid.duration > 0) {
                setDurationSec(vid.duration);
              }
              if (pendingSeekRef.current !== null && pendingSeekRef.current > 0) {
                vid.currentTime = pendingSeekRef.current;
                pendingSeekRef.current = null;
              }
              setIsBuffering(false);
            }}
            onProgress={(e) => {
              const vid = e.currentTarget;
              if (vid.buffered.length > 0 && vid.duration > 0) {
                const end = vid.buffered.end(vid.buffered.length - 1);
                setBufferedPct(Math.min(100, (end / vid.duration) * 100));
              }
            }}
            onTimeUpdate={(e) => {
              setCurrentSec(e.currentTarget.currentTime);
            }}
            onEnded={() => {
              setIsPlaying(false);
              flushProgress(durationSec, durationSec, 0);
              if (nextEpisode && autoplayNext) {
                setAutoplayCountdown(5);
              }
            }}
            onError={() => {
              if (!activeSource) return;
              const code = videoRef.current?.error?.code;
              const fmt = (activeSource.videoFormat || '').toLowerCase();
              const isLegacyContainer = ['mkv', 'avi', 'mov'].includes(fmt);
              const reason =
                code === 4
                  ? isLegacyContainer
                    ? `${fmt.toUpperCase()} container or codec is restricted by this browser — switch playback server or use the Download Page`
                    : 'Media format or source URL unsupported/unreachable'
                  : code === 2
                    ? 'Network error loading video stream'
                    : 'Playback failed on current video source';
              tryFallbackSource(activeSource.sourceId, reason);
            }}
            onClick={() => setIsPlaying((p) => !p)}
            className="w-full h-full object-contain cursor-pointer"
          >
            {subtitlesOn && activeSubtitleTrack && activeSubtitleTrack.url && (
              <track
                kind="subtitles"
                src={activeSubtitleTrack.url}
                srcLang={activeSubtitleTrack.language}
                label={activeSubtitleTrack.label}
                default
              />
            )}
          </video>
        )}

        {/* Loading / Buffering Overlay */}
        {(isLoadingAccess || (isBuffering && !errorMessage && !lockNotice)) && !isEmbedMode && (
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center bg-black/50 gap-2">
            <div className="w-10 h-10 rounded-full border-2 border-dark-primary border-t-transparent animate-spin" />
            <span className="font-label text-label-sm text-dark-on-surface">
              {isLoadingAccess ? 'Authorizing stream...' : 'Buffering video...'}
            </span>
          </div>
        )}

        {/* Explicit Error Overlay (Zero Fake Playback) */}
        {(errorMessage || (!isLoadingAccess && !activeSource && !lockNotice)) && (
          <div className="absolute inset-0 bg-dark-surface-container-lowest/95 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <span className="material-symbols-outlined text-4xl text-dark-error" aria-hidden="true">
              error_outline
            </span>
            <h3 className="font-title text-title-md text-dark-on-surface">Video Source Unavailable</h3>
            <p className="font-body text-body-sm text-dark-on-surface-variant max-w-lg">
              {errorMessage || 'No authorized video stream is currently attached to this title.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md hover:bg-dark-primary-container"
              >
                Retry Playback
              </button>
              {downloadHref && (
                <a
                  href={downloadHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-md text-dark-on-surface hover:border-dark-primary"
                >
                  Open Download Page
                </a>
              )}
            </div>
          </div>
        )}

        {/* Big Center Play Button when Paused */}
        {!isEmbedMode && !isPlaying && !isBuffering && !isLoadingAccess && !errorMessage && !lockNotice && activeSource && autoplayCountdown === null && (
          <button
            type="button"
            aria-label="Play video"
            onClick={() => setIsPlaying(true)}
            className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-dark-primary text-dark-on-primary flex items-center justify-center hover:bg-dark-primary-container transition-colors"
          >
            <span className="material-symbols-outlined text-headline-lg" style={{ fontVariationSettings: "'FILL' 1" }} aria-hidden="true">
              play_arrow
            </span>
          </button>
        )}

        {/* Up Next Countdown */}
        {autoplayCountdown !== null && nextEpisode && onSwitchEpisode && (
          <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center gap-3 p-4 text-center">
            <span className="font-label text-label-md text-dark-primary">Up Next in {autoplayCountdown}s</span>
            <h3 className="font-title text-title-lg text-dark-on-surface">
              {nextEpisode.code} · {nextEpisode.title}
            </h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setAutoplayCountdown(null);
                  onSwitchEpisode(nextEpisode.code);
                }}
                className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
              >
                Play Next Episode Now
              </button>
              <button
                type="button"
                onClick={() => setAutoplayCountdown(null)}
                className="px-4 py-2 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-md"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* HTML5 / HLS / DASH Player Controls */}
        {!isEmbedMode && activeSource && !errorMessage && (
          <div className="absolute inset-x-0 bottom-0 p-gutter-sm sm:p-gutter-md bg-gradient-to-t from-black/95 via-black/80 to-transparent flex flex-col gap-2">
            <div className="relative h-2 flex items-center">
              <div className="absolute inset-x-0 h-1 bg-white/20 rounded-full overflow-hidden">
                <div className="h-full bg-white/35 transition-all" style={{ width: `${bufferedPct}%` }} />
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={0.1}
                value={progressPct}
                aria-label="Seek timeline"
                onChange={(e) => handleSeek(Number(e.target.value))}
                className="relative w-full accent-accent-cyan cursor-pointer h-1.5"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="inline-flex items-center gap-1 text-dark-on-surface hover:text-dark-primary font-label text-label-md"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    {isPlaying ? 'pause' : 'play_arrow'}
                  </span>
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>

                <button
                  type="button"
                  aria-label="Rewind 10 seconds"
                  onClick={() => skipSeconds(-10)}
                  className="text-dark-on-surface-variant hover:text-dark-primary font-label text-label-sm"
                >
                  -10s
                </button>
                <button
                  type="button"
                  aria-label="Forward 10 seconds"
                  onClick={() => skipSeconds(10)}
                  className="text-dark-on-surface-variant hover:text-dark-primary font-label text-label-sm"
                >
                  +10s
                </button>

                <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
                  {formatClock(currentSec)} / {formatClock(durationSec)}
                </span>

                <div className="hidden sm:flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    onClick={() => setMuted((m) => !m)}
                    className="text-dark-on-surface-variant hover:text-dark-primary flex items-center"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      {muted || volume === 0 ? 'volume_off' : 'volume_up'}
                    </span>
                  </button>
                  <input
                    type="range"
                    aria-label="Volume"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      setMuted(false);
                      setVolume(Number(e.target.value));
                    }}
                    className="w-16 accent-accent-cyan cursor-pointer h-1"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Playback speed"
                  value={playbackRate}
                  onChange={(e) => setPlaybackRate(Number(e.target.value))}
                  className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 font-label text-label-sm"
                >
                  {[0.5, 1, 1.25, 1.5, 2].map((spd) => (
                    <option key={spd} value={spd}>
                      {spd}x
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setSubtitlesOn((s) => !s)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-label text-label-sm ${
                    subtitlesOn
                      ? 'bg-dark-primary-container text-dark-on-primary-container border-dark-primary-container'
                      : 'bg-dark-surface-container text-dark-on-surface-variant border-dark-outline-variant'
                  }`}
                >
                  <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                    subtitles
                  </span>
                  <span>CC {subtitlesOn ? 'On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  aria-label="Picture in Picture"
                  onClick={togglePiP}
                  className="px-2 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                >
                  PiP
                </button>

                <button
                  type="button"
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                  onClick={toggleFullscreen}
                  className="px-2 py-1 rounded bg-dark-surface-container border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary inline-flex items-center"
                >
                  <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                    {isFullscreen ? 'fullscreen_exit' : 'fullscreen'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

