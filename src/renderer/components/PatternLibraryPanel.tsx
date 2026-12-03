import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Layers, Trash2, Plus, ChevronDown, ChevronRight, X, Undo2 } from 'lucide-react';
import type { PatternTemplate, PatternCategory } from '../lib/patternTemplates';
import {
  getAllPatterns,
  resolveCategoryLabel,
  resolvePatternName,
  trySaveNewPattern,
  deleteUserPattern,
  restoreUserPattern,
} from '../lib/patternTemplates';

const ALL_CATEGORIES: PatternCategory[] = [
  'stairs', 'chord', 'jack', 'roll', 'trill', 'scratch', 'stream', 'custom',
];

interface PatternLibraryPanelProps {
  onApplyPattern: (pattern: PatternTemplate) => void;
  onSaveSelection: () => PatternTemplate | null;
}

function PatternPreview({ pattern }: { pattern: PatternTemplate }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const cols = Math.max(pattern.columnCount, 1);
    const beats = Math.max(pattern.beatLength, 0.25);
    const colW = w / cols;
    const beatH = h / beats;

    // Grid lines
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 0.5;
    for (let c = 1; c < cols; c++) {
      ctx.beginPath();
      ctx.moveTo(c * colW, 0);
      ctx.lineTo(c * colW, h);
      ctx.stroke();
    }
    for (let b = 1; b < beats; b++) {
      ctx.beginPath();
      ctx.moveTo(0, h - b * beatH);
      ctx.lineTo(w, h - b * beatH);
      ctx.stroke();
    }

    // Notes (bottom = beat 0)
    for (const note of pattern.notes) {
      const x = note.columnIndex * colW + 1;
      const y = h - (note.beatOffset + 0.125) * beatH;
      const noteW = colW - 2;
      const noteH = Math.max(3, beatH * 0.1);

      if (note.endBeatOffset !== undefined) {
        // LN body
        const endY = h - (note.endBeatOffset + 0.125) * beatH;
        ctx.fillStyle = 'rgba(59, 130, 246, 0.3)';
        ctx.fillRect(x, endY, noteW, y - endY);
      }

      ctx.fillStyle = note.noteType === 'playable' ? '#60a5fa' : '#a78bfa';
      ctx.fillRect(x, y - noteH / 2, noteW, noteH);
    }
  }, [pattern]);

  return (
    <canvas
      ref={canvasRef}
      width={60}
      height={48}
      className="rounded bg-zinc-900 border border-zinc-700/50"
    />
  );
}

