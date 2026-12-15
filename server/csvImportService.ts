import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { cleanStr } from './auth';
import type { DatabaseState } from './store';
import type {
  CatalogMovie,
  CsvCanonicalField,
  CsvFailedRowEntry,
  CsvImportBatch,
  CsvPreviewRow,
} from '../src/types/platform';

export const SAMPLE_CSV_PATH = path.resolve(
  process.cwd(),
  'public',
  'assets',
  'aistudio',
  'cinamax_movieboxwatch_action_batch_01_27ba808e.csv',
);

export const CSV_CANONICAL_FIELDS: CsvCanonicalField[] = [
  'ignore',
  'record_id',
  'title',
  'slug',
  'short_description',
  'description',
  'category',
  'genre',
  'release_year',
  'country',
  'language',
  'poster_url',
  'thumbnail_url',
  'backdrop_url',
  'imdb_rating',
  'duration',
  'director',
  'cast',
  'movie_detail_url',
  'streaming_url',
  'metadata_verification',
  'poster_search',
  'tags',
  'is_premium',
  'status',
];

function slugifyCsvValue(raw: string): string {
  return (
    raw
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 120) || `movie-${Date.now()}`
  );
}

function sanitizeCsvHttpUrl(raw: unknown, maxLen = 700): string | null {
  const s = cleanStr(raw, maxLen);
  if (!s) return null;
  if (s.startsWith('/uploads/') && !s.includes('..')) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().slice(0, maxLen);
    }
  } catch {
    return null;
  }
  return null;
}

function isDirectImageUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/uploads/')) return true;
  if (/google\.[a-z.]+\/search/i.test(url)) return false;
  if (/\.(jpe?g|png|webp|avif)(\?.*)?$/i.test(url)) return true;
  if (/tmdb\.org\/t\/p\/|image\.tmdb\.org/i.test(url)) return true;
  return false;
}

function detectDelimiter(firstLine: string): ',' | ';' | '\t' {
  const candidates: Array<',' | ';' | '\t'> = [',', ';', '\t'];
  let best: ',' | ';' | '\t' = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < firstLine.length; i++) {
      const ch = firstLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === delim && !inQuotes) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

export function parseCsvText(rawText: string): {
  headers: string[];
  rows: Record<string, string>[];
  delimiter: ',' | ';' | '\t';
} {
  let text = String(rawText || '');
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const firstNewline = text.indexOf('\n');
  const firstLine = firstNewline >= 0 ? text.slice(0, firstNewline) : text;
  const delimiter = detectDelimiter(firstLine);

  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) {
        matrix.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) {
    matrix.push(row);
  }

  if (matrix.length === 0) {
    return { headers: [], rows: [], delimiter };
  }

  const rawHeaders = matrix[0].map((h, idx) => cleanStr(h, 120) || `column_${idx + 1}`);
  const seenHeaders = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = seenHeaders.get(h) || 0;
    seenHeaders.set(h, count + 1);
    return count === 0 ? h : `${h}_${count + 1}`;
  });

  const rows: Record<string, string>[] = [];
  for (let rIdx = 1; rIdx < matrix.length; rIdx++) {
    const vals = matrix[rIdx];
    const obj: Record<string, string> = {};
    for (let cIdx = 0; cIdx < headers.length; cIdx++) {
      obj[headers[cIdx]] = (vals[cIdx] ?? '').trim();
    }
    rows.push(obj);
  }

  return { headers, rows, delimiter };
}

