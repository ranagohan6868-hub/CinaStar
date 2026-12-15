import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, CsvPreviewPayload } from '../api/client';
import {
  CatalogMovie,
  CsvCanonicalField,
  CsvImportBatch,
} from '../types/platform';

interface AdminCsvImportViewProps {
  onImported: (allMovies: CatalogMovie[]) => Promise<void> | void;
  onEditMovie?: (movieId: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const CANONICAL_FIELD_OPTIONS: Array<{ value: CsvCanonicalField; label: string }> = [
  { value: 'ignore', label: 'Ignore Column' },
  { value: 'title', label: 'Title (Required)' },
  { value: 'record_id', label: 'CSV Record ID' },
  { value: 'slug', label: 'Slug' },
  { value: 'short_description', label: 'Short Description' },
  { value: 'description', label: 'Full Synopsis / Description' },
  { value: 'category', label: 'Category' },
  { value: 'genre', label: 'Genre(s)' },
  { value: 'release_year', label: 'Release Year' },
  { value: 'country', label: 'Country' },
  { value: 'language', label: 'Language' },
  { value: 'poster_url', label: 'Poster Image URL' },
  { value: 'thumbnail_url', label: 'Thumbnail URL' },
  { value: 'backdrop_url', label: 'Backdrop URL' },
  { value: 'imdb_rating', label: 'IMDb Rating' },
  { value: 'duration', label: 'Duration / Runtime' },
  { value: 'director', label: 'Director' },
  { value: 'cast', label: 'Cast' },
  { value: 'movie_detail_url', label: 'Reference Detail URL' },
  { value: 'streaming_url', label: 'Streaming / Video URL' },
  { value: 'metadata_verification', label: 'Verification Note' },
  { value: 'poster_search', label: 'Poster Search Reference URL' },
  { value: 'tags', label: 'Tags' },
  { value: 'is_premium', label: 'Premium Flag' },
  { value: 'status', label: 'Publish Status' },
];

export const AdminCsvImportView: React.FC<AdminCsvImportViewProps> = ({
  onImported,
  onEditMovie,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [fileName, setFileName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState<CsvPreviewPayload | null>(null);
  const [mapping, setMapping] = useState<Record<string, CsvCanonicalField>>({});
  const [selectedRows, setSelectedRows] = useState<number[]>([]);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update_unmodified' | 'overwrite_all'>(
    'update_unmodified',
  );
  const [targetStatus, setTargetStatus] = useState<'published' | 'draft'>('published');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [lastBatch, setLastBatch] = useState<CsvImportBatch | null>(null);
  const [history, setHistory] = useState<CsvImportBatch[]>([]);
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api.adminGetCsvHistory();
      setHistory(res.batches || []);
    } catch {
      // ignore non-critical load error
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const applyPreview = (nextPreview: CsvPreviewPayload) => {
    setPreview(nextPreview);
    setMapping(nextPreview.mapping || {});
    const validIndices = nextPreview.rows.filter((r) => r.isValid).map((r) => r.rowIndex);
    setSelectedRows(validIndices);
  };

  const handleFileText = async (name: string, text: string) => {
    if (!text.trim()) {
      onToast('The selected CSV file appears to be empty.', true);
      return;
    }
    setLoadingPreview(true);
    setLastBatch(null);
    try {
      const res = await api.adminPreviewCsv(text);
      setFileName(name);
      setCsvText(text);
      applyPreview(res.preview);
      onToast(`Parsed ${res.preview.stats.totalRows} rows from "${name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to parse CSV file.', true);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && file.type && !file.type.includes('csv') && !file.type.includes('text')) {
      onToast('Please upload a valid .csv spreadsheet file.', true);
      return;
    }
    const text = await file.text();
    await handleFileText(file.name, text);
  };

  const handleLoadSampleBatch = async () => {
    setLoadingPreview(true);
    setLastBatch(null);
    try {
      const res = await api.adminLoadSampleCsv();
      setFileName(res.fileName);
      setCsvText(res.csvText);
      applyPreview(res.preview);
      onToast(`Loaded sample batch "${res.fileName}" (${res.preview.stats.totalRows} Action movies).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load sample CSV batch.', true);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleRePreviewMapping = async () => {
    if (!csvText) return;
    setLoadingPreview(true);
    try {
      const res = await api.adminPreviewCsv(csvText, mapping);
      applyPreview(res.preview);
      onToast('Updated preview using custom column mapping.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Mapping preview failed.', true);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleToggleRow = (rowIndex: number) => {
    setSelectedRows((prev) =>
      prev.includes(rowIndex) ? prev.filter((id) => id !== rowIndex) : [...prev, rowIndex],
    );
  };

  const handleRunImport = async () => {
    if (!csvText || !preview) return;
    if (selectedRows.length === 0) {
      onToast('Select at least one valid row before running import.', true);
      return;
    }
    setImporting(true);
    try {
      const res = await api.adminImportCsv({
        csvText,
        fileName: fileName || 'cinastar-import.csv',
        mapping,
        selectedRowIndices: selectedRows,
        duplicateMode,
        targetStatus,
      });
      setLastBatch(res.batch);
      await onImported(res.allMovies);
      await loadHistory();
      // Refresh preview duplicate indicators so admin sees live updated status
      const refreshed = await api.adminPreviewCsv(csvText, mapping);
      applyPreview(refreshed.preview);
      onToast(
        `CSV import complete: ${res.batch.importedCount} created, ${res.batch.updatedCount} updated, ${res.batch.skippedCount} skipped.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'CSV import failed.', true);
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadErrorsCsv = async (batchId: string) => {
    try {
      const resp = await fetch(`/api/admin/csv/history/${encodeURIComponent(batchId)}/errors.csv`, {
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      if (!resp.ok) throw new Error(`Download failed (${resp.status})`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cinastar-csv-errors-${batchId}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('CSV error report downloaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to download error CSV.', true);
    }
  };

  const validRowCount = preview ? preview.rows.filter((r) => r.isValid).length : 0;

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Dropzone & Sample Loader */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const dropped = e.dataTransfer.files?.[0];
          void handleFilePicked(dropped);
        }}
        className={`rounded-xl border-2 border-dashed p-6 sm:p-8 flex flex-col items-center text-center gap-4 transition-colors ${
          dragOver
            ? 'border-dark-primary bg-dark-primary/10'
            : 'border-dark-outline-variant bg-dark-surface-container'
        }`}
      >
        <div className="w-12 h-12 rounded-full bg-dark-primary/15 text-dark-primary flex items-center justify-center">
          <span className="material-symbols-outlined text-headline-md" aria-hidden="true">
            upload_file
          </span>
        </div>

        <div className="flex flex-col gap-1 max-w-xl">
          <h2 className="font-title text-title-lg text-dark-on-surface">
            Automatic CSV Movie Importer
          </h2>
          <p className="font-body text-body-sm text-dark-on-surface-variant">
            Drop any UTF-8 CSV movie feed here (comma, semicolon, or tab delimited). Missing genres/categories are
            automatically provisioned, duplicate entries respect manual edits, and incomplete rows flag clear warnings.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={loadingPreview}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[42px] px-5 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md hover:brightness-105 disabled:opacity-60 whitespace-nowrap"
          >
            {loadingPreview ? 'Parsing CSV...' : 'Choose .CSV File'}
          </button>
          <button
            type="button"
            disabled={loadingPreview}
            onClick={handleLoadSampleBatch}
            className="min-h-[42px] px-4 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant hover:border-dark-primary font-label text-label-md text-dark-on-surface whitespace-nowrap"
          >
            Load Action Batch CSV (20 Movies)
          </button>
          {preview && (
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setCsvText('');
                setFileName('');
                setSelectedRows([]);
                setLastBatch(null);
              }}
              className="min-h-[42px] px-3.5 py-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant text-label-sm font-label text-dark-on-surface-variant hover:text-dark-on-surface"
            >
              Clear
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              void handleFilePicked(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Import Result Banner */}
      {lastBatch && (
        <div className="rounded-lg border border-dark-primary/40 bg-dark-primary/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-md text-dark-primary">
              Import Batch Completed · {lastBatch.fileName}
            </span>
            <span className="font-body text-body-sm text-dark-on-surface">
              Created {lastBatch.importedCount} · Updated {lastBatch.updatedCount} · Skipped {lastBatch.skippedCount} ·
              Failed {lastBatch.failedCount} (Total processed: {lastBatch.totalRows})
            </span>
          </div>
          {lastBatch.failedCount > 0 && (
            <button
              type="button"
              onClick={() => handleDownloadErrorsCsv(lastBatch.id)}
              className="px-3 py-1.5 rounded bg-dark-error-container text-dark-on-error-container font-label text-label-sm"
            >
              Download Failed Rows CSV
            </button>
          )}
        </div>
      )}

      {/* Preview & Column Mapping */}
      {preview && (
        <div className="flex flex-col gap-gutter-md">
          {/* Stats Summary Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
              <div className="font-label text-label-sm text-dark-on-surface-variant">File</div>
              <div className="font-title text-title-sm truncate" title={fileName}>
                {fileName || 'Uploaded CSV'}
              </div>
              <div className="text-label-sm text-dark-primary">
                Delimiter: {preview.delimiter === '\t' ? 'TAB' : `"${preview.delimiter}"`}
              </div>
            </div>
            <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
              <div className="font-label text-label-sm text-dark-on-surface-variant">Valid Rows</div>
              <div className="font-display text-headline-sm tabular-nums text-emerald-400">
                {preview.stats.validRows} / {preview.stats.totalRows}
              </div>
            </div>
            <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
              <div className="font-label text-label-sm text-dark-on-surface-variant">Warnings</div>
              <div className="font-display text-headline-sm tabular-nums text-dark-primary">
                {preview.stats.warningRows}
              </div>
            </div>
            <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
              <div className="font-label text-label-sm text-dark-on-surface-variant">Duplicates</div>
              <div className="font-display text-headline-sm tabular-nums text-sky-400">
                {preview.stats.duplicateRows}
              </div>
            </div>
            <div className="bg-dark-surface-container rounded-md border border-dark-outline-variant p-3">
              <div className="font-label text-label-sm text-dark-on-surface-variant">Errors</div>
              <div className="font-display text-headline-sm tabular-nums text-rose-400">
                {preview.stats.errorRows}
              </div>
            </div>
          </div>

          {/* Column Mapping */}
          <details className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-4">
            <summary className="cursor-pointer font-title text-title-md text-dark-on-surface flex items-center justify-between">
              <span>Column Mapping ({preview.headers.length} columns auto-detected)</span>
              <span className="font-label text-label-sm text-dark-primary">Click to customize</span>
            </summary>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {preview.headers.map((header) => (
                <label
                  key={header}
                  className="flex flex-col gap-1 bg-dark-surface-container-lowest rounded border border-dark-outline-variant p-2.5"
                >
                  <span className="font-mono text-label-sm text-dark-on-surface-variant truncate" title={header}>
                    CSV: {header}
                  </span>
                  <select
                    value={mapping[header] || 'ignore'}
                    onChange={(e) =>
                      setMapping((prev) => ({
                        ...prev,
                        [header]: e.target.value as CsvCanonicalField,
                      }))
                    }
                    className="rounded bg-dark-surface-container border border-dark-outline-variant px-2 py-1.5 text-body-sm"
                  >
                    {CANONICAL_FIELD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={handleRePreviewMapping}
                disabled={loadingPreview}
                className="px-4 py-2 rounded bg-dark-surface-container-high border border-dark-outline-variant hover:border-dark-primary font-label text-label-sm"
              >
                Re-Preview With Updated Mapping
              </button>
            </div>
          </details>

          {/* Import Policy & Trigger Controls */}
          <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-4 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Duplicate Strategy</span>
                <select
                  value={duplicateMode}
                  onChange={(e) =>
                    setDuplicateMode(e.target.value as 'skip' | 'update_unmodified' | 'overwrite_all')
                  }
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                >
                  <option value="update_unmodified">Update Unmodified (Protect Manual Edits)</option>
                  <option value="skip">Skip Existing Duplicates</option>
                  <option value="overwrite_all">Overwrite All Matching Movies</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Publish Mode</span>
                <select
                  value={targetStatus}
                  onChange={(e) => setTargetStatus(e.target.value as 'published' | 'draft')}
                  className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-sm"
                >
                  <option value="published">Publish Immediately to Storefront</option>
                  <option value="draft">Save as Draft for Admin Review</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedRows(preview.rows.filter((r) => r.isValid).map((r) => r.rowIndex))}
                className="px-3 py-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm hover:border-dark-primary"
              >
                Select Valid ({validRowCount})
              </button>
              <button
                type="button"
                onClick={() => setSelectedRows([])}
                className="px-3 py-2 rounded bg-dark-surface-container-lowest border border-dark-outline-variant font-label text-label-sm"
              >
                Deselect All
              </button>
              <button
                type="button"
                disabled={importing || selectedRows.length === 0}
                onClick={handleRunImport}
                className="min-h-[42px] px-5 py-2 rounded bg-dark-primary text-dark-on-primary font-label text-label-md hover:brightness-105 disabled:opacity-50 whitespace-nowrap"
              >
                {importing ? 'Importing Movies...' : `Import ${selectedRows.length} Selected Movies`}
              </button>
            </div>
          </div>

          {/* Preview Rows Table */}
          <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-body-sm">
                <thead>
                  <tr className="border-b border-dark-outline-variant bg-dark-surface-container-low font-label text-label-sm text-dark-on-surface-variant">
                    <th className="p-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Toggle all valid rows"
                        checked={selectedRows.length > 0 && selectedRows.length >= validRowCount}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedRows(preview.rows.filter((r) => r.isValid).map((r) => r.rowIndex));
                          } else {
                            setSelectedRows([]);
                          }
                        }}
                      />
                    </th>
                    <th className="p-3">#</th>
                    <th className="p-3">Title &amp; Slug</th>
                    <th className="p-3">Category / Genres</th>
                    <th className="p-3">Year · Country</th>
                    <th className="p-3">Status &amp; Warnings</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => {
                    const checked = selectedRows.includes(row.rowIndex);
                    const rowStatusLabel = !row.isValid
                      ? 'Error'
                      : row.duplicateManuallyEdited
                        ? 'Manual Edit Protected'
                        : row.duplicateOfId
                          ? 'Duplicate Match'
                          : row.warnings.length > 0
                            ? 'Warning'
                            : 'Ready';

                    const rowStatusColor = !row.isValid
                      ? 'text-rose-400'
                      : row.duplicateManuallyEdited
                        ? 'text-amber-300'
                        : row.duplicateOfId
                          ? 'text-sky-400'
                          : row.warnings.length > 0
                            ? 'text-dark-primary'
                            : 'text-emerald-400';

                    return (
                      <tr
                        key={row.rowIndex}
                        className="border-b border-dark-outline-variant/50 hover:bg-dark-surface-container-high/40 align-top"
                      >
                        <td className="p-3">
                          <input
                            type="checkbox"
                            disabled={!row.isValid}
                            checked={checked}
                            onChange={() => handleToggleRow(row.rowIndex)}
                            aria-label={`Select row ${row.rowIndex}`}
                          />
                        </td>
                        <td className="p-3 font-mono text-label-sm text-dark-on-surface-variant">{row.rowIndex}</td>
                        <td className="p-3 min-w-[200px]">
                          <div className="font-title text-title-sm text-dark-on-surface">
                            {row.normalized.title || <span className="text-rose-400">Missing Title</span>}
                          </div>
                          <div className="font-mono text-label-sm text-dark-on-surface-variant">
                            /{row.normalized.slug || '—'}
                          </div>
                          {row.duplicateOfId && onEditMovie && (
                            <button
                              type="button"
                              onClick={() => onEditMovie(row.duplicateOfId!)}
                              className="mt-1 font-label text-label-sm text-dark-primary hover:underline"
                            >
                              Open Existing Movie
                            </button>
                          )}
                        </td>
                        <td className="p-3 min-w-[160px]">
                          <div className="text-dark-on-surface">
                            {row.normalized.categories.join(', ') || 'Uncategorized'}
                          </div>
                          <div className="text-label-sm text-dark-on-surface-variant">
                            {row.normalized.genres.join(' · ') || 'No genres'}
                          </div>
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <div>{row.normalized.releaseYear || '—'}</div>
                          <div className="text-label-sm text-dark-on-surface-variant">
                            {row.normalized.country || '—'}
                          </div>
                        </td>
                        <td className="p-3 min-w-[240px]">
                          <div className={`font-label text-label-sm ${rowStatusColor}`}>{rowStatusLabel}</div>
                          {row.errors.length > 0 && (
                            <div className="text-label-sm text-rose-300 mt-0.5">{row.errors.join(' · ')}</div>
                          )}
                          {row.warnings.length > 0 && (
                            <div className="text-label-sm text-dark-on-surface-variant mt-0.5">
                              {row.warnings.join(' · ')}
                            </div>
                          )}
                          {row.normalized.posterSearchLinks.length > 0 && !row.normalized.posterUrl && (
                            <div className="text-label-sm text-dark-on-surface-variant mt-0.5">
                              {row.normalized.posterSearchLinks.length} poster reference links stored (uses CinaStar
                              typographic poster until artwork added)
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Import History */}
      <div className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-title text-title-md text-dark-on-surface">CSV Import History</h3>
          <button
            type="button"
            onClick={loadHistory}
            className="font-label text-label-sm text-dark-primary hover:underline"
          >
            Refresh History
          </button>
        </div>

        {history.length === 0 ? (
          <p className="text-body-sm text-dark-on-surface-variant">No CSV import batches executed yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {history.map((batch) => {
              const isExpanded = expandedBatchId === batch.id;
              return (
                <div
                  key={batch.id}
                  className="rounded-md bg-dark-surface-container-lowest border border-dark-outline-variant p-3 flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-col">
                      <span className="font-title text-title-sm text-dark-on-surface">{batch.fileName}</span>
                      <span className="text-label-sm text-dark-on-surface-variant">
                        {new Date(batch.createdAt).toLocaleString()} · By {batch.importedByEmail} · Status:{' '}
                        {batch.targetStatus} · Policy: {batch.duplicateMode}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-label-sm font-label">
                      <span className="text-emerald-400">+{batch.importedCount} created</span>
                      <span className="text-sky-400">~{batch.updatedCount} updated</span>
                      <span className="text-dark-on-surface-variant">{batch.skippedCount} skipped</span>
                      {batch.failedCount > 0 && (
                        <>
                          <span className="text-rose-400">{batch.failedCount} failed</span>
                          <button
                            type="button"
                            onClick={() => setExpandedBatchId(isExpanded ? null : batch.id)}
                            className="px-2 py-1 rounded bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface"
                          >
                            {isExpanded ? 'Hide Details' : 'Error Details'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadErrorsCsv(batch.id)}
                            className="px-2 py-1 rounded bg-dark-error-container text-dark-on-error-container"
                          >
                            Errors CSV
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {isExpanded && batch.failedRows.length > 0 && (
                    <div className="border-t border-dark-outline-variant/60 pt-2 flex flex-col gap-1 text-label-sm text-rose-300">
                      {batch.failedRows.map((fr, idx) => (
                        <div key={`${fr.rowIndex}-${idx}`}>
                          Row #{fr.rowIndex} ({fr.title || 'Untitled'}): {fr.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
