import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminMoviesListPayload, api, UploadScope } from '../api/client';
import { ActiveUploadProgress, CastMember, GalleryStill, MediaAsset } from '../types/catalog';
import {
  CatalogMovie,
  CategoryItem,
  GenreItem,
  GlobalResolutionSettings,
  MovieStatus,
  ResolutionAccessMap,
  SubtitleTrackItem,
  VideoResolution,
  VideoSourceItem,
} from '../types/platform';
import { MediaImage } from './MediaImage';
import { SubtitleTracksManager, VideoSourcesManager } from './VideoSourcesManager';

interface SingleSlotDropzoneProps {
  label: string;
  hint: string;
  aspectClass: string;
  asset: MediaAsset | null;
  scope: UploadScope;
  maxUploadMb: number;
  onUploaded: (asset: MediaAsset) => void;
  onRemove: () => void;
  onError: (msg: string) => void;
}

function validateClientImage(file: File, maxUploadMb: number): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (!['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
    return `"${file.name}" has unsupported format. Allowed: JPG, JPEG, PNG, WebP.`;
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && file.type !== '') {
    return `"${file.name}" has disallowed MIME type (${file.type}).`;
  }
  if (file.size > maxUploadMb * 1024 * 1024) {
    return `"${file.name}" exceeds the ${maxUploadMb} MB upload limit.`;
  }
  return null;
}