export function autoDetectCsvColumnMapping(headers: string[]): Record<string, CsvCanonicalField> {
  const mapping: Record<string, CsvCanonicalField> = {};
  for (const header of headers) {
    const norm = header.toLowerCase().replace(/[\s-]+/g, '_').trim();
    if (norm === 'record_id' || norm === 'id' || norm === 'csv_id') mapping[header] = 'record_id';
    else if (norm === 'title' || norm === 'movie_title' || norm === 'name') mapping[header] = 'title';
    else if (norm === 'slug' || norm === 'url_slug') mapping[header] = 'slug';
    else if (norm === 'short_description' || norm === 'short_desc' || norm === 'summary')
      mapping[header] = 'short_description';
    else if (norm === 'description' || norm === 'synopsis' || norm === 'overview' || norm === 'plot')
      mapping[header] = 'description';
    else if (norm === 'category' || norm === 'categories') mapping[header] = 'category';
    else if (norm === 'genre' || norm === 'genres') mapping[header] = 'genre';
    else if (norm === 'release_year' || norm === 'year') mapping[header] = 'release_year';
    else if (norm === 'country' || norm === 'country_of_origin' || norm === 'origin') mapping[header] = 'country';
    else if (norm === 'language' || norm === 'languages' || norm === 'audio_language') mapping[header] = 'language';
    else if (norm === 'poster_url' || norm === 'poster' || norm === 'poster_image') mapping[header] = 'poster_url';
    else if (norm === 'thumbnail_url' || norm === 'thumbnail' || norm === 'thumb_url') mapping[header] = 'thumbnail_url';
    else if (norm === 'backdrop_url' || norm === 'backdrop' || norm === 'banner_url') mapping[header] = 'backdrop_url';
    else if (norm === 'imdb_rating' || norm === 'rating' || norm === 'score') mapping[header] = 'imdb_rating';
    else if (norm === 'duration' || norm === 'runtime') mapping[header] = 'duration';
    else if (norm === 'director' || norm === 'directors') mapping[header] = 'director';
    else if (norm === 'cast' || norm === 'actors' || norm === 'starring') mapping[header] = 'cast';
    else if (norm === 'movie_detail_url' || norm === 'detail_url' || norm === 'source_url')
      mapping[header] = 'movie_detail_url';
    else if (norm === 'streaming_url' || norm === 'stream_url' || norm === 'video_url' || norm === 'video_source_url')
      mapping[header] = 'streaming_url';
    else if (norm === 'metadata_verification' || norm === 'verification' || norm === 'verification_status')
      mapping[header] = 'metadata_verification';
    else if (norm.startsWith('poster_search') || norm === 'image_search') mapping[header] = 'poster_search';
    else if (norm === 'tags' || norm === 'keywords') mapping[header] = 'tags';
    else if (norm === 'is_premium' || norm === 'premium') mapping[header] = 'is_premium';
    else if (norm === 'status' || norm === 'publish_status') mapping[header] = 'status';
    else mapping[header] = 'ignore';
  }
  return mapping;
}

function splitCommaOrPipeList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,|/;]+/)
        .map((s) => cleanStr(s, 64))
        .filter(Boolean),
    ),
  );
}

function findExistingMovieMatch(
  db: DatabaseState,
  slug: string,
  title: string,
  releaseYear: string,
  movieDetailUrl: string,
): CatalogMovie | null {
  const normTitle = title.trim().toLowerCase();
  const normSlug = slug.trim().toLowerCase();
  const normDetail = movieDetailUrl.trim().toLowerCase();

  for (const m of db.movies) {
    if (m.status === 'deleted' || m.deletedAt) continue;
    if (normSlug && m.slug.toLowerCase() === normSlug) return m;
    if (normDetail && m.movieDetailUrl && m.movieDetailUrl.toLowerCase() === normDetail) return m;
    if (normTitle && m.title.trim().toLowerCase() === normTitle) {
      if (!releaseYear || !m.year || m.year === releaseYear) return m;
    }
  }
  return null;
}