function SavePatternDialog({
  selection,
  existingNames,
  error,
  onSave,
  onClose,
}: {
  selection: PatternTemplate;
  existingNames: ReadonlySet<string>;
  error?: string | null;
  onSave: (name: string, category: PatternCategory, tags: string[]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['app', 'common']);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PatternCategory>('custom');
  const [tagStr, setTagStr] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const trimmedName = name.trim();
  const isDuplicate = trimmedName !== '' && existingNames.has(trimmedName.toLowerCase());

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedName) return;
    const tags = Array.from(new Set(
      tagStr
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ));
    onSave(trimmedName, category, tags);
  };

  const fieldClass = 'mt-0.5 w-full px-2 py-1.5 text-xs bg-zinc-800 border border-zinc-600 rounded text-zinc-100 focus:outline-none focus:border-blue-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pattern-save-title"
        className="bg-zinc-900 border border-zinc-700 rounded-lg p-4 w-72 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // Keep keys typed in the modal (Space on a button, Delete, etc.)
          // from reaching the editor's window-level shortcuts. Modifier
          // combos (e.g. Ctrl+S) still pass through.
          if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <h3 id="pattern-save-title" className="text-sm font-semibold text-zinc-200 mb-1">
          {t('dialogs.patternLibrary.saveDialog.title')}
        </h3>
        <div className="flex items-center gap-2 mb-3">
          <PatternPreview pattern={selection} />
          <p className="text-xs text-zinc-400" data-testid="pattern-save-summary">
            {t('dialogs.patternLibrary.saveDialog.selectionSummary', {
              notes: selection.notes.length,
              beats: selection.beatLength,
            })}
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-2">
          <label className="block text-xs text-zinc-400">
            {t('dialogs.patternLibrary.saveDialog.nameLabel')}
            <input
              ref={nameRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('dialogs.patternLibrary.saveDialog.namePlaceholder')}
              className={fieldClass}
              aria-invalid={isDuplicate || undefined}
              aria-describedby={isDuplicate ? 'pattern-save-dup' : undefined}
            />
          </label>
          {isDuplicate && (
            <p id="pattern-save-dup" className="text-xs text-amber-400">
              {t('dialogs.patternLibrary.saveDialog.duplicateName')}
            </p>
          )}
          <label className="block text-xs text-zinc-400">
            {t('dialogs.patternLibrary.saveDialog.categoryLabel')}
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as PatternCategory)}
              className={fieldClass}
            >
              {ALL_CATEGORIES.map((key) => (
                <option key={key} value={key}>{resolveCategoryLabel(key)}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-zinc-400">
            {t('dialogs.patternLibrary.saveDialog.tagsLabel')}
            <input
              value={tagStr}
              onChange={(e) => setTagStr(e.target.value)}
              placeholder={t('dialogs.patternLibrary.saveDialog.tagsPlaceholder')}
              className={fieldClass}
            />
          </label>
          {error && (
            <p role="alert" className="text-xs text-red-400" data-testid="pattern-save-error">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-3 py-1 text-xs text-zinc-400 hover:text-zinc-200 rounded hover:bg-zinc-800">
              {t('common:actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={!trimmedName}
              className="px-3 py-1 text-xs bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded"
            >
              {t('common:actions.save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

type PanelNotice =
  | { kind: 'info' | 'error' | 'success'; message: string }
  | { kind: 'deleted'; message: string; pattern: PatternTemplate; index: number };

const NOTICE_TIMEOUT_MS = 6000;

export function PatternLibraryPanel({ onApplyPattern, onSaveSelection }: PatternLibraryPanelProps) {
  const { t } = useTranslation('app');
  const [patterns, setPatterns] = useState<PatternTemplate[]>(() => getAllPatterns());
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set(['stairs', 'chord', 'jack']));
  // Selection captured when the save dialog opens, so the saved pattern is
  // exactly what the dialog showed (not re-read at submit time).
  const [pendingSelection, setPendingSelection] = useState<PatternTemplate | null>(null);
  const [filter, setFilter] = useState('');
  const [notice, setNotice] = useState<PanelNotice | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const refreshPatterns = useCallback(() => {
    setPatterns(getAllPatterns());
  }, []);

  const displayName = useCallback(
    (pattern: PatternTemplate) => resolvePatternName(pattern),
    [],
  );

  const userPatternNames = useMemo(
    () => new Set(patterns.filter((p) => !p.isBuiltIn).map((p) => displayName(p).toLowerCase())),
    [patterns, displayName],
  );

  const trimmedFilter = filter.trim();
  const isSearching = trimmedFilter !== '';

  const grouped = useMemo(() => {
    const lowerFilter = trimmedFilter.toLowerCase();
    const filtered = lowerFilter
      ? patterns.filter(
          (p) =>
            displayName(p).toLowerCase().includes(lowerFilter) ||
            resolveCategoryLabel(p.category).toLowerCase().includes(lowerFilter) ||
            p.tags.some((tag) => tag.toLowerCase().includes(lowerFilter)),
        )
      : patterns;

    const map = new Map<PatternCategory, PatternTemplate[]>();
    for (const p of filtered) {
      const list = map.get(p.category) || [];
      list.push(p);
      map.set(p.category, list);
    }
    return map;
  }, [patterns, trimmedFilter, displayName]);

  const toggleCategory = (cat: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const handleSaveFromSelection = useCallback(() => {
    const result = onSaveSelection();
    if (!result || result.notes.length === 0) {
      setNotice({ kind: 'info', message: t('dialogs.patternLibrary.noSelection') });
      return;
    }
    setNotice(null);
    setSaveError(null);
    setPendingSelection(result);
  }, [onSaveSelection, t]);

  const handleSavePattern = useCallback(
    (name: string, category: PatternCategory, tags: string[]) => {
      const result = pendingSelection;
      if (!result) return;
      const saved = trySaveNewPattern({
        nameKey: name,
        category,
        tags,
        notes: result.notes,
        columnCount: result.columnCount,
        beatLength: result.beatLength,
      });
      if (!saved) {
        // Shown inside the dialog: the panel notice sits behind the modal overlay.
        setSaveError(t('dialogs.patternLibrary.saveFailed'));
        return;
      }
      setSaveError(null);
      refreshPatterns();
      setPendingSelection(null);
      // Make the new pattern visible right away.
      setExpandedCategories((prev) => new Set(prev).add(category));
      setNotice({ kind: 'success', message: t('dialogs.patternLibrary.saved', { name }) });
    },
    [pendingSelection, refreshPatterns, t],
  );

  const handleDelete = useCallback(
    (pattern: PatternTemplate) => {
      const index = patterns.filter((p) => !p.isBuiltIn).findIndex((p) => p.id === pattern.id);
      deleteUserPattern(pattern.id);
      refreshPatterns();
      setNotice({
        kind: 'deleted',
        message: t('dialogs.patternLibrary.deleted', { name: displayName(pattern) }),
        pattern,
        index: Math.max(index, 0),
      });
    },
    [patterns, refreshPatterns, displayName, t],
  );

  const handleUndoDelete = useCallback(() => {
    if (notice?.kind !== 'deleted') return;
    if (restoreUserPattern(notice.pattern, notice.index)) {
      refreshPatterns();
      setNotice(null);
    } else {
      setNotice({ kind: 'error', message: t('dialogs.patternLibrary.undoFailed') });
    }
  }, [notice, refreshPatterns, t]);

  const clearFilter = () => {
    setFilter('');
    searchRef.current?.focus();
  };

  const categories = ALL_CATEGORIES;

  const noticeColor =
    notice?.kind === 'error'
      ? 'text-red-300 bg-red-950/40 border-red-900/60'
      : notice?.kind === 'success'
        ? 'text-emerald-300 bg-emerald-950/30 border-emerald-900/50'
        : 'text-zinc-300 bg-zinc-800/60 border-zinc-700';

  return (
    <div className="flex flex-col h-full">
      <div className="px-3 py-2 border-b border-zinc-800 shrink-0">
        <h3 className="text-xs font-semibold text-zinc-400 flex items-center gap-1.5 mb-1.5">
          <Layers className="h-3 w-3" />
          {t('dialogs.patternLibrary.panelTitle')}
        </h3>
        <div className="relative">
          <input
            ref={searchRef}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && filter) {
                e.stopPropagation();
                setFilter('');
              }
            }}
            placeholder={t('dialogs.patternLibrary.searchPlaceholder')}
            aria-label={t('dialogs.patternLibrary.searchPlaceholder')}
            className="w-full pl-2 pr-6 py-1 text-xs bg-zinc-800 border border-zinc-700 rounded text-zinc-200 focus:outline-none focus:border-blue-500"
          />
          {filter && (
            <button
              type="button"
              onClick={clearFilter}
              aria-label={t('dialogs.patternLibrary.clearSearch')}
              title={t('dialogs.patternLibrary.clearSearch')}
              className="absolute right-1 top-1/2 -translate-y-1/2 p-0.5 rounded text-zinc-500 hover:text-zinc-200"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={handleSaveFromSelection}
          className="mt-1.5 w-full flex items-center justify-center gap-1 px-2 py-1 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded transition-colors"
        >
          <Plus className="h-3 w-3" />
          {t('dialogs.patternLibrary.saveSelectionButton')}
        </button>
        <div role="status" aria-live="polite">
          {notice && (
            <div className={`mt-1.5 flex items-center gap-1.5 px-2 py-1 text-xs rounded border ${noticeColor}`}>
              <span className="flex-1 min-w-0 break-words">{notice.message}</span>
              {notice.kind === 'deleted' && (
                <button
                  type="button"
                  onClick={handleUndoDelete}
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-700 hover:bg-zinc-600 text-zinc-100 shrink-0"
                >
                  <Undo2 className="h-3 w-3" />
                  {t('dialogs.patternLibrary.undo')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label={t('dialogs.patternLibrary.dismiss')}
                className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 shrink-0"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {categories.map((cat) => {
          const items = grouped.get(cat);
          if (!items || items.length === 0) return null;
          // While searching, every category with matches is expanded so
          // results are never hidden inside a collapsed group.
          const isExpanded = isSearching || expandedCategories.has(cat);

          return (
            <div key={cat}>
              <button
                type="button"
                onClick={() => toggleCategory(cat)}
                aria-expanded={isExpanded}
                disabled={isSearching}
                className="w-full flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50 transition-colors disabled:cursor-default"
              >
                {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                {resolveCategoryLabel(cat)}
                <span className="text-zinc-600 ml-auto">{items.length}</span>
              </button>
              {isExpanded && (
                <div className="space-y-0.5 px-1.5 pb-1">
                  {items.map((pattern) => {
                    const name = displayName(pattern);
                    return (
                      <div
                        key={pattern.id}
                        role="button"
                        tabIndex={0}
                        aria-label={t('dialogs.patternLibrary.applyAria', { name })}
                        className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-zinc-800/60 focus:bg-zinc-800/60 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-500 group cursor-pointer transition-colors"
                        onClick={() => onApplyPattern(pattern)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          // stopPropagation: the editor's window keydown handler
                          // only ignores INPUT/TEXTAREA/SELECT, so without it
                          // Delete would also delete the selected chart notes
                          // and Space would toggle playback.
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            onApplyPattern(pattern);
                          } else if (e.key === 'Delete' && !pattern.isBuiltIn) {
                            e.preventDefault();
                            e.stopPropagation();
                            handleDelete(pattern);
                          }
                        }}
                        title={t('dialogs.patternLibrary.applyTooltip', { count: pattern.notes.length, beats: pattern.beatLength })}
                      >
                        <PatternPreview pattern={pattern} />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs text-zinc-200 truncate">{name}</div>
                          <div className="text-xs text-zinc-400">
                            {t('dialogs.patternLibrary.patternStats', { count: pattern.notes.length, beats: pattern.beatLength })}
                          </div>
                          {pattern.tags.length > 0 && (
                            <div className="flex flex-wrap gap-0.5 mt-0.5" title={pattern.tags.join(', ')}>
                              {pattern.tags.slice(0, 3).map((tag, i) => (
                                <span key={`${i}-${tag}`} className="text-xs px-1 py-0.5 rounded bg-zinc-800 text-zinc-400">
                                  {tag}
                                </span>
                              ))}
                              {pattern.tags.length > 3 && (
                                <span className="text-xs px-1 py-0.5 text-zinc-500">+{pattern.tags.length - 3}</span>
                              )}
                            </div>
                          )}
                        </div>
                        {!pattern.isBuiltIn && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(pattern);
                            }}
                            className="p-1.5 rounded hover:bg-red-900/50 text-zinc-500 hover:text-red-400 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 transition-all"
                            title={t('dialogs.patternLibrary.deleteTooltip')}
                            aria-label={t('dialogs.patternLibrary.deleteAria', { name })}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {grouped.size === 0 && (
          <div className="px-3 py-4 text-xs text-zinc-600 text-center">
            {isSearching ? t('dialogs.patternLibrary.noSearchResults') : t('dialogs.patternLibrary.empty')}
          </div>
        )}
      </div>

      {pendingSelection && (
        <SavePatternDialog
          selection={pendingSelection}
          existingNames={userPatternNames}
          error={saveError}
          onSave={handleSavePattern}
          onClose={() => { setPendingSelection(null); setSaveError(null); }}
        />
      )}
    </div>
  );
}