const SingleSlotDropzone: React.FC<SingleSlotDropzoneProps> = ({
  label,
  hint,
  aspectClass,
  asset,
  scope,
  maxUploadMb,
  onUploaded,
  onRemove,
  onError,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  const handleFile = async (file?: File) => {
    if (!file) return;
    const err = validateClientImage(file, maxUploadMb);
    if (err) {
      onError(err);
      return;
    }
    setProgress(5);
    try {
      const uploaded = await api.uploadImage(file, scope, undefined, (pct) => setProgress(pct));
      onUploaded(uploaded);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setProgress(null);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFile(e.dataTransfer.files?.[0]);
      }}
      className={`bg-dark-surface-container rounded-md border p-gutter-sm flex flex-col gap-2 transition-colors ${
        dragging ? 'border-dark-primary bg-dark-primary-container/10' : 'border-dark-outline-variant'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="font-title text-title-sm text-dark-on-surface">{label}</span>
        <span className="font-label text-label-sm text-dark-on-surface-variant">{hint}</span>
      </div>

      <div
        onClick={() => inputRef.current?.click()}
        className={`${aspectClass} rounded overflow-hidden bg-dark-surface-container-lowest border border-dashed border-dark-outline-variant cursor-pointer relative flex items-center justify-center group`}
      >
        {asset?.url ? (
          <MediaImage src={asset.url} alt={label} className="w-full h-full object-cover" />
        ) : (
          <div className="flex flex-col items-center gap-1 p-3 text-center text-dark-on-surface-variant group-hover:text-dark-primary transition-colors">
            <span className="material-symbols-outlined text-headline-md" aria-hidden="true">
              cloud_upload
            </span>
            <span className="font-label text-label-sm">Drag &amp; drop or browse</span>
          </div>
        )}
        {progress !== null && (
          <div className="absolute inset-x-0 bottom-0 bg-dark-surface-container-lowest/90 p-2">
            <div className="flex justify-between text-label-sm font-label text-dark-primary mb-1 tabular-nums">
              <span>Uploading...</span>
              <span>{progress}%</span>
            </div>
            <div className="w-full h-1.5 rounded bg-dark-surface-container overflow-hidden">
              <div className="h-full bg-dark-primary transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 text-body-sm">
        <span className="text-dark-on-surface-variant tabular-nums truncate">
          {asset ? `${asset.dimensions} · ${asset.sizeLabel}` : 'No file selected'}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="px-2.5 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
          >
            {asset ? 'Replace' : 'Browse'}
          </button>
          {asset && (
            <button
              type="button"
              onClick={onRemove}
              className="px-2 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
            >
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface MultiFrameManagerProps {
  title: string;
  subtitle: string;
  items: GalleryStill[];
  scope: UploadScope;
  movieTitle: string;
  maxUploadMb: number;
  onChange: (next: GalleryStill[]) => void;
  onError: (msg: string) => void;
  onToast: (msg: string) => void;
}

const MultiFrameManager: React.FC<MultiFrameManagerProps> = ({
  title,
  subtitle,
  items,
  scope,
  movieTitle,
  maxUploadMb,
  onChange,
  onError,
  onToast,
}) => {
  const multiInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceIdRef = useRef<string | null>(null);
  const [draggingZone, setDraggingZone] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [uploadQueue, setUploadQueue] = useState<ActiveUploadProgress[]>([]);

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const added: GalleryStill[] = [];

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const err = validateClientImage(f, maxUploadMb);
      if (err) {
        onError(err);
        continue;
      }
      const qid = `up-${Date.now()}-${i}`;
      const sizeKb = Math.max(1, Math.round(f.size / 1024));
      setUploadQueue((prev) => [
        ...prev,
        {
          id: qid,
          fileName: f.name,
          progress: 5,
          sizeLabel: sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`,
          queueNumber: i + 1,
        },
      ]);
      try {
        const asset = await api.uploadImage(f, scope, undefined, (pct) => {
          setUploadQueue((prev) => prev.map((q) => (q.id === qid ? { ...q, progress: pct } : q)));
        });
        const baseName = f.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ');
        added.push({
          id: `still-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: baseName || `Frame ${items.length + added.length + 1}`,
          fileName: asset.fileName,
          resolution: (asset.width || 1920) >= 3840 ? '4K UHD' : '1080p',
          dimensions: asset.dimensions,
          sizeLabel: asset.sizeLabel,
          url: asset.url,
          alt: `${movieTitle || 'CinaStar'} — ${baseName}`,
          caption: '',
          displayOrder: items.length + added.length + 1,
          mimeType: asset.mimeType || 'image/webp',
        });
      } catch (e) {
        onError(e instanceof Error ? e.message : `Failed to upload ${f.name}`);
      } finally {
        setUploadQueue((prev) => prev.filter((q) => q.id !== qid));
      }
    }

    if (added.length > 0) {
      onChange([...items, ...added].map((it, idx) => ({ ...it, displayOrder: idx + 1 })));
      onToast(`Uploaded ${added.length} image${added.length > 1 ? 's' : ''} to ${title}.`);
    }
  };

  const handleReplaceFile = async (f?: File) => {
    const targetId = replaceIdRef.current;
    if (!f || !targetId) return;
    const err = validateClientImage(f, maxUploadMb);
    if (err) {
      onError(err);
      return;
    }
    try {
      const asset = await api.uploadImage(f, scope);
      onChange(
        items.map((it) =>
          it.id === targetId
            ? {
                ...it,
                url: asset.url,
                fileName: asset.fileName,
                dimensions: asset.dimensions,
                sizeLabel: asset.sizeLabel,
                mimeType: asset.mimeType || it.mimeType,
              }
            : it,
        ),
      );
      onToast('Replaced image successfully.');
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Replace upload failed.');
    }
  };

  const moveItem = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next.map((it, idx) => ({ ...it, displayOrder: idx + 1 })));
  };

  return (
    <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
      <input
        ref={multiInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          handleUploadFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          handleReplaceFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-title text-title-md text-dark-on-surface">
            {title} ({items.length})
          </h3>
          <p className="font-body text-body-sm text-dark-on-surface-variant">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => multiInputRef.current?.click()}
          className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
        >
          Browse Multiple Images
        </button>
      </div>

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
            handleUploadFiles(e.dataTransfer.files);
          }
        }}
        onClick={() => multiInputRef.current?.click()}
        className={`rounded border border-dashed px-4 py-4 text-center cursor-pointer transition-colors ${
          draggingZone
            ? 'border-dark-primary bg-dark-primary-container/15 text-dark-primary'
            : 'border-dark-outline-variant bg-dark-surface-container-lowest text-dark-on-surface-variant hover:border-dark-primary'
        }`}
      >
        <span className="font-label text-label-sm">
          Drag &amp; drop multiple JPG, PNG, or WebP files here (max {maxUploadMb} MB each)
        </span>
      </div>

      {uploadQueue.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {uploadQueue.map((q) => (
            <div
              key={q.id}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 flex flex-col gap-1"
            >
              <div className="flex justify-between text-body-sm">
                <span className="truncate">{q.fileName}</span>
                <span className="font-label text-dark-primary tabular-nums">
                  {q.progress}% · {q.sizeLabel}
                </span>
              </div>
              <div className="w-full h-1.5 rounded bg-dark-surface-container overflow-hidden">
                <div className="h-full bg-dark-primary transition-all" style={{ width: `${q.progress}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-sm">
          {items.map((item, idx) => (
            <div
              key={item.id}
              draggable
              onDragStart={() => setDragIndex(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && dragIndex !== idx) {
                  moveItem(dragIndex, idx);
                }
                setDragIndex(null);
              }}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant overflow-hidden flex flex-col"
            >
              <div className="aspect-video relative bg-dark-surface">
                <MediaImage src={item.url} alt={item.alt} className="w-full h-full object-cover" />
                <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-dark-surface-container-lowest/85 text-label-sm font-label tabular-nums">
                  #{idx + 1}
                </div>
                <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Move earlier"
                    disabled={idx === 0}
                    onClick={() => moveItem(idx, idx - 1)}
                    className="w-6 h-6 rounded bg-dark-surface-container-lowest/90 border border-dark-outline-variant disabled:opacity-30 flex items-center justify-center"
                  >
                    <span className="material-symbols-outlined text-label-md" aria-hidden="true">
                      arrow_back
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="Move later"
                    disabled={idx === items.length - 1}
                    onClick={() => moveItem(idx, idx + 1)}
                    className="w-6 h-6 rounded bg-dark-surface-container-lowest/90 border border-dark-outline-variant disabled:opacity-30 flex items-center justify-center"
                  >
                    <span className="material-symbols-outlined text-label-md" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                </div>
              </div>

              <div className="p-2.5 flex flex-col gap-1.5 text-body-sm">
                <div className="flex items-center justify-between text-label-sm text-dark-on-surface-variant tabular-nums">
                  <span>{item.dimensions}</span>
                  <span>{item.sizeLabel}</span>
                </div>
                <input
                  type="text"
                  value={item.title}
                  onChange={(e) =>
                    onChange(items.map((x) => (x.id === item.id ? { ...x, title: e.target.value } : x)))
                  }
                  placeholder="Title / Scene label"
                  className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-body-sm"
                />
                <input
                  type="text"
                  value={item.caption || ''}
                  onChange={(e) =>
                    onChange(items.map((x) => (x.id === item.id ? { ...x, caption: e.target.value } : x)))
                  }
                  placeholder="Caption (displayed in gallery)"
                  className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-body-sm"
                />
                <input
                  type="text"
                  value={item.alt}
                  onChange={(e) =>
                    onChange(items.map((x) => (x.id === item.id ? { ...x, alt: e.target.value } : x)))
                  }
                  placeholder="Accessible alt text"
                  className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1 text-body-sm"
                />
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      replaceIdRef.current = item.id;
                      replaceInputRef.current?.click();
                    }}
                    className="font-label text-label-sm text-dark-primary hover:underline"
                  >
                    Replace Image
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChange(
                        items
                          .filter((x) => x.id !== item.id)
                          .map((x, orderIdx) => ({ ...x, displayOrder: orderIdx + 1 })),
                      )
                    }
                    className="font-label text-label-sm text-dark-error hover:underline"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ==================== ADD / EDIT MOVIE FORM ==================== */

interface AdminMovieFormProps {
  initialMovie: CatalogMovie | null;
  categories: CategoryItem[];
  genres: GenreItem[];
  maxUploadMb: number;
  globalDefaults?: GlobalResolutionSettings;
  onPreviewMovie?: (slug: string) => void;
  onSaved: (publicMovies: CatalogMovie[], savedMovie?: CatalogMovie) => Promise<void>;
  onCancel: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

function buildBlankMovie(): CatalogMovie {
  const year = String(new Date().getFullYear());
  return {
    id: '',
    code: '',
    slug: '',
    title: '',
    originalTitle: '',
    shortDescription: '',
    year,
    releaseDate: `${year}-01-15`,
    duration: '2h 05m',
    runtimeMinutes: 125,
    ageRating: 'PG-13',
    languages: 'English',
    movieLanguage: 'English',
    subtitleLanguages: 'English',
    countryOfOrigin: '',
    productionCompany: '',
    categorySlug: 'movies',
    categoryName: 'Movies',
    director: '',
    cast: [],
    tags: [],
    rating: '8.0',
    imdbRating: '8.0',
    tmdbId: '',
    qualityTier: '4K UHD · Dolby',
    cardBadge: '4K UHD',
    genres: ['Thriller'],
    synopsis: '',
    featured: false,
    isTrending: false,
    isRecommended: false,
    isLatestRelease: false,
    isPremium: false,
    isPublished: false,
    downloadsEnabled: true,
    status: 'draft',
    scheduledAt: null,
    poster: null,
    backdrop: null,
    thumbnail: null,
    screenshots: [],
    gallery: [],
    trailerUrl: '',
    seoTitle: '',
    seoDescription: '',
    seoKeywords: '',
    videoSourceUrl: '',
    subtitleUrl: '',
    defaultQuality: 'auto',
    videoSources: [],
    subtitles: [],
    resolutionAccess: {},
  };
}

function isoToLocalDatetimeInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const tzOffsetMs = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - tzOffsetMs).toISOString().slice(0, 16);
}

export const AdminMovieForm: React.FC<AdminMovieFormProps> = ({
  initialMovie,
  categories,
  genres,
  maxUploadMb,
  globalDefaults,
  onPreviewMovie,
  onSaved,
  onCancel,
  onToast,
}) => {
  const isEditing = Boolean(initialMovie && initialMovie.id);
  const [form, setForm] = useState<CatalogMovie>(() =>
    initialMovie
      ? {
          ...buildBlankMovie(),
          ...initialMovie,
          screenshots: initialMovie.screenshots || initialMovie.gallery || [],
          gallery: initialMovie.gallery || initialMovie.screenshots || [],
          cast: initialMovie.cast || [],
          tags: initialMovie.tags || [],
          videoSources: initialMovie.videoSources || [],
          subtitles: initialMovie.subtitles || [],
          resolutionAccess: initialMovie.resolutionAccess || {},
          downloadsEnabled: initialMovie.downloadsEnabled !== false,
          status: initialMovie.status || (initialMovie.isPublished === false ? 'draft' : 'published'),
        }
      : buildBlankMovie(),
  );
  const [slugTouched, setSlugTouched] = useState(isEditing);
  const [tagDraft, setTagDraft] = useState('');
  const [newCastActor, setNewCastActor] = useState('');
  const [newCastRole, setNewCastRole] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (initialMovie) {
      setForm({
        ...buildBlankMovie(),
        ...initialMovie,
        screenshots: initialMovie.screenshots || initialMovie.gallery || [],
        gallery: initialMovie.gallery || initialMovie.screenshots || [],
        cast: initialMovie.cast || [],
        tags: initialMovie.tags || [],
        videoSources: initialMovie.videoSources || [],
        subtitles: initialMovie.subtitles || [],
        resolutionAccess: initialMovie.resolutionAccess || {},
        downloadsEnabled: initialMovie.downloadsEnabled !== false,
        status: initialMovie.status || (initialMovie.isPublished === false ? 'draft' : 'published'),
      });
      setSlugTouched(true);
    } else {
      setForm(buildBlankMovie());
      setSlugTouched(false);
    }
  }, [initialMovie]);

  const slugify = (val: string) =>
    val
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

  const handleTitleChange = (title: string) => {
    setForm((prev) => ({
      ...prev,
      title,
      slug: slugTouched ? prev.slug : slugify(title),
    }));
  };

  const toggleGenre = (genreName: string) => {
    setForm((prev) => {
      const exists = prev.genres.includes(genreName);
      const next = exists ? prev.genres.filter((g) => g !== genreName) : [...prev.genres, genreName];
      return { ...prev, genres: next.length > 0 ? next : [genreName] };
    });
  };

  const addCastMember = () => {
    if (!newCastActor.trim()) return;
    const entry: CastMember = {
      id: `cast-${Date.now()}`,
      actorName: newCastActor.trim(),
      characterName: newCastRole.trim(),
      roleType: 'cast',
    };
    setForm((prev) => ({ ...prev, cast: [...(prev.cast || []), entry] }));
    setNewCastActor('');
    setNewCastRole('');
  };

  const addTag = () => {
    const clean = tagDraft.trim();
    if (!clean) return;
    const parts = clean
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setForm((prev) => ({
      ...prev,
      tags: Array.from(new Set([...(prev.tags || []), ...parts])),
    }));
    setTagDraft('');
  };

  const handleSubmit = async (e: React.FormEvent, overrideStatus?: MovieStatus) => {
    e.preventDefault();
    if (!form.title.trim()) {
      onToast('Movie title is required.', true);
      return;
    }
    if (form.year.trim() && !/^\d{4}$/.test(form.year.trim())) {
      onToast('Release year must be a valid 4-digit year (or leave blank if unknown).', true);
      return;
    }
    const imdbVal = Number(form.imdbRating ?? form.rating);
    if (!Number.isFinite(imdbVal) || imdbVal < 0 || imdbVal > 10) {
      onToast('IMDb rating must be between 0.0 and 10.0.', true);
      return;
    }

    const nextStatus = overrideStatus || form.status || 'draft';
    if (nextStatus === 'scheduled' && (!form.scheduledAt || Number.isNaN(Date.parse(form.scheduledAt)))) {
      onToast('Select a valid publish date and time for a Scheduled movie.', true);
      return;
    }

    const payload: CatalogMovie = {
      ...form,
      slug: form.slug.trim() || slugify(form.title),
      rating: imdbVal.toFixed(1),
      imdbRating: imdbVal.toFixed(1),
      status: nextStatus,
      scheduledAt: nextStatus === 'scheduled' ? form.scheduledAt || null : null,
      isPublished: nextStatus === 'published',
      languages: form.movieLanguage || form.languages || 'English',
    };

    setSaving(true);
    try {
      const res = await api.adminSaveMovie(payload, isEditing ? initialMovie!.id : undefined);
      await onSaved(res.movies, res.movie);
      onToast(
        isEditing
          ? `Updated "${payload.title}" (${nextStatus}).`
          : `Created "${payload.title}" (${nextStatus}).`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save movie.', true);
    } finally {
      setSaving(false);
    }
  };

  const availableGenres = Array.from(
    new Set([
      ...genres.map((g) => g.name),
      'Action',
      'Adventure',
      'Anime',
      'Crime',
      'Documentary',
      'Drama',
      'Fantasy',
      'Horror',
      'Mystery',
      'Romance',
      'Sci-Fi',
      'Thriller',
      ...form.genres,
    ]),
  ).sort();

  return (
    <form onSubmit={(e) => handleSubmit(e)} className="flex flex-col gap-gutter-lg">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md">
        <div>
          <h2 className="font-headline text-title-lg text-dark-on-surface">
            {isEditing ? `Edit Movie: ${initialMovie?.title}` : 'Add New Movie'}
          </h2>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            {isEditing
              ? 'Existing uploaded artwork is preserved automatically unless replaced or removed.'
              : 'Complete metadata, classification, and upload poster, backdrop, thumbnail, screenshots & gallery.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
          >
            Back to All Movies
          </button>
          {isEditing && form.slug && onPreviewMovie && (
            <button
              type="button"
              onClick={() => onPreviewMovie(form.slug)}
              className="px-3 py-2 rounded bg-dark-surface-container-lowest border border-dark-primary/50 text-dark-primary font-label text-label-sm hover:bg-dark-primary/10"
            >
              Preview Page
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={(e) => handleSubmit(e, 'draft')}
            className="px-3 py-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary disabled:opacity-50"
          >
            Save as Draft
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
          >
            {saving
              ? 'Saving...'
              : form.status === 'published'
                ? 'Save & Publish'
                : form.status === 'scheduled'
                  ? 'Save Schedule'
                  : 'Save Movie'}
          </button>
        </div>
      </div>

      {/* Section A: Basic Information */}
      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
        <h3 className="font-title text-title-md text-dark-on-surface border-b border-dark-outline-variant pb-2">
          1. Basic Information
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Movie Title *</span>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="e.g. Midnight in Mumbai"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Original Title</span>
            <input
              type="text"
              value={form.originalTitle || ''}
              onChange={(e) => setForm({ ...form, originalTitle: e.target.value })}
              placeholder="Original theatrical title"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">URL Slug (Editable)</span>
            <input
              type="text"
              value={form.slug}
              onChange={(e) => {
                setSlugTouched(true);
                setForm({ ...form, slug: slugify(e.target.value) });
              }}
              placeholder="midnight-in-mumbai"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>

          <label className="md:col-span-3 flex flex-col gap-1">
            <span className="font-label text-label-sm">Short Description</span>
            <input
              type="text"
              value={form.shortDescription || ''}
              onChange={(e) => setForm({ ...form, shortDescription: e.target.value })}
              placeholder="Concise 1–2 sentence logline for search cards and previews"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>

          <label className="md:col-span-3 flex flex-col gap-1">
            <span className="font-label text-label-sm">Full Description / Synopsis</span>
            <textarea
              rows={3}
              value={form.synopsis}
              onChange={(e) => setForm({ ...form, synopsis: e.target.value })}
              placeholder="Full synopsis displayed on the movie details page"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Release Year</span>
            <input
              type="text"
              maxLength={4}
              value={form.year}
              onChange={(e) => setForm({ ...form, year: e.target.value })}
              placeholder="e.g. 2025"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Release Date</span>
            <input
              type="date"
              value={form.releaseDate || ''}
              onChange={(e) => setForm({ ...form, releaseDate: e.target.value })}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Duration Label</span>
              <input
                type="text"
                value={form.duration}
                onChange={(e) => setForm({ ...form, duration: e.target.value })}
                placeholder="2h 18m"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Runtime (min)</span>
              <input
                type="number"
                min={1}
                max={999}
                value={form.runtimeMinutes || 120}
                onChange={(e) => setForm({ ...form, runtimeMinutes: Number(e.target.value) || 120 })}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm tabular-nums"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Age Rating</span>
            <select
              value={form.ageRating || 'PG-13'}
              onChange={(e) => setForm({ ...form, ageRating: e.target.value })}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              {['G', 'PG', 'PG-13', 'R', 'NC-17', 'TV-14', 'TV-MA', 'U/A 13+', 'U/A 16+'].map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">IMDb Rating (0–10)</span>
            <input
              type="number"
              step="0.1"
              min="0"
              max="10"
              value={form.imdbRating ?? form.rating}
              onChange={(e) => setForm({ ...form, imdbRating: e.target.value, rating: e.target.value })}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">TMDb ID (Optional)</span>
            <input
              type="text"
              value={form.tmdbId || ''}
              onChange={(e) => setForm({ ...form, tmdbId: e.target.value })}
              placeholder="e.g. 693134"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Movie Language</span>
            <input
              type="text"
              value={form.movieLanguage || form.languages}
              onChange={(e) => setForm({ ...form, movieLanguage: e.target.value, languages: e.target.value })}
              placeholder="Hindi · English"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Subtitle Languages</span>
            <input
              type="text"
              value={form.subtitleLanguages || ''}
              onChange={(e) => setForm({ ...form, subtitleLanguages: e.target.value })}
              placeholder="English, Spanish, Arabic"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Country of Origin</span>
            <input
              type="text"
              value={form.countryOfOrigin || ''}
              onChange={(e) => setForm({ ...form, countryOfOrigin: e.target.value })}
              placeholder="e.g. India / United States"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Production Company</span>
            <input
              type="text"
              value={form.productionCompany || ''}
              onChange={(e) => setForm({ ...form, productionCompany: e.target.value })}
              placeholder="e.g. CinaStar Originals"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Quality Tier &amp; Badge</span>
            <input
              type="text"
              value={form.qualityTier}
              onChange={(e) =>
                setForm({
                  ...form,
                  qualityTier: e.target.value,
                  cardBadge: e.target.value.split(' · ')[0] || '4K UHD',
                })
              }
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Fallback Video Stream URL</span>
            <input
              type="url"
              value={form.videoSourceUrl || ''}
              onChange={(e) => setForm({ ...form, videoSourceUrl: e.target.value })}
              placeholder="https://cdn.example.com/master.m3u8"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="md:col-span-3 flex flex-col gap-1">
            <span className="font-label text-label-sm">Trailer URL (MP4 / Embed / Preview Stream)</span>
            <input
              type="url"
              value={form.trailerUrl || ''}
              onChange={(e) => setForm({ ...form, trailerUrl: e.target.value })}
              placeholder="https://cdn.example.com/trailer.mp4"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
        </div>
      </section>

      {/* Section B: Classification */}
      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
        <h3 className="font-title text-title-md text-dark-on-surface border-b border-dark-outline-variant pb-2">
          2. Movie Classification &amp; Visibility
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Movie Category</span>
            <select
              value={form.categorySlug || 'movies'}
              onChange={(e) => {
                const chosen = categories.find((c) => c.slug === e.target.value);
                setForm({
                  ...form,
                  categorySlug: e.target.value,
                  categoryName: chosen?.name || e.target.value,
                });
              }}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              {(categories.length > 0
                ? categories
                : [
                    { id: 1, slug: 'movies', name: 'Movies', description: '', displayOrder: 1 },
                    { id: 2, slug: 'anime', name: 'Anime', description: '', displayOrder: 2 },
                    { id: 3, slug: 'documentary', name: 'Documentary', description: '', displayOrder: 3 },
                  ]
              ).map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Director</span>
            <input
              type="text"
              value={form.director || ''}
              onChange={(e) => setForm({ ...form, director: e.target.value })}
              placeholder="e.g. Vikramaditya Rao"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">Movie Status</span>
            <select
              value={form.status || 'draft'}
              onChange={(e) => {
                const st = e.target.value as MovieStatus;
                setForm({
                  ...form,
                  status: st,
                  isPublished: st === 'published',
                  scheduledAt:
                    st === 'scheduled'
                      ? form.scheduledAt || new Date(Date.now() + 3600 * 1000).toISOString()
                      : null,
                });
              }}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            >
              <option value="draft">Draft (Hidden from public)</option>
              <option value="published">Published (Live on storefront)</option>
              <option value="scheduled">Scheduled (Auto-Publish Date/Time)</option>
              <option value="archived">Archived (Hidden from storefront)</option>
            </select>
          </label>
          {form.status === 'scheduled' && (
            <label className="md:col-span-3 flex flex-col gap-1">
              <span className="font-label text-label-sm text-dark-primary">
                Scheduled Auto-Publish Date &amp; Time
              </span>
              <input
                type="datetime-local"
                required
                value={isoToLocalDatetimeInput(form.scheduledAt)}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm({
                    ...form,
                    scheduledAt: val ? new Date(val).toISOString() : null,
                  });
                }}
                className="max-w-xs rounded bg-dark-surface-container-lowest border border-dark-primary/50 px-3 py-2 text-body-sm"
              />
            </label>
          )}
        </div>

        {/* Multi-select genres */}
        <div className="flex flex-col gap-1.5">
          <span className="font-label text-label-sm">Genres (Select one or more)</span>
          <div className="flex flex-wrap gap-1.5">
            {availableGenres.map((g) => {
              const selected = form.genres.includes(g);
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => toggleGenre(g)}
                  className={`px-2.5 py-1 rounded font-label text-label-sm border transition-colors ${
                    selected
                      ? 'bg-dark-primary text-dark-on-primary border-dark-primary'
                      : 'bg-dark-surface-container-lowest text-dark-on-surface-variant border-dark-outline-variant hover:border-dark-primary'
                  }`}
                >
                  {g}
                </button>
              );
            })}
          </div>
        </div>

        {/* Cast / Actors */}
        <div className="flex flex-col gap-2">
          <span className="font-label text-label-sm">Cast &amp; Actors</span>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newCastActor}
              onChange={(e) => setNewCastActor(e.target.value)}
              placeholder="Actor full name"
              className="flex-1 min-w-[160px] rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
            />
            <input
              type="text"
              value={newCastRole}
              onChange={(e) => setNewCastRole(e.target.value)}
              placeholder="Character / Role (optional)"
              className="flex-1 min-w-[160px] rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
            />
            <button
              type="button"
              onClick={addCastMember}
              className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
            >
              Add Actor
            </button>
          </div>
          {(form.cast || []).length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {(form.cast || []).map((c, idx) => (
                <div
                  key={`${c.actorName}-${idx}`}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-1.5 flex items-center justify-between gap-2 text-body-sm"
                >
                  <div className="min-w-0 truncate">
                    <span className="text-dark-on-surface font-medium">{c.actorName}</span>
                    {c.characterName ? (
                      <span className="text-dark-on-surface-variant"> · {c.characterName}</span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({ ...form, cast: (form.cast || []).filter((_, i) => i !== idx) })
                    }
                    className="text-dark-error font-label text-label-sm shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Tags */}
        <div className="flex flex-col gap-1.5">
          <span className="font-label text-label-sm">Tags</span>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTag();
                }
              }}
              placeholder="Comma-separated tags (e.g. neo-noir, 4k-hdr, award-winner)"
              className="flex-1 min-w-[200px] rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-1.5 text-body-sm"
            />
            <button
              type="button"
              onClick={addTag}
              className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
            >
              Add Tags
            </button>
          </div>
          {(form.tags || []).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {(form.tags || []).map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-label-sm font-label"
                >
                  #{t}
                  <button
                    type="button"
                    aria-label={`Remove tag ${t}`}
                    onClick={() => setForm({ ...form, tags: (form.tags || []).filter((x) => x !== t) })}
                    className="text-dark-error"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Boolean Flags */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
          <label className="flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              checked={form.featured}
              onChange={(e) => setForm({ ...form, featured: e.target.checked })}
            />
            <span>Featured (Hero Slider — up to 5)</span>
          </label>
          <label className="flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              checked={Boolean(form.isTrending)}
              onChange={(e) => setForm({ ...form, isTrending: e.target.checked })}
            />
            <span>Trending Movie</span>
          </label>
          <label className="flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              checked={Boolean(form.isRecommended)}
              onChange={(e) => setForm({ ...form, isRecommended: e.target.checked })}
            />
            <span>Recommended</span>
          </label>
          <label className="flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              checked={Boolean(form.isLatestRelease)}
              onChange={(e) => setForm({ ...form, isLatestRelease: e.target.checked })}
            />
            <span>Latest Release</span>
          </label>
          <label className="flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              checked={Boolean(form.isPremium)}
              onChange={(e) => setForm({ ...form, isPremium: e.target.checked })}
            />
            <span>Premium Base Tier</span>
          </label>
        </div>
      </section>

      {/* Section C: Movie Media Uploads */}
      <section className="flex flex-col gap-gutter-md">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          <SingleSlotDropzone
            label="1. Main Movie Poster"
            hint="2:3 Portrait"
            aspectClass="aspect-[2/3]"
            asset={form.poster}
            scope="movies/posters"
            maxUploadMb={maxUploadMb}
            onUploaded={(asset) => {
              setForm((prev) => ({ ...prev, poster: asset }));
              onToast(`Poster uploaded (${asset.dimensions})`);
            }}
            onRemove={() => setForm((prev) => ({ ...prev, poster: null }))}
            onError={(msg) => onToast(msg, true)}
          />
          <SingleSlotDropzone
            label="2. Large Backdrop Image"
            hint="16:9 Hero"
            aspectClass="aspect-video"
            asset={form.backdrop}
            scope="movies/backdrops"
            maxUploadMb={maxUploadMb}
            onUploaded={(asset) => {
              setForm((prev) => ({ ...prev, backdrop: asset }));
              onToast(`Backdrop uploaded (${asset.dimensions})`);
            }}
            onRemove={() => setForm((prev) => ({ ...prev, backdrop: null }))}
            onError={(msg) => onToast(msg, true)}
          />
          <SingleSlotDropzone
            label="3. Thumbnail Image"
            hint="16:9 Card"
            aspectClass="aspect-video"
            asset={form.thumbnail}
            scope="movies/thumbnails"
            maxUploadMb={maxUploadMb}
            onUploaded={(asset) => {
              setForm((prev) => ({ ...prev, thumbnail: asset }));
              onToast(`Thumbnail uploaded (${asset.dimensions})`);
            }}
            onRemove={() => setForm((prev) => ({ ...prev, thumbnail: null }))}
            onError={(msg) => onToast(msg, true)}
          />
        </div>

        <MultiFrameManager
          title="4. Movie Screenshots"
          subtitle="Upload multiple screenshots simultaneously. Drag cards to reorder or edit captions."
          items={form.screenshots || []}
          scope="movies/screenshots"
          movieTitle={form.title}
          maxUploadMb={maxUploadMb}
          onChange={(next) => setForm((prev) => ({ ...prev, screenshots: next }))}
          onError={(msg) => onToast(msg, true)}
          onToast={(msg) => onToast(msg)}
        />

        <MultiFrameManager
          title="5. Promotional Gallery Images"
          subtitle="Additional behind-the-scenes stills and press gallery images."
          items={form.gallery || []}
          scope="movies/gallery"
          movieTitle={form.title}
          maxUploadMb={maxUploadMb}
          onChange={(next) => setForm((prev) => ({ ...prev, gallery: next }))}
          onError={(msg) => onToast(msg, true)}
          onToast={(msg) => onToast(msg)}
        />
      </section>

      {/* Section D: Video Sources, Subtitles & Dynamic Resolution Rules */}
      <VideoSourcesManager
        movieId={isEditing ? form.id : undefined}
        videoSources={(form.videoSources as VideoSourceItem[]) || []}
        resolutionAccess={form.resolutionAccess || {}}
        globalDefaults={globalDefaults}
        downloadsEnabled={form.downloadsEnabled !== false}
        defaultQuality={(form.defaultQuality as VideoResolution | 'auto') || 'auto'}
        onChangeDefaultQuality={(val) => setForm((prev) => ({ ...prev, defaultQuality: val }))}
        onChangeDownloadsEnabled={(val) => setForm((prev) => ({ ...prev, downloadsEnabled: val }))}
        onChangeVideoSources={(next) => setForm((prev) => ({ ...prev, videoSources: next }))}
        onChangeResolutionAccess={(next) => setForm((prev) => ({ ...prev, resolutionAccess: next }))}
        onToast={onToast}
      />

      <SubtitleTracksManager
        subtitles={(form.subtitles as SubtitleTrackItem[]) || []}
        onChange={(next) => setForm((prev) => ({ ...prev, subtitles: next }))}
      />

      {/* Section E: SEO Metadata */}
      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
        <h3 className="font-title text-title-md text-dark-on-surface border-b border-dark-outline-variant pb-2">
          6. SEO &amp; Search Indexing Metadata
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">SEO Meta Title</span>
            <input
              type="text"
              value={form.seoTitle || ''}
              onChange={(e) => setForm({ ...form, seoTitle: e.target.value })}
              placeholder={`${form.title || 'Movie Title'} (${form.year || 'HD'}) — Watch & Download on CinaStar`}
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">SEO Keywords</span>
            <input
              type="text"
              value={form.seoKeywords || ''}
              onChange={(e) => setForm({ ...form, seoKeywords: e.target.value })}
              placeholder="4k movie, stream online, thriller"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="md:col-span-2 flex flex-col gap-1">
            <span className="font-label text-label-sm">SEO Meta Description</span>
            <textarea
              rows={2}
              value={form.seoDescription || ''}
              onChange={(e) => setForm({ ...form, seoDescription: e.target.value })}
              placeholder="Custom search engine description for this movie page"
              className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
        </div>
      </section>

      {(form.importSource === 'csv' || form.movieDetailUrl || form.metadataVerification || (form.posterSearchLinks && form.posterSearchLinks.length > 0)) && (
        <section className="bg-dark-surface-container rounded-md border border-dark-primary/30 p-gutter-md flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant pb-2">
            <h3 className="font-title text-title-md text-dark-primary">
              7. CSV Import Reference &amp; Artwork Research Links
            </h3>
            <span className="font-label text-label-sm text-dark-on-surface-variant">
              Saving manual edits protects this record from default CSV re-imports
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Reference Movie Detail URL</span>
              <input
                type="url"
                value={form.movieDetailUrl || ''}
                onChange={(e) => setForm({ ...form, movieDetailUrl: e.target.value })}
                placeholder="https://example.com/movie/..."
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Metadata Verification Note</span>
              <input
                type="text"
                value={form.metadataVerification || ''}
                onChange={(e) => setForm({ ...form, metadataVerification: e.target.value })}
                placeholder="Verification note"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
              />
            </label>
          </div>
          {form.posterSearchLinks && form.posterSearchLinks.length > 0 && (
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="font-label text-label-sm text-dark-on-surface-variant">
                Poster Image Search Links ({form.posterSearchLinks.length})
              </span>
              <div className="flex flex-wrap gap-2">
                {form.posterSearchLinks.map((link, idx) => (
                  <a
                    key={`${link}-${idx}`}
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm text-dark-primary"
                  >
                    Poster Search #{idx + 1} ↗
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </form>
  );
};

/* ==================== ALL MOVIES TABLE + BULK + FILTERS ==================== */

interface AdminAllMoviesViewProps {
  globalDefaults?: GlobalResolutionSettings;
  onAddNew: () => void;
  onEditMovie: (movie: CatalogMovie) => void;
  onManageImages: (movie: CatalogMovie) => void;
  onPreviewMovie: (slug: string) => void;
  onCatalogSynced: (publicMovies: CatalogMovie[]) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminAllMoviesView: React.FC<AdminAllMoviesViewProps> = ({
  globalDefaults,
  onAddNew,
  onEditMovie,
  onManageImages,
  onPreviewMovie,
  onCatalogSynced,
  onToast,
}) => {
  const [data, setData] = useState<AdminMoviesListPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [year, setYear] = useState('all');
  const [genre, setGenre] = useState('all');
  const [status, setStatus] = useState('active');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'csv' | 'manual'>('all');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [confirmDelete, setConfirmDelete] = useState<{ movie: CatalogMovie; permanent: boolean } | null>(null);
  const [confirmBulk, setConfirmBulk] = useState<'publish' | 'unpublish' | 'archive' | 'soft_delete' | 'restore' | null>(null);
  const [accessModalMovie, setAccessModalMovie] = useState<CatalogMovie | null>(null);
  const [savingAccess, setSavingAccess] = useState(false);

  const loadMovies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminListMovies({ q, year, genre, status, sort, page, limit: 15 });
      setData(res);
      setSelectedIds([]);
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Unable to load movies.', true);
    } finally {
      setLoading(false);
    }
  }, [q, year, genre, status, sort, page, onToast]);

  useEffect(() => {
    loadMovies();
  }, [loadMovies]);

  const rawItems = data?.items || [];
  const items = rawItems.filter((m) => {
    if (sourceFilter === 'csv') return m.importSource === 'csv';
    if (sourceFilter === 'manual') return m.importSource !== 'csv';
    return true;
  });

  const handleToggleAllOnPage = () => {
    if (selectedIds.length === items.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((m) => m.id));
    }
  };

  const handleQuickPatch = async (
    m: CatalogMovie,
    patch: { status?: MovieStatus; featured?: boolean; downloadsEnabled?: boolean },
    successMsg: string,
  ) => {
    try {
      const res = await api.adminUpdateMovieStatus(m.id, patch);
      onCatalogSynced(res.movies);
      await loadMovies();
      onToast(successMsg);
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Status update failed.', true);
    }
  };

  const handleDuplicate = async (m: CatalogMovie) => {
    try {
      const res = await api.adminDuplicateMovie(m.id);
      onToast(`Duplicated "${m.title}" as draft ("${res.movie.title}").`);
      await loadMovies();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Duplicate failed.', true);
    }
  };

  const handleSaveAccessModal = async () => {
    if (!accessModalMovie) return;
    setSavingAccess(true);
    try {
      const res = await api.adminSaveMovieResolutionAccess(accessModalMovie.id, {
        downloadsEnabled: accessModalMovie.downloadsEnabled !== false,
        defaultQuality: (accessModalMovie.defaultQuality as VideoResolution | 'auto') || 'auto',
        videoSources: accessModalMovie.videoSources || [],
        resolutionAccess: (accessModalMovie.resolutionAccess || {}) as Partial<ResolutionAccessMap>,
      });
      onCatalogSynced(res.movies);
      setAccessModalMovie(null);
      await loadMovies();
      onToast(`Updated resolution & download rules for "${res.movie.title}".`);
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to save resolution rules.', true);
    } finally {
      setSavingAccess(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      const res = await api.adminDeleteMovie(confirmDelete.movie.id, confirmDelete.permanent);
      onCatalogSynced(res.movies);
      onToast(
        confirmDelete.permanent
          ? `Permanently deleted "${confirmDelete.movie.title}" and cleaned up unreferenced images.`
          : `Moved "${confirmDelete.movie.title}" to Trash.`,
      );
      setConfirmDelete(null);
      await loadMovies();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Delete failed.', true);
    }
  };

  const handleExecuteBulk = async () => {
    if (!confirmBulk || selectedIds.length === 0) return;
    try {
      const res = await api.adminBulkMovies(selectedIds, confirmBulk);
      onCatalogSynced(res.movies);
      onToast(`Applied "${confirmBulk}" to ${res.updatedCount} selected movie(s).`);
      setConfirmBulk(null);
      await loadMovies();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Bulk action failed.', true);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div>
          <h2 className="font-headline text-title-lg text-dark-on-surface">All Movies</h2>
          <p className="font-body text-body-sm text-dark-on-surface-variant tabular-nums">
            {data?.total ?? 0} matching title{(data?.total ?? 0) === 1 ? '' : 's'}
          </p>
        </div>
        <button
          type="button"
          onClick={onAddNew}
          className="inline-flex items-center gap-1.5 px-gutter-md py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
        >
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
            add
          </span>
          Add New Movie
        </button>
      </div>

      {/* Filters & Search */}
      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Search title, slug, director..."
          className="lg:col-span-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
        />
        <select
          aria-label="Filter by release year"
          value={year}
          onChange={(e) => {
            setYear(e.target.value);
            setPage(1);
          }}
          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
        >
          <option value="all">All Years</option>
          {(data?.years || []).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by genre"
          value={genre}
          onChange={(e) => {
            setGenre(e.target.value);
            setPage(1);
          }}
          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
        >
          <option value="all">All Genres</option>
          {(data?.genres || []).map((g) => (
            <option key={g.slug} value={g.name}>
              {g.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
        >
          <option value="active">Active (Excl. Trash)</option>
          <option value="published">Published</option>
          <option value="scheduled">Scheduled</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
          <option value="deleted">Trash (Deleted)</option>
        </select>
        <select
          aria-label="Filter by origin source"
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as 'all' | 'csv' | 'manual')}
          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
        >
          <option value="all">All Sources</option>
          <option value="csv">CSV Imported</option>
          <option value="manual">Manual Entries</option>
        </select>
        <select
          aria-label="Sort movies"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value);
            setPage(1);
          }}
          className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-2.5 py-2 text-body-sm"
        >
          <option value="newest">Sort: Newest</option>
          <option value="oldest">Sort: Oldest</option>
          <option value="title">Sort: Title A–Z</option>
          <option value="rating">Sort: IMDb Rating</option>
        </select>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-dark-primary-container/20 border border-dark-primary/40 rounded-md px-gutter-md py-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-label text-label-md text-dark-primary tabular-nums">
            {selectedIds.length} movie{selectedIds.length > 1 ? 's' : ''} selected
          </span>
          <div className="flex flex-wrap gap-2">
            {status === 'deleted' ? (
              <button
                type="button"
                onClick={() => setConfirmBulk('restore')}
                className="px-3 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
              >
                Restore Selected
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmBulk('publish')}
                  className="px-3 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                >
                  Publish
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulk('unpublish')}
                  className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                >
                  Unpublish (Draft)
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulk('archive')}
                  className="px-3 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
                >
                  Archive
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulk('soft_delete')}
                  className="px-3 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                >
                  Move to Trash
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant overflow-x-auto">
        {loading && !data ? (
          <div className="p-gutter-lg text-center text-dark-on-surface-variant">Loading catalog...</div>
        ) : items.length === 0 ? (
          <div className="p-gutter-xl text-center flex flex-col items-center gap-2">
            <p className="font-body text-body-md text-dark-on-surface-variant">
              No movies match the current filter criteria.
            </p>
            <button
              type="button"
              onClick={onAddNew}
              className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
            >
              Add First Movie
            </button>
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-body-sm">
            <thead>
              <tr className="border-b border-dark-outline-variant bg-dark-surface-container-low font-label text-label-sm text-dark-on-surface-variant">
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all on page"
                    checked={items.length > 0 && selectedIds.length === items.length}
                    onChange={handleToggleAllOnPage}
                  />
                </th>
                <th className="p-3">Poster</th>
                <th className="p-3">Movie Title &amp; Stats</th>
                <th className="p-3">Resolutions &amp; Access</th>
                <th className="p-3">Year · IMDb</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-outline-variant">
              {items.map((m) => {
                const st = m.status || (m.isPublished === false ? 'draft' : 'published');
                const activeResList = (m.videoSources || [])
                  .filter((s) => s.status === 'active')
                  .map((s) => s.resolution);
                const overrideKeys = Object.keys(m.resolutionAccess || {});
                const dlOn = m.downloadsEnabled !== false;
                return (
                  <tr key={m.id} className="hover:bg-dark-surface-container-high/40">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${m.title}`}
                        checked={selectedIds.includes(m.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, m.id] : prev.filter((x) => x !== m.id),
                          )
                        }
                      />
                    </td>
                    <td className="p-3">
                      <div className="w-10 aspect-[2/3] rounded overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant">
                        <MediaImage src={m.poster?.url} alt={m.title} className="w-full h-full object-cover" />
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-title text-title-sm text-dark-on-surface">{m.title}</span>
                        <span className="font-mono text-label-sm text-dark-primary">
                          · {m.importSource === 'csv' ? 'CSV' : 'Manual'}
                        </span>
                        {m.manuallyEdited && (
                          <span className="font-label text-label-sm text-amber-300">· Edited</span>
                        )}
                      </div>
                      <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
                        /{m.slug} · {m.genres.slice(0, 2).join(', ')} · {(m.viewCount ?? 0).toLocaleString()} views ·{' '}
                        {(m.downloadCount ?? 0).toLocaleString()} DLs
                        {m.featured ? ' · Featured' : ''}
                        {m.isLatestRelease ? ' · Latest' : ''}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="font-label text-label-sm text-dark-primary">
                        {activeResList.length > 0
                          ? activeResList.join(', ')
                          : m.videoSourceUrl
                            ? 'Fallback Stream'
                            : 'No Video Source'}
                      </div>
                      <div className="text-label-sm text-dark-on-surface-variant">
                        {dlOn ? 'DL Enabled' : 'DL Off'} ·{' '}
                        {overrideKeys.length > 0 ? `${overrideKeys.length} custom rule(s)` : 'Global rules'}
                      </div>
                    </td>
                    <td className="p-3 tabular-nums">
                      <div>{m.year || '—'}</div>
                      <div className="text-label-sm text-dark-on-surface-variant">IMDb {m.imdbRating || m.rating}</div>
                    </td>
                    <td className="p-3">
                      <span
                        className={`font-label text-label-sm capitalize ${
                          st === 'published'
                            ? 'text-emerald-400'
                            : st === 'scheduled'
                              ? 'text-dark-primary'
                              : st === 'draft'
                                ? 'text-amber-400'
                                : 'text-dark-error'
                        }`}
                      >
                        {st}
                      </span>
                      {st === 'scheduled' && m.scheduledAt && (
                        <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
                          {m.scheduledAt.slice(0, 16).replace('T', ' ')}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {st !== 'deleted' && (
                          <button
                            type="button"
                            onClick={() => onPreviewMovie(m.slug)}
                            className="px-2 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                          >
                            {st === 'published' ? 'View' : 'Preview'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditMovie(m)}
                          className="px-2 py-1 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccessModalMovie(m)}
                          className="px-2 py-1 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm"
                        >
                          Resolutions &amp; DL
                        </button>
                        <button
                          type="button"
                          onClick={() => onManageImages(m)}
                          className="px-2 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                        >
                          Images
                        </button>
                        {st !== 'deleted' ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleQuickPatch(
                                  m,
                                  { featured: !m.featured },
                                  `"${m.title}" ${!m.featured ? 'added to' : 'removed from'} Featured Hero Slider.`,
                                )
                              }
                              className={`px-2 py-1 rounded border font-label text-label-sm ${
                                m.featured
                                  ? 'bg-dark-primary/15 border-dark-primary text-dark-primary'
                                  : 'bg-dark-surface-container-lowest border-dark-outline-variant hover:border-dark-primary'
                              }`}
                            >
                              {m.featured ? 'Featured' : 'Feature'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleQuickPatch(
                                  m,
                                  { downloadsEnabled: !dlOn },
                                  `Downloads ${!dlOn ? 'enabled' : 'disabled'} for "${m.title}".`,
                                )
                              }
                              className="px-2 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                            >
                              {dlOn ? 'DL Off' : 'DL On'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicate(m)}
                              className="px-2 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                            >
                              Duplicate
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleQuickPatch(
                                  m,
                                  { status: st === 'published' ? 'draft' : 'published' },
                                  st === 'published'
                                    ? `Unpublished "${m.title}" (moved to Draft).`
                                    : `Published "${m.title}" to public catalog.`,
                                )
                              }
                              className="px-2 py-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
                            >
                              {st === 'published' ? 'Unpublish' : 'Publish'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete({ movie: m, permanent: false })}
                              className="px-2 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                            >
                              Delete
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleQuickPatch(m, { status: 'draft' }, `Restored "${m.title}" as Draft.`)
                              }
                              className="px-2 py-1 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete({ movie: m, permanent: true })}
                              className="px-2 py-1 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                            >
                              Permanent Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
            Page {data.page} of {data.totalPages} ({data.total} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded bg-dark-surface-container border border-dark-outline-variant disabled:opacity-40 font-label text-label-sm"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= data.totalPages}
              onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
              className="px-3 py-1 rounded bg-dark-surface-container border border-dark-outline-variant disabled:opacity-40 font-label text-label-sm"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Dialogs */}
      {confirmDelete && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-md text-dark-on-surface">
              {confirmDelete.permanent ? 'Permanently Delete Movie?' : 'Move Movie to Trash?'}
            </h3>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              {confirmDelete.permanent
                ? `This permanently deletes "${confirmDelete.movie.title}" from the database and removes unreferenced uploaded images from storage.`
                : `"${confirmDelete.movie.title}" will be unpublished immediately and moved to Trash (recoverable later).`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3 py-1.5 rounded bg-dark-error text-white font-label text-label-sm"
              >
                {confirmDelete.permanent ? 'Confirm Permanent Delete' : 'Move to Trash'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmBulk && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-md text-dark-on-surface">Confirm Bulk Action</h3>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Apply <strong>{confirmBulk.replace('_', ' ')}</strong> to {selectedIds.length} selected movie
              {selectedIds.length > 1 ? 's' : ''}?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmBulk(null)}
                className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteBulk}
                className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {accessModalMovie && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="max-w-4xl w-full max-h-[90vh] overflow-y-auto bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between border-b border-dark-outline-variant pb-2">
              <div>
                <h3 className="font-title text-title-lg text-dark-on-surface">
                  Resolution Sources &amp; Download Rules — {accessModalMovie.title}
                </h3>
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Override global resolution watch/download rules or attach multi-resolution streams.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAccessModalMovie(null)}
                className="px-3 py-1.5 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Close
              </button>
            </div>

            <VideoSourcesManager
              videoSources={(accessModalMovie.videoSources as VideoSourceItem[]) || []}
              resolutionAccess={accessModalMovie.resolutionAccess || {}}
              globalDefaults={globalDefaults}
              downloadsEnabled={accessModalMovie.downloadsEnabled !== false}
              defaultQuality={(accessModalMovie.defaultQuality as VideoResolution | 'auto') || 'auto'}
              onChangeDefaultQuality={(val) =>
                setAccessModalMovie((prev) => (prev ? { ...prev, defaultQuality: val } : prev))
              }
              onChangeDownloadsEnabled={(val) =>
                setAccessModalMovie((prev) => (prev ? { ...prev, downloadsEnabled: val } : prev))
              }
              onChangeVideoSources={(next) =>
                setAccessModalMovie((prev) => (prev ? { ...prev, videoSources: next } : prev))
              }
              onChangeResolutionAccess={(next) =>
                setAccessModalMovie((prev) => (prev ? { ...prev, resolutionAccess: next } : prev))
              }
              onToast={onToast}
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-dark-outline-variant">
              <button
                type="button"
                onClick={() => setAccessModalMovie(null)}
                className="px-4 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingAccess}
                onClick={handleSaveAccessModal}
                className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
              >
                {savingAccess ? 'Saving...' : 'Save Resolution & Download Rules'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ==================== CATEGORIES & GENRES MANAGER ==================== */

export const AdminMovieCategoriesView: React.FC<{
  onCatalogSynced?: () => void | Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ onCatalogSynced, onToast }) => {
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [genres, setGenres] = useState<GenreItem[]>([]);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [genreName, setGenreName] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.adminGetCategories();
      setCategories(res.categories);
      setGenres(res.genres);
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Unable to load categories.', true);
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await api.adminSaveCategory({ name: catName.trim(), description: catDesc.trim() });
      setCatName('');
      setCatDesc('');
      await load();
      await onCatalogSynced?.();
      onToast('Category saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save category.', true);
    }
  };

  const handleAddGenre = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genreName.trim()) return;
    try {
      await api.adminSaveGenre(genreName.trim());
      setGenreName('');
      await load();
      await onCatalogSynced?.();
      onToast('Genre added.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add genre.', true);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg">
      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
        <h2 className="font-title text-title-md text-dark-on-surface">Movie Categories</h2>
        <form onSubmit={handleAddCategory} className="flex flex-col gap-2">
          <div className="flex gap-2">
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Category name (e.g. Regional Cinema)"
              className="flex-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
            >
              Add Category
            </button>
          </div>
          <input
            type="text"
            value={catDesc}
            onChange={(e) => setCatDesc(e.target.value)}
            placeholder="Short description (optional)"
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
        </form>

        <div className="divide-y divide-dark-outline-variant border-t border-dark-outline-variant mt-2">
          {categories.map((c) => (
            <div key={c.id} className="py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-title text-title-sm">{c.name}</div>
                <div className="text-label-sm text-dark-on-surface-variant tabular-nums">
                  /{c.slug} · {c.movieCount ?? 0} movies
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await api.adminDeleteCategory(c.id);
                  await load();
                  await onCatalogSynced?.();
                  onToast(`Deleted category "${c.name}".`);
                }}
                className="text-dark-error font-label text-label-sm"
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
        <h2 className="font-title text-title-md text-dark-on-surface">Movie Genres</h2>
        <form onSubmit={handleAddGenre} className="flex gap-2">
          <input
            type="text"
            required
            value={genreName}
            onChange={(e) => setGenreName(e.target.value)}
            placeholder="Genre name (e.g. Cyberpunk)"
            className="flex-1 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-sm"
          >
            Add Genre
          </button>
        </form>

        <div className="divide-y divide-dark-outline-variant border-t border-dark-outline-variant mt-2">
          {genres.map((g) => (
            <div key={g.id} className="py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-body text-body-md">{g.name}</span>
                <span className="text-label-sm text-dark-on-surface-variant tabular-nums">
                  ({g.movieCount ?? 0})
                </span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await api.adminDeleteGenre(g.id);
                  await load();
                  await onCatalogSynced?.();
                  onToast(`Removed genre "${g.name}".`);
                }}
                className="text-dark-error font-label text-label-sm"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

/* ==================== DEDICATED MANAGE MOVIE IMAGES / SCREENSHOT GALLERY ==================== */

interface AdminMovieImagesViewProps {
  movies: CatalogMovie[];
  selectedMovieId?: string;
  maxUploadMb: number;
  onSelectMovieId: (id: string) => void;
  onMoviesChanged: (publicMovies: CatalogMovie[], allMovies?: CatalogMovie[]) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminMovieImagesView: React.FC<AdminMovieImagesViewProps> = ({
  movies,
  selectedMovieId,
  maxUploadMb,
  onSelectMovieId,
  onMoviesChanged,
  onToast,
}) => {
  const activeMovie = movies.find((m) => m.id === selectedMovieId) || movies[0];
  const [draft, setDraft] = useState<CatalogMovie | undefined>(activeMovie);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (activeMovie) {
      setDraft({
        ...activeMovie,
        screenshots: activeMovie.screenshots || activeMovie.gallery || [],
        gallery: activeMovie.gallery || activeMovie.screenshots || [],
      });
    }
  }, [activeMovie]);

  if (!draft) {
    return (
      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-xl text-center">
        No movies found. Create a movie first under Add New Movie.
      </div>
    );
  }

  const handleSaveAllMedia = async () => {
    setSaving(true);
    try {
      const saveRes = await api.adminSaveMovie(draft, draft.id);
      const galRes = await api.adminSaveScreenshots(
        draft.id,
        draft.screenshots || [],
        draft.gallery || draft.screenshots || [],
      );
      onMoviesChanged(galRes.movies || saveRes.movies, galRes.allMovies || saveRes.allMovies);
      onToast(`Saved artwork & screenshot gallery for "${draft.title}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save movie images.', true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-md">
      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-label text-label-sm text-dark-on-surface-variant">Select Movie:</span>
          <select
            aria-label="Select movie to manage images"
            value={draft.id}
            onChange={(e) => onSelectMovieId(e.target.value)}
            className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          >
            {movies.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} ({m.year}) — {(m.screenshots || m.gallery || []).length} screenshots
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAllMedia}
          className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Gallery Changes'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        <div className="flex flex-col gap-1.5">
          <SingleSlotDropzone
            label="Main Poster"
            hint="2:3 Portrait"
            aspectClass="aspect-[2/3]"
            asset={draft.poster}
            scope="movies/posters"
            maxUploadMb={maxUploadMb}
            onUploaded={(asset) => setDraft({ ...draft, poster: asset })}
            onRemove={() => setDraft({ ...draft, poster: null })}
            onError={(msg) => onToast(msg, true)}
          />
          {draft.poster?.url && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.adminTrashMovieImage(draft.id, 'poster');
                  setDraft(res.movie);
                  onMoviesChanged([res.movie]);
                  onToast('Poster moved to Trash.');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Unable to move poster to Trash.', true);
                }
              }}
              className="self-end text-label-sm font-label text-dark-error hover:underline"
            >
              Move Poster to Trash
            </button>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <SingleSlotDropzone
            label="Large Backdrop"
            hint="16:9 Hero"
            aspectClass="aspect-video"
            asset={draft.backdrop}
            scope="movies/backdrops"
            maxUploadMb={maxUploadMb}
            onUploaded={(asset) => setDraft({ ...draft, backdrop: asset })}
            onRemove={() => setDraft({ ...draft, backdrop: null })}
            onError={(msg) => onToast(msg, true)}
          />
          {draft.backdrop?.url && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.adminTrashMovieImage(draft.id, 'backdrop');
                  setDraft(res.movie);
                  onMoviesChanged([res.movie]);
                  onToast('Backdrop moved to Trash.');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Unable to move backdrop to Trash.', true);
                }
              }}
              className="self-end text-label-sm font-label text-dark-error hover:underline"
            >
              Move Backdrop to Trash
            </button>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <SingleSlotDropzone
            label="Card Thumbnail"
            hint="16:9 Card"
            aspectClass="aspect-video"
            asset={draft.thumbnail}
            scope="movies/thumbnails"
            maxUploadMb={maxUploadMb}
            onUploaded={(asset) => setDraft({ ...draft, thumbnail: asset })}
            onRemove={() => setDraft({ ...draft, thumbnail: null })}
            onError={(msg) => onToast(msg, true)}
          />
          {draft.thumbnail?.url && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.adminTrashMovieImage(draft.id, 'thumbnail');
                  setDraft(res.movie);
                  onMoviesChanged([res.movie]);
                  onToast('Thumbnail moved to Trash.');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Unable to move thumbnail to Trash.', true);
                }
              }}
              className="self-end text-label-sm font-label text-dark-error hover:underline"
            >
              Move Thumbnail to Trash
            </button>
          )}
        </div>
      </div>

      <MultiFrameManager
        title="Movie Screenshots Gallery"
        subtitle="Drag frames to reorder. Edit titles, captions, or alt text, then click Save Gallery Changes."
        items={draft.screenshots || []}
        scope="movies/screenshots"
        movieTitle={draft.title}
        maxUploadMb={maxUploadMb}
        onChange={(next) => setDraft({ ...draft, screenshots: next, gallery: next })}
        onError={(msg) => onToast(msg, true)}
        onToast={(msg) => onToast(msg)}
      />
    </div>
  );
};

/* ==================== FEATURED HERO 5-MOVIE CURATOR ==================== */

interface AdminFeaturedMoviesViewProps {
  movies: CatalogMovie[];
  onMoviesChanged: (publicMovies: CatalogMovie[], allMovies?: CatalogMovie[]) => void;
  onPreviewMovie?: (slug: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminFeaturedMoviesView: React.FC<AdminFeaturedMoviesViewProps> = ({
  movies,
  onMoviesChanged,
  onPreviewMovie,
  onToast,
}) => {
  const activePool = useMemo(
    () => movies.filter((m) => (m.status || (m.isPublished === false ? 'draft' : 'published')) !== 'deleted'),
    [movies],
  );

  const initialSelectedIds = useMemo(() => {
    const featured = activePool
      .filter((m) => m.featured)
      .slice()
      .sort((a, b) => (a.featuredOrder ?? 999) - (b.featuredOrder ?? 999));
    return featured.slice(0, 5).map((m) => m.id);
  }, [activePool]);

  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [searchTerm, setSearchTerm] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSelectedIds(initialSelectedIds);
  }, [initialSelectedIds]);

  const selectedMovies = useMemo(
    () =>
      selectedIds
        .map((id) => activePool.find((m) => m.id === id))
        .filter((m): m is CatalogMovie => Boolean(m)),
    [selectedIds, activePool],
  );

  const availableMovies = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activePool.filter((m) => {
      if (selectedIds.includes(m.id)) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.year.toLowerCase().includes(q) ||
        m.genres.some((g) => g.toLowerCase().includes(q))
      );
    });
  }, [activePool, selectedIds, searchTerm]);

  const handleAddFeatured = (movieId: string) => {
    if (selectedIds.includes(movieId)) return;
    if (selectedIds.length >= 5) {
      onToast('Homepage Hero Slider supports a maximum of 5 featured movies. Remove one slot first.', true);
      return;
    }
    setSelectedIds((prev) => [...prev, movieId]);
  };

  const handleRemoveFeatured = (movieId: string) => {
    setSelectedIds((prev) => prev.filter((id) => id !== movieId));
  };

  const handleMoveSlot = (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= selectedIds.length) return;
    setSelectedIds((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleAutoFillTopFive = () => {
    const published = activePool
      .filter((m) => (m.status || (m.isPublished === false ? 'draft' : 'published')) === 'published')
      .slice()
      .sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0));
    const combined = [...selectedIds];
    for (const m of published) {
      if (combined.length >= 5) break;
      if (!combined.includes(m.id)) combined.push(m.id);
    }
    setSelectedIds(combined.slice(0, 5));
  };

  const handleSaveSlots = async () => {
    setSaving(true);
    try {
      const res = await api.adminSaveFeaturedMovies(selectedIds);
      onMoviesChanged(res.movies, res.allMovies);
      onToast(`Saved ${res.featuredIds.length} Featured Hero Slider slot(s). Homepage updated.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save featured hero movies.', true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
        <div>
          <h2 className="font-title text-title-lg text-dark-on-surface">Homepage Hero 5-Movie Slider</h2>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            Select and order up to 5 featured movies displayed in the rotating Hero Slider beside the Android App QR card.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAutoFillTopFive}
            className="px-3 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm"
          >
            Auto-Fill 5 Slots
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveSlots}
            className="px-gutter-lg py-2 rounded bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container font-label text-label-md disabled:opacity-50"
          >
            {saving ? 'Saving Slider...' : `Save Featured (${selectedIds.length}/5)`}
          </button>
        </div>
      </div>

      {/* Active 5 Hero Slots */}
      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
        <div className="flex items-center justify-between">
          <h3 className="font-title text-title-md text-dark-on-surface">
            Active Slider Order ({selectedMovies.length} / 5)
          </h3>
          <span className="font-label text-label-sm text-dark-on-surface-variant tabular-nums">
            Unfilled slots fall back to newest published releases
          </span>
        </div>

        {selectedMovies.length === 0 ? (
          <div className="p-gutter-lg rounded border border-dashed border-dark-outline-variant text-center font-body text-body-sm text-dark-on-surface-variant">
            No movies explicitly pinned. Add up to 5 movies from the catalog list below.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {selectedMovies.map((movie, idx) => {
              const st = movie.status || (movie.isPublished === false ? 'draft' : 'published');
              return (
                <div
                  key={movie.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-md bg-dark-surface-container-low border border-dark-outline-variant"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="w-8 h-8 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-md flex items-center justify-center shrink-0 tabular-nums">
                      #{idx + 1}
                    </span>
                    <div className="w-10 aspect-[2/3] rounded overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant shrink-0">
                      <MediaImage src={movie.poster?.url || movie.backdrop?.url} alt={movie.title} className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-title text-title-sm text-dark-on-surface truncate">
                        {movie.title}
                      </div>
                      <div className="font-label text-label-sm text-dark-on-surface-variant truncate tabular-nums">
                        {movie.year} · IMDb {movie.imdbRating || movie.rating} · {movie.genres.slice(0, 2).join(', ')} ·{' '}
                        <span className={st === 'published' ? 'text-emerald-400' : 'text-amber-400'}>{st}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveSlot(idx, -1)}
                      aria-label={`Move ${movie.title} up`}
                      className="px-2.5 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant disabled:opacity-40 font-label text-label-sm"
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedMovies.length - 1}
                      onClick={() => handleMoveSlot(idx, 1)}
                      aria-label={`Move ${movie.title} down`}
                      className="px-2.5 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant disabled:opacity-40 font-label text-label-sm"
                    >
                      Down
                    </button>
                    {onPreviewMovie && (
                      <button
                        type="button"
                        onClick={() => onPreviewMovie(movie.slug)}
                        className="px-2.5 py-1.5 rounded bg-dark-surface-container border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm"
                      >
                        Preview
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveFeatured(movie.id)}
                      className="px-2.5 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Catalog Picker */}
      <section className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-title text-title-md text-dark-on-surface">Add Movie to Hero Slider</h3>
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter catalog by title, year, or genre..."
            className="w-full sm:w-72 rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
          />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-96 overflow-y-auto custom-scrollbar pr-1">
          {availableMovies.map((movie) => {
            const st = movie.status || (movie.isPublished === false ? 'draft' : 'published');
            return (
              <div
                key={movie.id}
                className="flex items-center justify-between gap-3 p-2.5 rounded bg-dark-surface-container-low border border-dark-outline-variant"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 aspect-[2/3] rounded overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant shrink-0">
                    <MediaImage src={movie.poster?.url || movie.backdrop?.url} alt={movie.title} className="w-full h-full object-cover" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-title text-title-sm text-dark-on-surface truncate">{movie.title}</div>
                    <div className="font-label text-label-sm text-dark-on-surface-variant truncate tabular-nums">
                      {movie.year} · IMDb {movie.imdbRating || movie.rating} · {st}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={selectedIds.length >= 5}
                  onClick={() => handleAddFeatured(movie.id)}
                  className="px-3 py-1.5 rounded bg-dark-primary text-dark-on-primary disabled:opacity-40 font-label text-label-sm shrink-0"
                >
                  + Feature
                </button>
              </div>
            );
          })}
          {availableMovies.length === 0 && (
            <div className="col-span-full py-6 text-center font-body text-body-sm text-dark-on-surface-variant">
              No additional movies match your filter.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