export function buildCsvPreview(
  db: DatabaseState,
  csvText: string,
  overrideMapping?: Record<string, CsvCanonicalField>,
): {
  headers: string[];
  delimiter: ',' | ';' | '\t';
  mapping: Record<string, CsvCanonicalField>;
  rows: CsvPreviewRow[];
  stats: {
    totalRows: number;
    validRows: number;
    errorRows: number;
    duplicateRows: number;
    warningRows: number;
  };
} {
  const { headers, rows: rawRows, delimiter } = parseCsvText(csvText);
  const autoMap = autoDetectCsvColumnMapping(headers);
  const mapping: Record<string, CsvCanonicalField> = { ...autoMap };
  if (overrideMapping) {
    for (const h of headers) {
      const candidate = overrideMapping[h];
      if (candidate && CSV_CANONICAL_FIELDS.includes(candidate)) {
        mapping[h] = candidate;
      }
    }
  }

  const seenBatchSlugs = new Set<string>();
  const previewRows: CsvPreviewRow[] = rawRows.map((raw, idx) => {
    const collected: Record<string, string[]> = {};
    for (const h of headers) {
      const target = mapping[h] || 'ignore';
      if (target === 'ignore') continue;
      const val = (raw[h] || '').trim();
      if (!val) continue;
      if (!collected[target]) collected[target] = [];
      collected[target].push(val);
    }

    const first = (field: CsvCanonicalField): string => (collected[field]?.[0] || '').trim();
    const title = cleanStr(first('title'), 180);
    const rawSlug = cleanStr(first('slug'), 140);
    const slug = title ? slugifyCsvValue(rawSlug || title) : '';
    const shortDescription = cleanStr(first('short_description'), 500);
    const description = cleanStr(first('description') || shortDescription, 4000);
    const categoryRaw = (collected.category || []).join(', ');
    const genreRaw = (collected.genre || []).join(', ');
    const categories = splitCommaOrPipeList(categoryRaw);
    const genres = Array.from(new Set([...splitCommaOrPipeList(genreRaw), ...categories]));

    const rawYear = cleanStr(first('release_year'), 16);
    const releaseYear = /^\d{4}$/.test(rawYear) ? rawYear : '';
    const country = cleanStr(first('country'), 120);
    const language = cleanStr(first('language') || 'English', 120);
    const rawPoster = sanitizeCsvHttpUrl(first('poster_url')) || '';
    const posterUrl = isDirectImageUrl(rawPoster) ? rawPoster : '';
    const rawThumb = sanitizeCsvHttpUrl(first('thumbnail_url')) || '';
    const thumbnailUrl = isDirectImageUrl(rawThumb) ? rawThumb : '';
    const rawBackdrop = sanitizeCsvHttpUrl(first('backdrop_url')) || '';
    const backdropUrl = isDirectImageUrl(rawBackdrop) ? rawBackdrop : '';
    const imdbNum = Number(first('imdb_rating'));
    const imdbRating = Number.isFinite(imdbNum) && imdbNum > 0 && imdbNum <= 10 ? imdbNum.toFixed(1) : '7.8';
    const duration = cleanStr(first('duration') || '1h 55m', 32);
    const director = cleanStr(first('director'), 140);
    const cast = cleanStr(first('cast'), 400);
    const movieDetailUrl = sanitizeCsvHttpUrl(first('movie_detail_url')) || '';
    const streamingUrl = sanitizeCsvHttpUrl(first('streaming_url')) || '';
    const metadataVerification = cleanStr(first('metadata_verification'), 240);
    const posterSearchLinks = Array.from(
      new Set(
        (collected.poster_search || [])
          .map((u) => sanitizeCsvHttpUrl(u))
          .filter((u): u is string => Boolean(u)),
      ),
    );
    const tags = splitCommaOrPipeList((collected.tags || []).join(', '));
    const isPremiumRaw = first('is_premium').toLowerCase();
    const isPremium = ['1', 'true', 'yes', 'premium'].includes(isPremiumRaw);

    const errors: string[] = [];
    const warnings: string[] = [];
    const missingFields: string[] = [];

    if (!title) {
      errors.push('Missing required movie title');
      missingFields.push('title');
    }
    if (rawYear && !releaseYear) {
      warnings.push(`Invalid release_year "${rawYear}" — ignored`);
      missingFields.push('release_year');
    } else if (!releaseYear) {
      warnings.push('Release year missing');
      missingFields.push('release_year');
    }
    if (!country) {
      warnings.push('Country missing');
      missingFields.push('country');
    }
    if (!shortDescription && !description) {
      warnings.push('Description missing');
      missingFields.push('description');
    }
    if (!posterUrl) {
      missingFields.push('poster_url');
      if (posterSearchLinks.length > 0) {
        warnings.push('No direct poster image URL — poster search links saved for admin review');
      }
    }
    if (metadataVerification && /not verified/i.test(metadataVerification)) {
      warnings.push(metadataVerification);
    }

    if (slug && seenBatchSlugs.has(slug)) {
      warnings.push('Duplicate slug inside this CSV file');
    }
    if (slug) seenBatchSlugs.add(slug);

    const matched = title ? findExistingMovieMatch(db, slug, title, releaseYear, movieDetailUrl) : null;

    return {
      rowIndex: idx + 1,
      raw,
      normalized: {
        recordId: cleanStr(first('record_id'), 64),
        title,
        slug,
        shortDescription: shortDescription || (title ? `${title}${releaseYear ? ` (${releaseYear})` : ''}` : ''),
        description:
          description ||
          shortDescription ||
          (title ? `${title} — curated catalog listing on CinaStar.` : ''),
        categories,
        genres: genres.length > 0 ? genres : ['Action'],
        releaseYear,
        country,
        language,
        posterUrl,
        thumbnailUrl,
        backdropUrl,
        imdbRating,
        duration,
        director,
        cast,
        movieDetailUrl,
        streamingUrl,
        metadataVerification,
        posterSearchLinks,
        tags,
        isPremium,
      },
      missingFields,
      warnings,
      errors,
      isValid: errors.length === 0,
      duplicateOfId: matched?.id || null,
      duplicateOfTitle: matched?.title || null,
      duplicateManuallyEdited: Boolean(matched?.manuallyEdited),
    };
  });

  return {
    headers,
    delimiter,
    mapping,
    rows: previewRows,
    stats: {
      totalRows: previewRows.length,
      validRows: previewRows.filter((r) => r.isValid).length,
      errorRows: previewRows.filter((r) => !r.isValid).length,
      duplicateRows: previewRows.filter((r) => Boolean(r.duplicateOfId)).length,
      warningRows: previewRows.filter((r) => r.warnings.length > 0).length,
    },
  };
}

