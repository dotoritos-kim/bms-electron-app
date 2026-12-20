import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibleDialog } from './AccessibleDialog';
import { compareKeysounds } from '../lib/keysoundCheck';
import type { CheckStatus, KeysoundCheckResult, KeysoundObject, ResolutionInfo } from '../lib/keysoundCheck';

interface KeysoundCheckDialogProps {
  open: boolean;
  onClose: () => void;
  /** BMS text of the chart as it would be saved now (null if nothing to compare) */
  getCurrentText: () => string | null;
  /** Move the editor to a position */
  onJump: (measure: number, fraction: number) => void;
}

const MAX_ROWS = 2000;

type Filter = 'all' | CheckStatus;

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function formatPos(o: KeysoundObject): string {
  // Measure + fraction, trimmed like the external checkers (6.5625)
  return String(Math.round(o.pos * 1e6) / 1e6);
}

function divisionLabel(r: ResolutionInfo): string {
  return Number.isFinite(r.maxDivision) ? `1/${r.maxDivision}` : '>1/1000000';
}

export function KeysoundCheckDialog({ open, onClose, getCurrentText, onJump }: KeysoundCheckDialogProps) {
  const { t } = useTranslation(['app']);
  const [basePath, setBasePath] = useState<string | null>(null);
  const [baseText, setBaseText] = useState<string | null>(null);
  const [result, setResult] = useState<KeysoundCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [matchByFile, setMatchByFile] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState(false);

  const run = (text: string, byFile: boolean) => {
    const current = getCurrentText();
    if (!current) { setError(t('app:keysoundCheck.noChart')); return; }
    try {
      setResult(compareKeysounds(text, current, { matchByFile: byFile }));
      setError(null);
    } catch (err) {
      setError(t('app:keysoundCheck.compareFailed', { message: err instanceof Error ? err.message : String(err) }));
    }
  };

  const openBase = async () => {
    setBusy(true);
    try {
      const path = await window.api.file.openBmsFile();
      if (!path) return;
      const { BMSParser } = await import('@rhythm-archive/bms-core');
      const buffer = await window.api.file.readBms(path);
      const text = await new BMSParser().readBuffer(buffer);
      setBasePath(path);
      setBaseText(text);
      run(text, matchByFile);
    } catch (err) {
      setError(t('app:keysoundCheck.loadFailed', { message: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo(() => {
    if (!result) return [];
    return filter === 'all' ? result.entries : result.entries.filter((e) => e.status === filter);
  }, [result, filter]);

  const statusClass: Record<CheckStatus, string> = {
    misaligned: 'text-amber-400',
    soundChanged: 'text-orange-400',
    missing: 'text-red-400',
    added: 'text-green-400',
  };

  const resolutionLine = (label: string, r: ResolutionInfo) => (
    <div className="flex items-center gap-2">
      <span className="text-zinc-400 w-16">{label}</span>
      <span className={r.offGridCount > 0 ? 'text-red-400 font-bold' : 'text-zinc-200'}>
        {t('app:keysoundCheck.maxResolution', { division: divisionLabel(r) })}
      </span>
      {r.offGridCount > 0 && (
        <span className="text-red-400">{t('app:keysoundCheck.offGrid', { count: r.offGridCount })}</span>
      )}
    </div>
  );

  return (
    <AccessibleDialog open={open} onClose={onClose} title={t('app:keysoundCheck.title')} className="border border-zinc-700 p-4 w-[760px] max-w-[95vw] max-h-[85vh] flex flex-col">
      <h2 className="text-sm font-bold text-zinc-200 mb-1">{t('app:keysoundCheck.title')}</h2>
      <p className="text-xs text-zinc-400 mb-3">{t('app:keysoundCheck.description')}</p>

      <div className="flex items-center gap-2 mb-3">
        <button
          onClick={openBase}
          disabled={busy}
          className="px-3 py-1 text-xs bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded"
          data-testid="keysound-check-open"
        >
          {t('app:keysoundCheck.openBase')}
        </button>
        {baseText && (
          <button onClick={() => run(baseText, matchByFile)} className="px-3 py-1 text-xs bg-zinc-800 hover:bg-zinc-700 rounded">
            {t('app:keysoundCheck.recheck')}
          </button>
        )}
        <span className="text-xs text-zinc-400 truncate">
          {basePath ? fileNameOf(basePath) : t('app:keysoundCheck.noBase')}
        </span>
      </div>

      <label className="flex items-center gap-2 text-xs text-zinc-300 mb-3">
        <input
          type="checkbox"
          checked={matchByFile}
          onChange={(e) => { setMatchByFile(e.target.checked); if (baseText) run(baseText, e.target.checked); }}
        />
        {t('app:keysoundCheck.matchByFile')}
      </label>

      {error && <p className="text-xs text-red-400 mb-2" role="alert">{error}</p>}

      {result && (
        <>
          <div className="text-xs space-y-1 mb-3">
            {resolutionLine(t('app:keysoundCheck.base'), result.baseResolution)}
            {resolutionLine(t('app:keysoundCheck.current'), result.currentResolution)}
            {result.currentResolution.offGridCount > 0 && (
              <p className="text-red-400">{t('app:keysoundCheck.bmseWarning')}</p>
            )}
            {result.baseCaseFolded && (
              <p className="text-red-400 font-bold" role="alert">{t('app:keysoundCheck.baseCaseFolded')}</p>
            )}
            {result.soundChanged > 0 && (
              <p className="text-orange-400">{t('app:keysoundCheck.soundChangedHint', { count: result.soundChanged })}</p>
            )}
            <p className="text-zinc-400">
              {t('app:keysoundCheck.objectCounts', { base: result.baseCount, current: result.currentCount })}
            </p>
          </div>

          <div className="flex gap-1 mb-2" role="tablist">
            {(['all', 'misaligned', 'soundChanged', 'missing', 'added'] as const).map((f) => {
              const count = f === 'all' ? result.entries.length : result[f];
              return (
                <button
                  key={f}
                  role="tab"
                  aria-selected={filter === f}
                  onClick={() => setFilter(f)}
                  className={`px-2 py-0.5 text-xs rounded ${filter === f ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`}
                >
                  {t(`app:keysoundCheck.filter.${f}`, { count })}
                </button>
              );
            })}
          </div>

          {result.entries.length === 0 ? (
            <p className="text-sm text-green-400 py-4" data-testid="keysound-check-ok">{t('app:keysoundCheck.allGood')}</p>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto border border-zinc-800 rounded">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-zinc-900 text-zinc-400">
                  <tr>
                    <th className="px-2 py-1 text-left">#</th>
                    <th className="px-2 py-1 text-left">{t('app:keysoundCheck.col.status')}</th>
                    <th className="px-2 py-1 text-left">{t('app:keysoundCheck.col.measure')}</th>
                    <th className="px-2 py-1 text-left">{t('app:keysoundCheck.col.lane')}</th>
                    <th className="px-2 py-1 text-left">{t('app:keysoundCheck.col.keysound')}</th>
                    <th className="px-2 py-1 text-left">{t('app:keysoundCheck.col.movedTo')}</th>
                    <th className="px-2 py-1" />
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, MAX_ROWS).map((e, i) => {
                    const target = e.movedTo ?? e.object;
                    return (
                      <tr key={i} className="border-t border-zinc-800">
                        <td className="px-2 py-1 text-zinc-500">{i + 1}</td>
                        <td className={`px-2 py-1 ${statusClass[e.status]}`}>{t(`app:keysoundCheck.status.${e.status}`)}</td>
                        <td className="px-2 py-1 font-mono">{formatPos(e.object)}</td>
                        <td className="px-2 py-1 font-mono">{e.object.channel}</td>
                        <td className="px-2 py-1">
                          <span className="font-mono">{e.object.id}</span>
                          {e.object.file && <span className="text-zinc-400"> ({e.object.file})</span>}
                        </td>
                        <td className="px-2 py-1 font-mono">
                          {e.status === 'soundChanged' && e.movedTo
                            ? <span>{e.movedTo.id}{e.movedTo.file && <span className="text-zinc-400 font-sans"> ({e.movedTo.file})</span>}</span>
                            : e.movedTo ? `${formatPos(e.movedTo)} (${e.movedTo.channel})` : ''}
                        </td>
                        <td className="px-2 py-1">
                          <button
                            onClick={() => onJump(target.measure, target.fraction)}
                            className="px-2 py-0.5 bg-zinc-800 hover:bg-zinc-700 rounded"
                          >
                            {t('app:keysoundCheck.jump')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {rows.length > MAX_ROWS && (
                <p className="text-xs text-zinc-400 p-2">{t('app:keysoundCheck.truncated', { shown: MAX_ROWS, total: rows.length })}</p>
              )}
            </div>
          )}
        </>
      )}

      <div className="flex justify-end mt-3">
        <button onClick={onClose} className="px-3 py-1 text-xs bg-zinc-800 hover:bg-zinc-700 rounded">
          {t('app:keysoundCheck.close')}
        </button>
      </div>
    </AccessibleDialog>
  );
}
