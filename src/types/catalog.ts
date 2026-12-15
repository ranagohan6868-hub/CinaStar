export interface MediaAsset {
  url: string;
  fileName: string;
  dimensions: string;
  sizeLabel: string;
  width?: number;
  height?: number;
  mimeType?: string;
}

export interface GalleryStill {
  id: string;
  title: string;
  fileName: string;
  resolution: string;
  sizeLabel: string;
  dimensions: string;
  url: string;
  alt: string;
  caption?: string;
  displayOrder?: number;
  mimeType?: string;
}

export interface CastMember {
  id?: string;
  actorName: string;
  characterName?: string;
  roleType?: 'cast' | 'director' | 'writer' | 'producer';
}

export interface MovieItem {
  id: string;
  code: string;
  slug: string;
  title: string;
  year: string;
  duration: string;
  languages: string;
  rating: string;
  qualityTier: string;
  cardBadge: string;
  genres: string[];
  synopsis: string;
  featured: boolean;
  featuredOrder?: number | null;
  poster: MediaAsset | null;
  backdrop: MediaAsset | null;
  thumbnail: MediaAsset | null;
  gallery: GalleryStill[];
}

export interface EpisodeItem {
  id: string;
  code: string;
  episodeNumber: number;
  title: string;
  duration: string;
  synopsis: string;
  thumbnail: MediaAsset | null;
  releaseDate?: string;
  isPremium?: boolean;
  isPublished?: boolean;
  downloadsEnabled?: boolean;
  videoSourceUrl?: string | null;
  subtitleUrl?: string | null;
  videoSources?: import('./platform').VideoSourceItem[];
  subtitles?: import('./platform').SubtitleTrackItem[];
  resolutionAccess?: Record<string, import('./platform').ResolutionAccessRule>;
  viewCount?: number;
  downloadCount?: number;
}

export interface SeasonItem {
  id: string;
  seasonNumber: number;
  label: string;
  spotlightKicker: string;
  spotlightTitle: string;
  spotlightDescription: string;
  promoBanner: MediaAsset | null;
  episodes: EpisodeItem[];
}

export interface SeriesItem {
  id: string;
  code: string;
  slug: string;
  title: string;
  year: string;
  rating: string;
  qualityTier: string;
  cardBadge: string;
  genres: string[];
  synopsis: string;
  totalSeasonsLabel: string;
  poster: MediaAsset | null;
  backdrop: MediaAsset | null;
  seasons: SeasonItem[];
}

export interface TeamUser {
  id: string;
  name: string;
  email: string;
  role: 'Catalog Admin' | 'Media Editor' | 'Reviewer';
  lastActive: string;
  uploadsCount: number;
}

export interface SeoSettings {
  siteTitle: string;
  metaDescription: string;
  defaultQualityTier: string;
  webpQuality: number;
}

export type PublicNavTab = 'home' | 'movies' | 'series' | 'categories';

export type SessionRole = 'user' | 'admin';

export type UserSection =
  | 'overview'
  | 'wallet'
  | 'subscriptions'
  | 'watchlist'
  | 'history'
  | 'notifications'
  | 'requests'
  | 'preferences'
  | 'access';

export interface WatchHistoryEntry {
  id: string;
  targetType: 'movie' | 'series';
  targetId: string;
  episodeCode?: string;
  title: string;
  subtitle: string;
  posterUrl?: string | null;
  quality: string;
  progressPercent: number;
  progressSeconds?: number;
  durationSeconds?: number;
  completed?: boolean;
  watchedAt: string;
}

export interface UserPreferences {
  displayName: string;
  email: string;
  preferredQuality: '4K UHD' | '1080p FHD' | '720p HD';
  subtitlesDefault: boolean;
  autoplayNext: boolean;
  preferredAudio: 'Original' | 'Hindi' | 'English';
}

export interface TitleRequest {
  id: string;
  title: string;
  category: 'Movie' | 'Web Series';
  notes: string;
  requestedBy: string;
  createdAt: string;
  status: 'Pending Review' | 'Approved';
}

export type AppRoute =
  | { type: 'public-home' }
  | { type: 'public-movies' }
  | { type: 'public-series-list' }
  | { type: 'public-categories'; category?: string }
  | { type: 'movie-detail'; movieId: string }
  | { type: 'series-detail'; seriesId: string }
  | {
      type: 'watch';
      movieId: string;
      targetType?: 'movie' | 'series';
      episodeCode?: string;
      resolution?: import('./platform').VideoResolution;
    }
  | {
      type: 'download';
      movieId: string;
      targetType?: 'movie' | 'series';
      episodeCode?: string;
    }
  | { type: 'legal'; page: 'about' | 'contact' | 'privacy' | 'terms' | 'cookies' | 'dmca' }
  | { type: 'android-app' }
  | { type: 'login' }
  | { type: 'not-found' }
  | { type: 'user'; section: UserSection }
  | { type: 'admin'; section: AdminSection };

export type AdminSection =
  | 'overview'
  | 'super-admin-center'
  | 'notification-center'
  | 'users'
  | 'deposits'
  | 'withdrawals'
  | 'currencies-payments'
  | 'plans'
  | 'offers-all'
  | 'offers-create'
  | 'offers-scheduled'
  | 'offers-active'
  | 'offers-expired'
  | 'coupons'
  | 'subscriptions-manager'
  | 'payment-transactions'
  | 'subscription-history'
  | 'movies-all'
  | 'movies-add'
  | 'movies-featured'
  | 'movies-csv'
  | 'movies-categories'
  | 'movies-images'
  | 'catalog-upload'
  | 'series-episodes'
  | 'downloads-access'
  | 'storage'
  | 'trash'
  | 'gallery-manager'
  | 'android-app'
  | 'cms'
  | 'announcements'
  | 'popups'
  | 'disclaimer'
  | 'custom-css'
  | 'tickets'
  | 'support-chat'
  | 'seo'
  | 'analytics-integrations'
  | 'security'
  | 'maintenance-updates';

export interface ActiveUploadProgress {
  id: string;
  fileName: string;
  progress: number;
  sizeLabel: string;
  queueNumber: number;
}