function ensureCategoryAndGenresExist(db: DatabaseState, categories: string[], genres: string[]): {
  primaryCategorySlug: string;
  primaryCategoryName: string;
} {
  let primaryCategorySlug = 'movies';
  let primaryCategoryName = 'Movies';

  if (categories.length > 0) {
    const primary = categories[0];
    const slug = slugifyCsvValue(primary);
    let existingCat = db.categories.find(
      (c) => c.slug.toLowerCase() === slug || c.name.toLowerCase() === primary.toLowerCase(),
    );
    if (!existingCat) {
      existingCat = {
        id: db.nextIds.category++,
        slug,
        name: primary,
        description: `${primary} movies & curated releases`,
        displayOrder: db.categories.length + 1,
      };
      db.categories.push(existingCat);
    }
    primaryCategorySlug = existingCat.slug;
    primaryCategoryName = existingCat.name;
  }

  for (const gName of genres) {
    const gSlug = slugifyCsvValue(gName);
    if (!db.genres.some((g) => g.slug === gSlug || g.name.toLowerCase() === gName.toLowerCase())) {
      db.genres.push({
        id: db.nextIds.genre++,
        slug: gSlug,
        name: gName,
      });
    }
  }

  return { primaryCategorySlug, primaryCategoryName };
}

function toImportedImageAsset(url: string, label: string, dimensions = '800x1200') {
  return {
    url,
    fileName: path.basename(url.split('?')[0] || 'poster.jpg').slice(0, 120) || 'poster.jpg',
    dimensions,
    sizeLabel: 'External CDN',
    alt: label,
  };
}

