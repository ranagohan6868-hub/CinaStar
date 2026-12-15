import React from 'react';
import { EpisodeItem, MovieItem, SeriesItem } from '../types/catalog';
import { MediaImage } from './MediaImage';

interface MoviePosterCardProps {
  movie: MovieItem;
  onSelect: (movieId: string) => void;
  inWatchlist?: boolean;
}

export const MoviePosterCard: React.FC<MoviePosterCardProps> = ({
  movie,
  onSelect,
  inWatchlist,
}) => {
  return (
    <button
      type="button"
      onClick={() => onSelect(movie.id)}
      className="group h-full w-full text-left flex flex-col bg-dark-surface-container rounded-md border border-dark-outline-variant overflow-hidden hover:border-dark-primary transition-colors duration-poster-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
    >
      <div className="relative aspect-[2/3] w-full bg-dark-surface-container-lowest overflow-hidden">
        <MediaImage
          src={movie.poster?.url}
          alt={`${movie.title} poster`}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-poster-hover ease-poster-hover"
          posterTitle={movie.title}
          posterYear={movie.year || 'TBD'}
          posterSubtitle={movie.genres[0] || 'Cinema'}
        />
        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-sm bg-dark-primary-container text-dark-on-primary-container font-label text-label-md">
          {movie.cardBadge}
        </span>
        <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-dark-surface-container-lowest/90 text-dark-on-surface border border-dark-outline-variant font-label text-label-md tabular-nums">
          <span
            className="material-symbols-outlined text-label-md text-accent-gold"
            style={{ fontVariationSettings: "'FILL' 1" }}
            aria-hidden="true"
          >
            star
          </span>
          {movie.rating}
        </span>
        {inWatchlist && (
          <span
            aria-label="In watchlist"
            className="absolute bottom-2 right-2 w-7 h-7 rounded-sm bg-dark-surface-container-lowest/90 text-dark-primary border border-dark-outline-variant flex items-center justify-center"
          >
            <span
              className="material-symbols-outlined text-title-md"
              style={{ fontVariationSettings: "'FILL' 1" }}
              aria-hidden="true"
            >
              bookmark
            </span>
          </span>
        )}
      </div>
      <div className="p-gutter-sm flex flex-col gap-1 flex-1 justify-between w-full">
        <h3 className="font-title text-title-md text-dark-on-surface group-hover:text-dark-primary transition-colors line-clamp-1">
          {movie.title}
        </h3>
        <div className="flex items-center justify-between gap-2 text-dark-on-surface-variant">
          <span className="font-label text-label-md tabular-nums shrink-0">{movie.year || '—'}</span>
          <span className="font-body text-body-sm truncate">{movie.genres.join(' · ')}</span>
        </div>
      </div>
    </button>
  );
};

interface SeriesPosterCardProps {
  series: SeriesItem;
  onSelect: (seriesId: string) => void;
  isFollowed?: boolean;
}

export const SeriesPosterCard: React.FC<SeriesPosterCardProps> = ({
  series,
  onSelect,
  isFollowed,
}) => {
  return (
    <button
      type="button"
      onClick={() => onSelect(series.id)}
      className="group h-full w-full text-left flex flex-col bg-dark-surface-container rounded-md border border-dark-outline-variant overflow-hidden hover:border-dark-primary transition-colors duration-poster-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
    >
      <div className="relative aspect-[2/3] w-full bg-dark-surface-container-lowest overflow-hidden">
        <MediaImage
          src={series.poster?.url}
          alt={`${series.title} poster`}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-poster-hover ease-poster-hover"
          fallbackLabel="Poster Unavailable"
        />
        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-sm bg-dark-primary-container text-dark-on-primary-container font-label text-label-md">
          {series.cardBadge}
        </span>
        <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-dark-surface-container-lowest/90 text-dark-on-surface border border-dark-outline-variant font-label text-label-md tabular-nums">
          <span
            className="material-symbols-outlined text-label-md text-accent-gold"
            style={{ fontVariationSettings: "'FILL' 1" }}
            aria-hidden="true"
          >
            star
          </span>
          {series.rating}
        </span>
        {isFollowed && (
          <span
            aria-label="Following series"
            className="absolute bottom-2 right-2 w-7 h-7 rounded-sm bg-dark-surface-container-lowest/90 text-dark-primary border border-dark-outline-variant flex items-center justify-center"
          >
            <span
              className="material-symbols-outlined text-title-md"
              style={{ fontVariationSettings: "'FILL' 1" }}
              aria-hidden="true"
            >
              bookmark
            </span>
          </span>
        )}
      </div>
      <div className="p-gutter-sm flex flex-col gap-1 flex-1 justify-between w-full">
        <h3 className="font-title text-title-md text-dark-on-surface group-hover:text-dark-primary transition-colors line-clamp-1">
          {series.title}
        </h3>
        <div className="flex items-center justify-between gap-2 text-dark-on-surface-variant">
          <span className="font-label text-label-md tabular-nums shrink-0">{series.year}</span>
          <span className="font-body text-body-sm truncate">
            {series.genres[0]} · Series
          </span>
        </div>
      </div>
    </button>
  );
};

interface EpisodeCardProps {
  episode: EpisodeItem;
  seriesTitle: string;
  subtitle?: string;
  showSynopsis?: boolean;
  onPlay: () => void;
}

export const EpisodeCard: React.FC<EpisodeCardProps> = ({
  episode,
  seriesTitle,
  subtitle,
  showSynopsis = false,
  onPlay,
}) => {
  return (
    <button
      type="button"
      onClick={onPlay}
      className="group h-full w-full text-left bg-dark-surface-container rounded-md border border-dark-outline-variant overflow-hidden hover:border-dark-primary transition-colors duration-poster-hover flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
    >
      <div className="relative aspect-video w-full bg-dark-surface-container-lowest overflow-hidden">
        <MediaImage
          src={episode.thumbnail?.url}
          alt={`${seriesTitle} ${episode.code} thumbnail`}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-poster-hover ease-poster-hover"
          fallbackLabel="Thumbnail Unavailable"
        />
        <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-sm bg-dark-surface-container-lowest/90 text-dark-primary border border-dark-outline-variant font-label text-label-md">
          {episode.code}
        </span>
        <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-sm bg-dark-surface-container-lowest/90 text-dark-on-surface border border-dark-outline-variant font-label text-label-md tabular-nums">
          {episode.duration}
        </span>
      </div>
      <div className={showSynopsis ? 'p-gutter-md flex flex-col gap-1' : 'p-gutter-sm flex flex-col gap-1'}>
        <h3 className="font-title text-title-md text-dark-on-surface group-hover:text-dark-primary transition-colors line-clamp-1">
          {showSynopsis ? `${episode.episodeNumber}. ${episode.title}` : episode.title}
        </h3>
        {showSynopsis ? (
          <p className="font-body text-body-sm text-dark-on-surface-variant line-clamp-2">
            {episode.synopsis}
          </p>
        ) : (
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            {subtitle || seriesTitle}
          </p>
        )}
      </div>
    </button>
  );
};