export function executeCsvImport(
  db: DatabaseState,
  options: {
    csvText: string;
    fileName: string;
    mapping?: Record<string, CsvCanonicalField>;
    selectedRowIndices?: number[];
    duplicateMode: 'skip' | 'update_unmodified' | 'overwrite_all';
    targetStatus: 'published' | 'draft';
    actorEmail: string;
  },
): {
  batch: CsvImportBatch;
  importedMovies: CatalogMovie[];
} {
  const preview = buildCsvPreview(db, options.csvText, options.mapping);
  const selectedSet =
    Array.isArray(options.selectedRowIndices) && options.selectedRowIndices.length > 0
      ? new Set(options.selectedRowIndices)
      : null;

  const targetRows = selectedSet
    ? preview.rows.filter((r) => selectedSet.has(r.rowIndex))
    : preview.rows;

  const now = new Date().toISOString();
  let importedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const failedRows: CsvFailedRowEntry[] = [];
  const importedMovieIds: string[] = [];
  const touchedMovies: CatalogMovie[] = [];

  for (const row of targetRows) {
    if (!row.isValid) {
      failedRows.push({
        rowIndex: row.rowIndex,
        title: row.normalized.title || `(Row ${row.rowIndex})`,
        reason: row.errors.join('; ') || 'Validation failed',
      });
      continue;
    }

    const n = row.normalized;
    const { primaryCategorySlug, primaryCategoryName } = ensureCategoryAndGenresExist(
      db,
      n.categories,
      n.genres,
    );

    const existing = findExistingMovieMatch(db, n.slug, n.title, n.releaseYear, n.movieDetailUrl);
    if (existing) {
      if (options.duplicateMode === 'skip') {
        skippedCount += 1;
        continue;
      }
      if (options.duplicateMode === 'update_unmodified' && existing.manuallyEdited) {
        skippedCount += 1;
        failedRows.push({
          rowIndex: row.rowIndex,
          title: n.title,
          reason: 'Protected: manually edited by admin (duplicate mode set to protect manual edits)',
        });
        continue;
      }

      existing.shortDescription = n.shortDescription || existing.shortDescription;
      existing.synopsis = n.description || existing.synopsis;
      existing.year = n.releaseYear || existing.year;
      existing.countryOfOrigin = n.country || existing.countryOfOrigin;
      existing.languages = n.language || existing.languages;
      existing.movieLanguage = n.language || existing.movieLanguage;
      existing.categorySlug = primaryCategorySlug || existing.categorySlug;
      existing.categoryName = primaryCategoryName || existing.categoryName;
      existing.genres = n.genres.length > 0 ? n.genres : existing.genres;
      existing.tags = Array.from(new Set([...(existing.tags || []), ...n.tags, ...n.genres])).slice(0, 12);
      existing.movieDetailUrl = n.movieDetailUrl || existing.movieDetailUrl || null;
      existing.metadataVerification = n.metadataVerification || existing.metadataVerification || null;
      existing.posterSearchLinks =
        n.posterSearchLinks.length > 0 ? n.posterSearchLinks : existing.posterSearchLinks || [];
      if (n.posterUrl && !existing.poster) {
        existing.poster = toImportedImageAsset(n.posterUrl, `${n.title} poster`, '800x1200');
      }
      if (n.thumbnailUrl && !existing.thumbnail) {
        existing.thumbnail = toImportedImageAsset(n.thumbnailUrl, `${n.title} thumbnail`, '640x360');
      }
      if (n.backdropUrl && !existing.backdrop) {
        existing.backdrop = toImportedImageAsset(n.backdropUrl, `${n.title} backdrop`, '1920x1080');
      }
      if (n.streamingUrl && (!existing.videoSources || existing.videoSources.length === 0)) {
        existing.videoSourceUrl = n.streamingUrl;
        existing.videoSources = [
          {
            id: `src-csv-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            resolution: '1080p',
            sourceType: 'url',
            sourceCategory: n.streamingUrl.includes('.m3u8')
              ? 'hls'
              : n.streamingUrl.includes('.mpd')
                ? 'dash'
                : 'mp4',
            sourceLabel: '1080p CSV Stream',
            providerName: 'Imported Source',
            streamUrl: n.streamingUrl,
            downloadUrl: n.streamingUrl,
            externalUrl: n.streamingUrl,
            videoFormat: n.streamingUrl.includes('.m3u8') ? 'm3u8' : n.streamingUrl.includes('.mpd') ? 'mpd' : 'mp4',
            language: n.language || 'English',
            audioQuality: 'AAC 2.0',
            status: 'active',
            watchEnabled: true,
            downloadEnabled: true,
            isDefault: true,
            priority: 10,
            fileSizeBytes: 0,
            fileSizeLabel: 'Stream',
            uploadedAt: now,
          },
        ];
      }
      existing.updatedAt = now;
      if (options.duplicateMode === 'overwrite_all') {
        existing.manuallyEdited = false;
      }
      updatedCount += 1;
      importedMovieIds.push(existing.id);
      touchedMovies.push(existing);
      continue;
    }

    let finalSlug = n.slug || slugifyCsvValue(n.title);
    if (db.movies.some((m) => m.slug === finalSlug || m.id === finalSlug)) {
      finalSlug = `${finalSlug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const castMembers = n.cast
      ? n.cast
          .split(/[,|;]/)
          .map((actor) => cleanStr(actor, 120))
          .filter(Boolean)
          .slice(0, 12)
          .map((actorName) => ({ actorName, roleType: 'cast' as const }))
      : [];

    const newMovie: CatalogMovie = {
      id: finalSlug,
      dbId: db.movies.reduce((mx, m) => Math.max(mx, m.dbId || 0), 0) + 1,
      code: `#MV-${1043 + db.movies.length}`,
      slug: finalSlug,
      title: n.title,
      originalTitle: n.title,
      shortDescription: n.shortDescription,
      year: n.releaseYear,
      releaseDate: n.releaseYear ? `${n.releaseYear}-01-01` : '',
      duration: n.duration,
      runtimeMinutes: 115,
      ageRating: 'UA 16+',
      languages: n.language,
      movieLanguage: n.language,
      subtitleLanguages: 'English',
      countryOfOrigin: n.country,
      productionCompany: 'CinaStar Partner Catalog',
      categorySlug: primaryCategorySlug,
      categoryName: primaryCategoryName,
      director: n.director,
      cast: castMembers,
      tags: Array.from(new Set([...n.tags, ...n.genres, ...(n.releaseYear ? [n.releaseYear] : [])])).slice(0, 12),
      rating: n.imdbRating,
      imdbRating: n.imdbRating,
      tmdbId: '',
      qualityTier: '1080p HD · Dolby',
      cardBadge: n.isPremium ? 'Premium' : 'HD',
      genres: n.genres,
      synopsis: n.description,
      featured: false,
      isTrending: importedCount < 4,
      isRecommended: true,
      isLatestRelease: true,
      isPremium: n.isPremium,
      isPublished: options.targetStatus === 'published',
      downloadsEnabled: true,
      trailerUrl: null,
      seoTitle: `${n.title}${n.releaseYear ? ` (${n.releaseYear})` : ''} — Stream on CinaStar`,
      seoDescription: n.shortDescription.slice(0, 160),
      seoKeywords: [n.title, ...n.genres, n.country, 'CinaStar'].filter(Boolean).join(', '),
      status: options.targetStatus,
      scheduledAt: null,
      poster: n.posterUrl ? toImportedImageAsset(n.posterUrl, `${n.title} poster`, '800x1200') : null,
      backdrop: n.backdropUrl ? toImportedImageAsset(n.backdropUrl, `${n.title} backdrop`, '1920x1080') : null,
      thumbnail: n.thumbnailUrl ? toImportedImageAsset(n.thumbnailUrl, `${n.title} thumbnail`, '640x360') : null,
      gallery: [],
      screenshots: [],
      videoSourceUrl: n.streamingUrl || '',
      subtitleUrl: '',
      defaultQuality: 'auto',
      videoSources: n.streamingUrl
        ? [
            {
              id: `src-csv-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
              resolution: '1080p',
              sourceType: 'url',
              sourceCategory: n.streamingUrl.includes('.m3u8')
                ? 'hls'
                : n.streamingUrl.includes('.mpd')
                  ? 'dash'
                  : 'mp4',
              sourceLabel: '1080p CSV Stream',
              providerName: 'Imported Source',
              streamUrl: n.streamingUrl,
              downloadUrl: n.streamingUrl,
              externalUrl: n.streamingUrl,
              videoFormat: n.streamingUrl.includes('.m3u8') ? 'm3u8' : n.streamingUrl.includes('.mpd') ? 'mpd' : 'mp4',
              language: n.language || 'English',
              audioQuality: 'AAC 2.0',
              status: 'active',
              watchEnabled: true,
              downloadEnabled: true,
              isDefault: true,
              priority: 10,
              fileSizeBytes: 0,
              fileSizeLabel: 'Stream',
              uploadedAt: now,
            },
          ]
        : [],
      subtitles: [],
      viewCount: 0,
      watchSecondsTotal: 0,
      downloadCount: 0,
      importSource: 'csv',
      manuallyEdited: false,
      csvRecordId: n.recordId || null,
      movieDetailUrl: n.movieDetailUrl || null,
      metadataVerification: n.metadataVerification || null,
      posterSearchLinks: n.posterSearchLinks,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    db.movies.unshift(newMovie);
    importedCount += 1;
    importedMovieIds.push(newMovie.id);
    touchedMovies.push(newMovie);
  }

  const batch: CsvImportBatch = {
    id: `csv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    fileName: cleanStr(options.fileName || 'import.csv', 160),
    delimiter: preview.delimiter === '\t' ? 'TAB' : preview.delimiter,
    totalRows: targetRows.length,
    importedCount,
    updatedCount,
    skippedCount,
    failedCount: failedRows.length,
    duplicateMode: options.duplicateMode,
    targetStatus: options.targetStatus,
    failedRows,
    importedMovieIds,
    importedByEmail: options.actorEmail,
    createdAt: now,
  };

  db.csvImportBatches.unshift(batch);
  if (db.csvImportBatches.length > 50) {
    db.csvImportBatches.length = 50;
  }

  return { batch, importedMovies: touchedMovies };
}

function escapeCsvCellForExport(val: string): string {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildFailedRowsCsvReport(batch: CsvImportBatch): string {
  const header = ['Row Index', 'Movie Title', 'Reason', 'Batch ID', 'File Name', 'Imported At'].join(',');
  const lines = batch.failedRows.map((entry) =>
    [
      escapeCsvCellForExport(String(entry.rowIndex)),
      escapeCsvCellForExport(entry.title),
      escapeCsvCellForExport(entry.reason),
      escapeCsvCellForExport(batch.id),
      escapeCsvCellForExport(batch.fileName),
      escapeCsvCellForExport(batch.createdAt),
    ].join(','),
  );
  return [header, ...lines].join('\r\n');
}

export function readSampleActionBatchCsv(): string | null {
  try {
    if (fs.existsSync(SAMPLE_CSV_PATH)) {
      return fs.readFileSync(SAMPLE_CSV_PATH, 'utf8');
    }
  } catch {
    return null;
  }
  return null;
}
