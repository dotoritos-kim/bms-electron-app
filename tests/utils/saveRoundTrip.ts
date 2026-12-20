/**
 * Save round-trip harness: a headless replica of the editor's OPEN and Ctrl+S
 * pipeline, for "what you see is what you save" tests.
 *
 *   openChart()       = Editor mount (store.reset) + useLocalBmsFile.load + Editor "Initialize from chart"
 *   saveChart()       = Editor handleSave (+ handleSaveWithCleanup), with the main process' file writes simulated
 *   saveChartAs()     = Editor handleSaveAs (Ctrl+Shift+S, dialog answered)
 *   reopen()          = open what a save left "on disk" (.bms bytes + .bms.meta)
 *   autoSaveTick()    = one tick of the 60 s autosave timer
 *   recoverAutoSave() = the autosave dialog's "recover" button
 *   snapshot() / diffSnapshots() = what the editor shows, normalised, and how two such views differ
 *
 * Product functions are imported wherever they are exported. Logic that lives
 * inside a React component / hook is copied line for line; every such block is
 * marked "REPLICA of <file> <function>" so drift can be audited against the
 * source: search this file for "REPLICA of".
 *
 * Checked against the real app (Electron build, real key presses): for 24
 * inputs and 52 scenarios (no-op saves, keyboard edits, Save As, BGM lane
 * layout option, autosave tick, recovery) every .bms and .bms.meta this
 * harness produces was byte-identical to what the app wrote.
 *
 * The editor store is a module singleton, as in the app: one chart is open at
 * a time and `useEditorStore` holds its state.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import i18next from 'i18next';
import {
  BMSParser, BMSWriter, Timing, Positioning, Spacing, SongInfo, KeySounds,
  DEFAULT_BPM, extendedBpmHeader, styleForKeyMode, canonicalObjectId, encodeText, isBase62Headers,
} from '@rhythm-archive/bms-core';
import type { EditableBMSChart, EditableBMSNote } from '@rhythm-archive/bms-core';
import { detectKeyMode, getLaneIds, gridStepAt } from '@rhythm-archive/bms-editor';
import type { BpmChange, StopEvent, ScrollSpeedChange } from '@rhythm-archive/bms-editor';
import { encodeForSave, isEditableNote, parseVolWav } from '../../src/renderer/hooks/useLocalBmsFile';
import type { LocalBmsChartInfo, LoadOverride } from '../../src/renderer/hooks/useLocalBmsFile';
import {
  contentHash, metaKeyMode, readWithLayout, readWithSavedKeyMode, keyModeMetaFields, tagAutoSave, untagAutoSave,
} from '../../src/renderer/lib/keyModePersistence';
import { isScratchColumn, playedLanes } from '../../src/renderer/lib/keyModeLanes';
import { useEditorStore } from '../../src/renderer/stores/editorStore';
import { useEditorOptions, DEFAULT_EDITOR_OPTIONS } from '../../src/renderer/stores/editorOptionsStore';
import {
  deserializeMeta, serializeMeta, buildMetaFromState, applyMetaToState, restoreMetaNoteRefs, createDefaultMeta, notePositionKeys,
} from '../../src/renderer/lib/bmsMeta';
import { computeBgmLanes } from '../../src/renderer/lib/bgmLanes';
import type { BgmLaneLayout } from '../../src/renderer/lib/bgmLanes';
import { createBeatConverter } from '../../src/renderer/lib/beatConverter';
import { isKeyLane } from '../../src/renderer/lib/autoChart';

export { useEditorStore, useEditorOptions };
export type { LocalBmsChartInfo, BgmLaneLayout };

// ─────────────────────────────────────────────────────────────────────────────
// Toasts (Editor: useToastStack / showToast)
// ─────────────────────────────────────────────────────────────────────────────

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface HarnessToast {
  /** Text the user would read (i18next, the language of tests/setup.ts: ko). */
  message: string;
  type: ToastType;
  /** i18n key, e.g. 'editor:routes.editor.toast.saved'. Absent for toasts a store action published through `state.toast`. */
  key?: string;
}

/** Every toast since the last drainToasts(), in the order shown. */
const toastLog: HarnessToast[] = [];
let pendingToastKey: string | undefined;

/** Editor's `t`: remembers the key so the next showToast can report it. */
function t(key: string, options?: Record<string, unknown>): string {
  pendingToastKey = key;
  return i18next.t(key, options) as string;
}

/** Editor's `showToast` (ToastStack.show): default type 'info'. */
function showToast(message: string, type: ToastType = 'info'): void {
  toastLog.push({ message, type, ...(pendingToastKey ? { key: pendingToastKey } : {}) });
  pendingToastKey = undefined;
}

/**
 * Toasts shown since the last call (open, save, `ui.*` helpers and toasts the
 * store published through `state.toast`, e.g. setKeyMode's hidden-notes
 * warning), then forgets them.
 */
export function drainToasts(): HarnessToast[] {
  return toastLog.splice(0, toastLog.length);
}

let toastBridgeInstalled = false;
/** REPLICA of Editor.tsx: the effect that surfaces `state.toast` (useEditorStore.subscribe ...). */
function installToastBridge(): void {
  if (toastBridgeInstalled) return;
  toastBridgeInstalled = true;
  useEditorStore.subscribe((s, prev) => {
    if (s.toast && s.toast !== prev.toast) {
      pendingToastKey = undefined;
      showToast(s.toast.message, s.toast.type);
      useEditorStore.getState().setToast(null);
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

/** What the Editor component keeps in refs for the open file, plus the simulated disk. */
export interface EditorSession {
  /** Editor.tsx metaSidecarExistsRef: a .bms.meta is known to exist, so saving rewrites it even when empty. */
  metaSidecarExists: boolean;
  /** Editor.tsx lastAutoSaveRef: text of the .autosave this session last wrote. */
  lastAutoSave: string | null;
  /** Disk: bytes of the .bms file. */
  bytesOnDisk: Uint8Array;
  /** Disk: content of the .bms.meta sidecar (null: no file). */
  metaOnDisk: string | null;
  /** Disk: content of the .bms.autosave file (null: no file). */
  autoSaveOnDisk: string | null;
}

export interface OpenInput {
  /** Chart text; written to the simulated disk as UTF-8 without BOM unless `encoding` / `bom` say otherwise. */
  text?: string;
  /** With `text`: encode it as this WHATWG encoding ('shift_jis', 'euc-kr', 'utf-16le', ...). Throws when it cannot hold the text. */
  encoding?: string;
  /** With `text`: start the file with a byte order mark (UTF-8 / UTF-16). */
  bom?: boolean;
  /** File bytes (instead of `text`), exactly as on disk. */
  bytes?: Uint8Array | ArrayBuffer;
  /** Display only (the pipeline never looks at the name). */
  fileName?: string;
  /** Content of the .bms.meta sidecar next to the file (null / omitted: none). */
  metaJson?: string | null;
  /**
   * Editor option "BGM lane layout" in force when the chart opens
   * (useEditorOptions.bgmLaneLayout). Default: the app default ('source').
   * Sets the options store, like the options dialog does.
   */
  bgmLaneLayout?: BgmLaneLayout;
}

export interface Opened {
  fileName: string;
  /** Bytes that were read (the file on disk when it was opened). */
  bytes: Uint8Array;
  /** Text the chart was compiled from (decoded file, or the recovered autosave). */
  text: string;
  /** The loader's chart object (useLocalBmsFile state.chart). saveChart() needs it for the encoding. */
  chart: LocalBmsChartInfo;
  /** Toasts shown while opening (e.g. notes hidden by the key mode). */
  toasts: HarnessToast[];
  bgmLaneLayout: BgmLaneLayout;
  /** Mutable: Editor refs + simulated disk. Shared by every save / recovery of this open file. */
  session: EditorSession;
  /** True when this chart is an autosave opened in place of the file (recoverAutoSave). */
  recovered: boolean;
}

export interface SaveResult {
  /** handleSave's return value: false when the save failed (see `error`, `toasts`) or there was nothing to save. */
  ok: boolean;
  fileName: string;
  /** The writer's output (CRLF line ends), before encoding. '' when the save failed. */
  bmsText: string;
  /** What handleSave handed to window.api.file.saveBms: text for plain UTF-8, bytes otherwise. */
  content: string | Uint8Array;
  /** Bytes of the .bms file after the save (what the main process writes for `content`). */
  bytes: Uint8Array;
  /** Encoding of `bytes` (WHATWG label; 'utf-8' when the source encoding could not hold the text). */
  encoding: string;
  /** True when the text did not fit the source encoding and was written as UTF-8 with BOM. */
  fellBack: boolean;
  /** Sidecar text this save handed to saveMeta; null when this save did not write the sidecar. */
  metaJson: string | null;
  /** Sidecar on disk after this save (written now or left from before; null: none). reopen() reads this. */
  metaOnDisk: string | null;
  /** writer.getWarnings() of this save. */
  warnings: ReturnType<BMSWriter['getWarnings']>;
  /** Every toast handleSave raised, in order. */
  toasts: HarnessToast[];
  /** The toasts still on screen afterwards: the toast stack keeps the last 5. */
  visibleToasts: HarnessToast[];
  /** The chart object given to the writer (store.savableChart()); null when there was none. */
  savable: EditableBMSChart | null;
  /** Exception caught by handleSave, when ok is false. */
  error?: unknown;
  bgmLaneLayout: BgmLaneLayout;
}

// ─────────────────────────────────────────────────────────────────────────────
// OPEN
// ─────────────────────────────────────────────────────────────────────────────

/** Bytes the main process writes for `writeFile(path, text, 'utf-8')`. */
export function utf8Bytes(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, 'utf-8'));
}

/** Text the main process reads back with `readFile(path, 'utf-8')` after writing `text` as UTF-8. */
function utf8DiskRoundTrip(text: string): string {
  return Buffer.from(text, 'utf-8').toString('utf-8');
}

function inputBytes(input: OpenInput): Uint8Array {
  if (input.bytes !== undefined) {
    return input.bytes instanceof Uint8Array ? new Uint8Array(input.bytes) : new Uint8Array(input.bytes.slice(0));
  }
  if (input.text === undefined) throw new Error('openChart: pass `text` or `bytes`');
  if (!input.encoding && !input.bom) return utf8Bytes(input.text);
  const encoded = encodeText(input.text, input.encoding ?? 'utf-8', input.bom ?? false);
  if (!encoded.exact) throw new Error(`openChart: text cannot be encoded as ${input.encoding}`);
  return encoded.bytes;
}

/**
 * REPLICA of useLocalBmsFile.ts `load` (the body of the try block), with
 * `window.api.file.readBms` / `readMeta` replaced by the arguments.
 * Omitted: the setTimeout(0) yield, the stale-request checks (isCurrent) and
 * the catch that turns an exception into the editor's error screen: here the
 * exception propagates (the real editor would show the error and open nothing).
 */
async function loadLocalBms(
  buffer: Uint8Array,
  metaOnDisk: string | null,
  override?: LoadOverride,
): Promise<{ chart: LocalBmsChartInfo; bmsString: string }> {
  const metaPromise = Promise.resolve().then(() => metaOnDisk).catch(() => null);
  const parser = new BMSParser();
  // readBuffer is async: reads buffer → detects encoding → returns string
  const fileText = await parser.readBuffer(buffer);
  const bmsString = override ? override.text : fileText;
  // compileString parses the BMS text into a BMSChart structure
  const chart = parser.compileString(bmsString);
  const songInfo = parser.getSongInfo();
  const notesObj = parser.getNotes();

  if (!notesObj) {
    throw new Error('Failed to parse notes');
  }

  let notes = notesObj.all();
  // Detect key mode (static import, no dynamic import)
  let keyMode = detectKeyMode(notes, chart.headers);
  // A key mode recorded at save time wins, read with the layout it was written in
  const metaJson = await metaPromise;
  // Recovered text carries its own key mode (the sidecar belongs to the file on disk)
  const savedKeyMode = override
    ? (override.keyMode ? { keyMode: override.keyMode, contentHash: contentHash(bmsString), ...(override.style ? { style: override.style } : {}) } : undefined)
    : metaKeyMode(metaJson);
  let saved = readWithSavedKeyMode(chart, notes, savedKeyMode, bmsString);
  if (!saved && playedLanes(keyMode)) {
    // #4K / #6K / #8K lanes sit on fixed IIDX channels whatever the channel usage suggests
    saved = readWithLayout(chart, keyMode, styleForKeyMode(keyMode));
  }
  if (saved) {
    notes = saved.notes;
    keyMode = saved.keyMode;
  }

  // Extract BPM info
  const bpmHeader = chart.headers.get('bpm');
  const initialBpm = bpmHeader ? parseFloat(bpmHeader) : DEFAULT_BPM;
  let minBpm = initialBpm;
  let maxBpm = initialBpm;

  // Single-pass extraction: BPM changes, stops, and scroll speed changes
  const bpmChanges: BpmChange[] = [];
  const stops: StopEvent[] = [];
  const scrollChanges: ScrollSpeedChange[] = [];
  for (const obj of chart.objects.allSorted()) {
    const ch = obj.channel;
    if (ch === '03') {
      const bpmValue = parseInt(obj.value, 16);
      if (!isNaN(bpmValue) && bpmValue > 0) {
        const beat = chart.measureToBeat(obj.measure, obj.fraction);
        bpmChanges.push({ beat, bpm: bpmValue });
        if (bpmValue < minBpm) minBpm = bpmValue;
        if (bpmValue > maxBpm) maxBpm = bpmValue;
      }
    } else if (ch === '08') {
      const bpmValue = parseFloat(extendedBpmHeader(chart.headers, obj.value) || '');
      if (!isNaN(bpmValue) && bpmValue > 0) {
        const beat = chart.measureToBeat(obj.measure, obj.fraction);
        bpmChanges.push({ beat, bpm: bpmValue });
        if (bpmValue < minBpm) minBpm = bpmValue;
        if (bpmValue > maxBpm) maxBpm = bpmValue;
      }
    } else if (ch === '09') {
      const stopHeader = chart.headers.get('stop' + obj.value);
      if (stopHeader) {
        const stopValue = parseInt(stopHeader, 10) / 192;
        if (!isNaN(stopValue) && stopValue !== 0) {
          stops.push({
            beat: chart.measureToBeat(obj.measure, obj.fraction),
            duration: stopValue,
          });
        }
      }
    } else if (ch.toUpperCase() === 'SC') {
      const scrollHeader = chart.headers.get('scroll' + obj.value);
      if (scrollHeader) {
        const scrollValue = parseFloat(scrollHeader);
        if (!isNaN(scrollValue)) {
          scrollChanges.push({
            beat: chart.measureToBeat(obj.measure, obj.fraction),
            speed: scrollValue,
          });
        }
      }
    }
  }

  // LN type
  const lnTypeHeader = chart.headers.get('lntype');
  const lnType = lnTypeHeader ? parseInt(lnTypeHeader) : 1;

  // Build all bms-core objects (avoids re-parsing in Player)
  const timing = Timing.fromBMSChart(chart);
  const positioning = Positioning.fromBMSChart(chart, timing);
  const spacing = Spacing.fromBMSChart(chart);
  const keysoundsObj = KeySounds.fromBMSChart(chart);
  // Keysound map: base-aware. #BASE 62 ids are case-sensitive (folding
  // them merged different keysounds into one).
  const keysounds: Record<string, string> = { ...keysoundsObj.all() };
  const base62 = keysoundsObj.base62;
  const volWav = parseVolWav(chart.headers.get('volwav'));
  const songInfoObj = SongInfo.fromBMSChart(chart);

  // Build bar lines (BUG-P3: compute measure boundaries accounting for time signature changes)
  let maxMeasure = 0;
  for (const n of notes) {
    const { measure } = chart.timeSignatures.beatToMeasure(n.endBeat ?? n.beat);
    if (measure > maxMeasure) maxMeasure = measure;
  }
  maxMeasure += 2;
  const barLines: number[] = [];
  for (let m = 0; m <= maxMeasure; m++) {
    barLines.push(chart.timeSignatures.measureToBeat(m, 0));
  }

  // Calculate stats
  let total = 0, scratch = 0, longNotes = 0, landmines = 0, invisible = 0;
  const lanes = playedLanes(keyMode);
  for (const note of notes) {
    if (!note.column || (lanes && !lanes.has(note.column))) continue;
    const noteType = note.noteType || 'playable';
    if (noteType === 'landmine') landmines++;
    else if (noteType === 'invisible') invisible++;
    else if (noteType === 'playable') {
      total++;
      if (isScratchColumn(note.column, keyMode)) scratch++;
      if (note.endBeat !== undefined) longNotes++;
    }
  }

  // Total beats
  let maxBeat = 0;
  for (const note of notes) {
    const endBeat = note.endBeat ?? note.beat;
    if (endBeat > maxBeat) maxBeat = endBeat;
  }

  return {
    bmsString,
    chart: {
      songInfo: songInfo
        ? {
            title: songInfo.title,
            subtitles: songInfo.subtitles,
            artist: songInfo.artist,
            subartists: songInfo.subartists,
            genre: songInfo.genre,
            difficulty: songInfo.difficulty,
            level: songInfo.level,
          }
        : null,
      notes,
      keyMode,
      ...(saved ? { layoutStyle: saved.style } : {}),
      totalBeats: Math.ceil(maxBeat) + 4,
      bpm: { initial: initialBpm, min: minBpm, max: maxBpm },
      bpmChanges,
      lnType,
      stats: { total, scratch, longNotes, landmines, invisible },
      stops,
      scrollChanges,
      keysounds,
      base62,
      volWav,
      positioning,
      timing,
      spacing,
      keysoundsObj,
      songInfoObj,
      barLines,
      bmsChart: chart,
      sourceEncoding: parser.encoding ?? 'utf-8',
      sourceBom: parser.bom,
      // REPLICA of useLocalBmsFile.load: control-flow lines
      hasControlFlow: /^\s*#(RANDOM|IF|ENDIF|ENDRANDOM|SETRANDOM|SWITCH|CASE|DEF|SKIP|ENDSW)\b/im.test(bmsString),
      metaJson,
    },
  };
}

/**
 * REPLICA of Editor.tsx: the "Initialize from chart" effect (`run`).
 * Omitted: the setTimeout(0) yield, the `cancelled` checks and
 * originalChartInfoRef (diff view only).
 */
function initEditorFromChart(chart: LocalBmsChartInfo, session: EditorSession, recoveredLoad: boolean): void {
  const store = useEditorStore.getState();
  if (!chart || !chart.bmsChart) return;

  // Phase A: convert BMSChart → EditableBMSChart (heaviest sync op)
  const ec = BMSWriter.fromBMSChart(chart.bmsChart!, chart.layoutStyle);

  // Phase B: map notes with tick/beat calculations (O(N))
  const initConverter = createBeatConverter(ec.timeSignatures);
  // Lane objects without a column (extension lanes 1A-2Z, channels outside
  // the detected layout) are kept verbatim in ec.extraObjects; as notes they
  // would be written back on the BGM channel as well.
  const editableNotes: EditableBMSNote[] = chart.notes.filter(isEditableNote).map((n, i) => {
    // Prefer the position as written in the file; the writer uses it to
    // put untouched notes back on the source line resolution exactly.
    const derived = initConverter.beatToMF(n.beat);
    const measure = typeof n.measure === 'number' ? n.measure : derived.measure;
    const fraction = typeof n.fraction === 'number' ? n.fraction : derived.fraction;
    const tick = Math.round(n.beat * 960);
    const endTick = n.endBeat !== undefined ? Math.round(n.endBeat * 960) : undefined;
    return {
      id: `note-${i}`,
      beat: n.beat,
      tick,
      column: n.column || '',
      noteType: (n.noteType as EditableBMSNote['noteType']) || 'playable',
      // Canonical id: upper-case for base36 (case-insensitive), as written
      // for #BASE 62 (case-sensitive: folding merges different keysounds).
      keysound: canonicalObjectId(n.keysound || '00', chart.base62),
      endBeat: n.endBeat,
      endTick,
      endMeasure: n.endMeasure,
      endFraction: n.endFraction,
      measure,
      fraction,
      channel: n.channel || '',
      ...(n.bgmLine !== undefined ? { sourceBgmLine: n.bgmLine } : {}),
    };
  });

  // Spread same-tick BGM notes over separate lanes (packed from the left,
  // or on the #xxx01 line they were written on — editor option)
  const bgmLanes = computeBgmLanes(editableNotes, useEditorOptions.getState().bgmLaneLayout);
  for (const n of editableNotes) {
    const ch = bgmLanes.get(n.id);
    if (ch !== undefined) n.bgmChannel = ch;
  }

  // Load .bms.meta sidecar before committing the notes. The key mode in it
  // was already applied by the loader (chart.keyMode / chart.layoutStyle).
  // Sidecar read with the chart; applied before the notes are committed.
  const metaJson = chart.metaJson;
  if (metaJson) session.metaSidecarExists = true;
  let metaUpdate: Partial<ReturnType<typeof useEditorStore.getState>> | null = null;
  let notesToCommit = editableNotes;
  if (metaJson) {
    try {
      const meta = deserializeMeta(metaJson);
      const metaState = applyMetaToState(meta);
      delete metaState.keyMode;
      // Re-attach BGM channels / note groups by note position (ids are per-session)
      const restored = restoreMetaNoteRefs(meta, editableNotes);
      notesToCommit = restored.notes;
      metaUpdate = { ...metaState, ...(restored.noteGroups ? { noteGroups: restored.noteGroups } : {}) };
    } catch {
      // A malformed sidecar must not keep the chart from opening
    }
  }

  // Phase C: commit to store (triggers re-render with notes)
  store.initFromChart(ec, notesToCommit, notesToCommit.length + 1, chart.keyMode);
  if (metaUpdate) useEditorStore.setState(metaUpdate);
  // An autosave opened in place of the file: unsaved until the user saves
  if (recoveredLoad) {
    store.markUnsaved();
  }
  // Notes on lanes the mode has no column for stay in the file but are not shown
  const shownLanes = new Set(getLaneIds(chart.keyMode));
  const hidden = notesToCommit.filter((n) => n.noteType !== 'bgm' && n.column && !shownLanes.has(n.column)).length;
  if (hidden > 0) {
    showToast(t('editor:store.orphanNotes', { keyMode: chart.keyMode, count: hidden }), 'warning');
  }
  // REPLICA of Editor.tsx: control-flow warning on open
  if (chart.hasControlFlow) showToast(t('editor:routes.editor.toast.controlFlowWarning'), 'warning');
}

/**
 * Opens a chart exactly as the editor does and leaves `useEditorStore` as it
 * is once the editor finished loading. Rejects when the loader would show its
 * error screen instead (e.g. the text does not parse).
 */
export async function openChart(input: OpenInput): Promise<Opened> {
  installToastBridge();
  const bytes = inputBytes(input);
  const bgmLaneLayout = input.bgmLaneLayout ?? DEFAULT_EDITOR_OPTIONS.bgmLaneLayout;
  useEditorOptions.setState({ bgmLaneLayout });
  const session: EditorSession = {
    metaSidecarExists: false,
    lastAutoSave: null,
    bytesOnDisk: bytes,
    metaOnDisk: input.metaJson ?? null,
    autoSaveOnDisk: null,
  };
  const toastStart = toastLog.length;

  // REPLICA of Editor.tsx: the mount effect `store.reset(); recoveredLoadRef.current = false; load(file.path)`
  useEditorStore.getState().reset();
  const { chart, bmsString } = await loadLocalBms(session.bytesOnDisk, session.metaOnDisk);
  initEditorFromChart(chart, session, false);

  return {
    fileName: input.fileName ?? 'chart.bms',
    bytes,
    text: bmsString,
    chart,
    toasts: toastLog.slice(toastStart),
    bgmLaneLayout,
    session,
    recovered: false,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// SAVE (Ctrl+S)
// ─────────────────────────────────────────────────────────────────────────────

/** REPLICA of Editor.tsx WRITER_WARNING_KEYS. */
const WRITER_WARNING_KEYS = {
  'slot-collision-rerouted': 'writerSlotRerouted',
  'slot-collision-dropped': 'writerSlotDropped',
  'ln-end-shortened': 'writerLnShortened',
  'out-of-range': 'writerOutOfRange',
  'definition-keys-exhausted': 'writerDefsExhausted',
  'invalid-value': 'writerInvalidValue',
  'unmapped-lane': 'writerUnmappedLane',
  'silent-note-dropped': 'writerSilentDropped',
} as const;
type WriterWarningKey = typeof WRITER_WARNING_KEYS[keyof typeof WRITER_WARNING_KEYS];

/** REPLICA of Editor.tsx reportWriterWarnings (console.warn omitted). */
function reportWriterWarnings(warnings: ReturnType<BMSWriter['getWarnings']>): void {
  for (const w of warnings) {
    const key = (WRITER_WARNING_KEYS as Record<string, WriterWarningKey | undefined>)[w.code];
    if (key) showToast(t(`editor:routes.editor.toast.${key}`, { count: w.count }), 'warning');
  }
}

/**
 * Ctrl+S: exactly what Editor.tsx handleSave would hand to saveBms / saveMeta
 * for the chart now in `useEditorStore`, the toasts it would show, and the
 * store afterwards (markSaved). Can be called again on the same `opened`: that
 * is a second Ctrl+S in the same editor session.
 */
export function saveChart(opened: Opened): SaveResult {
  const store = useEditorStore.getState();
  const chart = opened.chart;
  const session = opened.session;
  const toastStart = toastLog.length;
  const result: SaveResult = {
    ok: false,
    fileName: opened.fileName,
    bmsText: '',
    content: '',
    bytes: session.bytesOnDisk,
    encoding: chart.sourceEncoding,
    fellBack: false,
    metaJson: null,
    metaOnDisk: session.metaOnDisk,
    warnings: [],
    toasts: [],
    visibleToasts: [],
    savable: null,
    bgmLaneLayout: opened.bgmLaneLayout,
  };
  const finish = (): SaveResult => {
    result.toasts = toastLog.slice(toastStart);
    result.visibleToasts = result.toasts.slice(-5);
    return result;
  };

  // REPLICA of Editor.tsx handleSave (console output and savingRef omitted;
  // window.api.file.saveBms / saveMeta write to `session` instead of the disk).
  if (!chart) return finish();
  const chartToSave = store.savableChart();
  result.savable = chartToSave;
  if (!chartToSave) return finish();
  try {
    // Detect LN mode from original chart headers: preserve LNOBJ if present
    const origLnObj = chartToSave.headers.lnobj;
    const lnMode = origLnObj ? 'lnobj' as const : 'channel' as const;
    const writer = new BMSWriter({ lnMode, lnObjValue: origLnObj || undefined });
    const wavKeys = new Set(chartToSave.headers.wav.keys());
    const undefinedKeys = new Set<string>();
    for (const note of chartToSave.notes) {
      if (note.keysound && note.keysound !== '00' && !wavKeys.has(note.keysound.toUpperCase())) {
        undefinedKeys.add(note.keysound.toUpperCase());
      }
    }
    if (undefinedKeys.size > 0) {
      showToast(t('editor:routes.editor.toast.undefinedWavWarning', { count: undefinedKeys.size, ids: [...undefinedKeys].slice(0, 3).join(', ') + (undefinedKeys.size > 3 ? '...' : '') }), 'warning');
    }
    // Check for notes at positions finer than standard BMS resolution (192)
    const highResNotes = chartToSave.notes.filter((n: { fraction?: number }) => {
      if (typeof n.fraction !== 'number') return false;
      const slots = n.fraction * 192; // 1/192 of the measure, whatever its length
      return Math.abs(slots - Math.round(slots)) > 1e-6;
    });
    if (highResNotes.length > 0) {
      showToast(t('editor:routes.editor.toast.highResWarning', { count: highResNotes.length }), 'warning');
    }
    const bmsContent = writer.write(chartToSave);
    result.warnings = writer.getWarnings();
    reportWriterWarnings(writer.getWarnings());
    // Keep the source encoding (Shift_JIS / EUC-KR ...) so other players can read it.
    const encoded = encodeForSave(bmsContent, chart);
    if (encoded.fellBack) showToast(t('editor:routes.editor.toast.encodingFallback', { encoding: chart.sourceEncoding }), 'warning');
    // await window.api.file.saveBms(file.path, encoded.content);
    result.bmsText = bmsContent;
    result.content = encoded.content;
    result.bytes = typeof encoded.content === 'string' ? utf8Bytes(encoded.content) : new Uint8Array(encoded.content);
    result.fellBack = encoded.fellBack;
    result.encoding = encoded.fellBack ? 'utf-8' : (chart.sourceEncoding ?? 'utf-8');
    session.bytesOnDisk = result.bytes;
    // Save .bms.meta sidecar alongside BMS file
    const s = useEditorStore.getState();
    const meta = buildMetaFromState({
      gridSnapOverrides: s.gridSnapOverrides,
      minLnLength: s.minLnLength,
      bookmarks: s.bookmarks,
      noteGroups: s.noteGroups,
      notes: s.notes,
      customColors: s.customColors,
      ...keyModeMetaFields(bmsContent, s.keyMode, chartToSave.style),
    });
    const metaJson = serializeMeta(meta);
    const metaHasContent = Object.entries(meta).some(([k, v]) =>
      k !== 'version' && v !== undefined && v !== null
      && !(Array.isArray(v) && v.length === 0)
      && !(typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0));
    if (metaHasContent || session.metaSidecarExists) {
      // await window.api.file.saveMeta(file.path, metaJson)
      result.metaJson = metaJson;
      session.metaOnDisk = utf8DiskRoundTrip(metaJson);
      session.metaSidecarExists = true;
    }
    result.metaOnDisk = session.metaOnDisk;
    store.markSaved();
    showToast(t('editor:routes.editor.toast.saved'), 'success');
    result.ok = true;
  } catch (err) {
    result.error = err;
    showToast(t('editor:routes.editor.toast.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    return finish();
  }

  // REPLICA of Editor.tsx handleSaveWithCleanup: an explicit save drops the autosave
  session.lastAutoSave = null;
  session.autoSaveOnDisk = null;
  return finish();
}

/**
 * Ctrl+Shift+S (Save As) with the file dialog answered: what Editor.tsx
 * handleSaveAs would hand to saveAs / saveMeta. Unlike Ctrl+S it shows no
 * undefined-WAV / high-resolution toast, always writes the sidecar, and keeps
 * the autosave.
 *  - `newFileName` omitted or equal to the open file's name: the file is saved
 *    over itself; the editor stays as it is (session disk updated).
 *  - another name: the new file gets the bytes and the sidecar, the old file is
 *    untouched, and the app then remounts the editor on the new file: call
 *    reopen(result) to get that state.
 * REPLICA of Editor.tsx handleSaveAs.
 */
export function saveChartAs(opened: Opened, newFileName: string = opened.fileName): SaveResult {
  const store = useEditorStore.getState();
  const chart = opened.chart;
  const session = opened.session;
  const samePath = newFileName === opened.fileName;
  const toastStart = toastLog.length;
  const result: SaveResult = {
    ok: false,
    fileName: newFileName,
    bmsText: '',
    content: '',
    bytes: session.bytesOnDisk,
    encoding: chart.sourceEncoding,
    fellBack: false,
    metaJson: null,
    metaOnDisk: samePath ? session.metaOnDisk : null,
    warnings: [],
    toasts: [],
    visibleToasts: [],
    savable: null,
    bgmLaneLayout: opened.bgmLaneLayout,
  };
  const finish = (): SaveResult => {
    result.toasts = toastLog.slice(toastStart);
    result.visibleToasts = result.toasts.slice(-5);
    return result;
  };

  const chartToSave = store.savableChart();
  result.savable = chartToSave;
  if (!chart || !chartToSave) return finish();
  try {
    // Same LN encoding decision as handleSave. Save As must not silently
    // rewrite an LNOBJ chart as channel-style long notes (or vice versa).
    const origLnObj = chartToSave.headers.lnobj;
    const lnMode = origLnObj ? 'lnobj' as const : 'channel' as const;
    const writer = new BMSWriter({ lnMode, lnObjValue: origLnObj || undefined });
    const bmsContent = writer.write(chartToSave);
    result.warnings = writer.getWarnings();
    reportWriterWarnings(writer.getWarnings());
    const encoded = encodeForSave(bmsContent, chart);
    if (encoded.fellBack) showToast(t('editor:routes.editor.toast.encodingFallback', { encoding: chart.sourceEncoding }), 'warning');
    // const newPath = await window.api.file.saveAs(encoded.content, file.name);
    result.bmsText = bmsContent;
    result.content = encoded.content;
    result.bytes = typeof encoded.content === 'string' ? utf8Bytes(encoded.content) : new Uint8Array(encoded.content);
    result.fellBack = encoded.fellBack;
    result.encoding = encoded.fellBack ? 'utf-8' : (chart.sourceEncoding ?? 'utf-8');
    // Carry the sidecar (bookmarks, colors, groups...) to the new file.
    const s = useEditorStore.getState();
    const meta = buildMetaFromState({
      gridSnapOverrides: s.gridSnapOverrides,
      minLnLength: s.minLnLength,
      bookmarks: s.bookmarks,
      noteGroups: s.noteGroups,
      notes: s.notes,
      customColors: s.customColors,
      ...keyModeMetaFields(bmsContent, s.keyMode, chartToSave.style),
    });
    // await window.api.file.saveMeta(newPath, serializeMeta(meta))
    result.metaJson = serializeMeta(meta);
    result.metaOnDisk = utf8DiskRoundTrip(result.metaJson);
    if (samePath) {
      session.bytesOnDisk = result.bytes;
      session.metaOnDisk = result.metaOnDisk;
    }
    store.markSaved();
    showToast(t('editor:routes.editor.toast.savedAs'), 'success');
    result.ok = true;
    // Continue editing the file just written, not the old path:
    // `if (newPath !== file.path && onOpenFile) onOpenFile(...)` remounts the editor → reopen(result)
  } catch (err) {
    result.error = err;
    showToast(t('editor:routes.editor.toast.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
  }
  return finish();
}

/**
 * Opens what a save left on disk (.bms bytes and .bms.meta), as after closing
 * and reopening the file. `fileName` / `opened` are optional: the save result
 * already carries the name and the BGM lane layout option.
 */
export async function reopen(saved: SaveResult, fileName?: string, opened?: Opened): Promise<Opened> {
  if (!saved.ok) throw new Error('reopen: the save failed, nothing was written');
  return openChart({
    bytes: saved.bytes,
    fileName: fileName ?? saved.fileName,
    metaJson: saved.metaOnDisk,
    bgmLaneLayout: opened?.bgmLaneLayout ?? saved.bgmLaneLayout,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Autosave / recovery
// ─────────────────────────────────────────────────────────────────────────────

/**
 * One tick of the 60 s autosave timer. Returns the text written to
 * `<file>.autosave`, or null when the tick wrote nothing (chart clean, or
 * nothing new since the last autosave).
 * REPLICA of Editor.tsx: the body of the autosave setInterval callback.
 */
export function autoSaveTick(opened: Opened): string | null {
  const store = useEditorStore.getState();
  const session = opened.session;
  const chartToSave = store.savableChart();
  if (!useEditorStore.getState().hasUnsavedChanges || !chartToSave) return null;
  try {
    const origLnObj = chartToSave.headers.lnobj;
    const writer = new BMSWriter({ lnMode: origLnObj ? 'lnobj' : 'channel', lnObjValue: origLnObj || undefined });
    const content = tagAutoSave(writer.write(chartToSave), useEditorStore.getState().keyMode, chartToSave.style);
    if (content === session.lastAutoSave) return null;
    // await window.api.file.writeAutoSave(file.path, content);
    session.autoSaveOnDisk = utf8DiskRoundTrip(content);
    session.lastAutoSave = content;
    return content;
  } catch {
    return null; // console.warn('[Editor] Auto-save failed:', err)
  }
}

/**
 * The "recover" button of the autosave dialog: opens `autoSaveText` (default:
 * the session's autosave on disk) in place of the file, as unsaved changes.
 * The store is NOT reset (the editor is already mounted on this file); the
 * file itself is read again for its encoding and sidecar.
 * REPLICA of Editor.tsx: autoSaveRecovery "recover" onClick + the load it starts.
 */
export async function recoverAutoSave(opened: Opened, autoSaveText?: string): Promise<Opened> {
  const session = opened.session;
  const content = autoSaveText ?? session.autoSaveOnDisk;
  if (!content) throw new Error('recoverAutoSave: no autosave text');
  const toastStart = toastLog.length;
  const recovered = untagAutoSave(content);
  const keyMode = recovered.keyMode
    ? applyMetaToState({ version: createDefaultMeta().version, keyMode: recovered.keyMode }).keyMode
    : undefined;
  session.lastAutoSave = content;
  const { chart, bmsString } = await loadLocalBms(
    session.bytesOnDisk,
    session.metaOnDisk,
    { text: recovered.content, keyMode, style: keyMode ? recovered.style : undefined },
  );
  initEditorFromChart(chart, session, true);
  return {
    fileName: opened.fileName,
    bytes: session.bytesOnDisk,
    text: bmsString,
    chart,
    toasts: toastLog.slice(toastStart),
    bgmLaneLayout: opened.bgmLaneLayout,
    session,
    recovered: true,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Keyboard shortcuts (the store calls each one makes)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * REPLICA of Editor.tsx: the keydown handler's `switch (action)`. Each helper
 * runs the store calls (and toasts) of one shortcut with the default key
 * bindings, on the current selection. Canvas / panel interactions call store
 * actions directly (onNoteAdd = store.addNote, onNoteMove(ids, delta) =
 * store.moveNotes(ids, delta, laneIds), ...).
 */
export const ui = {
  /** Editor's `laneIds` (getLaneIds(keyMode)), passed to moveNotes / mirror / paste ... */
  laneIds: (): string[] => getLaneIds(useEditorStore.getState().keyMode),
  selectedIds: (): string[] => Array.from(useEditorStore.getState().selectedNotes),
  /** One step of the grid drawn in the measure of the first selected note (arrow keys). */
  gridStep: (): number => {
    const s = useEditorStore.getState();
    const ids = Array.from(s.selectedNotes);
    const stepBeat = s.notes.find((n) => n.id === ids[0])?.beat ?? s.currentBeat;
    return gridStepAt(stepBeat, s.gridSnap, s.timeSignatures, s.gridSnapOverrides);
  },
  /** Ctrl+Z */
  undo: (): void => {
    const desc = useEditorStore.getState().undoStack.at(-1)?.description;
    useEditorStore.getState().undo();
    if (desc) showToast(t('editor:routes.editor.toast.undoAction', { description: desc }), 'info');
  },
  /** Ctrl+Y / Ctrl+Shift+Z */
  redo: (): void => {
    const desc = useEditorStore.getState().redoStack.at(-1)?.description;
    useEditorStore.getState().redo();
    if (desc) showToast(t('editor:routes.editor.toast.redoAction', { description: desc }), 'info');
  },
  copy: (): void => useEditorStore.getState().copy(),
  cut: (): void => useEditorStore.getState().cut(),
  /** Ctrl+V (also toolbar / context menu: pasteWithChecks). */
  paste: (): void => {
    const store = useEditorStore.getState();
    const result = store.preparePaste(ui.laneIds());
    if (result) {
      if (result.droppedCount > 0) {
        showToast(t('editor:routes.editor.toast.pasteDropped', { count: result.droppedCount }), 'warning');
      }
      if (result.conflicts.length > 0) {
        // For now: auto-replace conflicts (full dialog UI deferred to P1)
        store.executePaste(result, 'replace');
        showToast(t('editor:routes.editor.toast.pasteConflicts', { count: result.conflicts.length }), 'info');
      }
    }
  },
  selectAll: (): void => useEditorStore.getState().selectAll(),
  /** Delete key */
  deleteSelected: (): void => useEditorStore.getState().deleteNotes(ui.selectedIds()),
  mirror: (): void => useEditorStore.getState().mirrorNotes(ui.laneIds()),
  random: (): void => useEditorStore.getState().randomNotes(ui.laneIds()),
  quantize: (): void => useEditorStore.getState().quantizeNotes(),
  /** L key (convertLongNotes(store.toggleLongNotes)) */
  toggleLongNote: (): void => {
    if (useEditorStore.getState().selectedNotes.size === 0) return;
    if (useEditorStore.getState().toggleLongNotes() === 0) showToast(t('editor:routes.editor.toast.longNoteUnchanged'), 'warning');
  },
  moveUp: (): void => { const ids = ui.selectedIds(); const gridStep = ui.gridStep(); if (ids.length > 0) useEditorStore.getState().moveNotes(ids, { beat: gridStep }, ui.laneIds()); },
  moveDown: (): void => { const ids = ui.selectedIds(); const gridStep = ui.gridStep(); if (ids.length > 0) useEditorStore.getState().moveNotes(ids, { beat: -gridStep }, ui.laneIds()); },
  moveLeft: (): void => { const ids = ui.selectedIds(); if (ids.length > 0) useEditorStore.getState().moveNotes(ids, { columnDelta: -1 }, ui.laneIds()); },
  moveRight: (): void => { const ids = ui.selectedIds(); if (ids.length > 0) useEditorStore.getState().moveNotes(ids, { columnDelta: 1 }, ui.laneIds()); },
  moveToBgm: (): void => useEditorStore.getState().changeNoteType('bgm'),
  moveToPlay: (): void => {
    const { keyMode } = useEditorStore.getState();
    const laneIds = ui.laneIds();
    const firstLane = laneIds.find((id: string) => isKeyLane(id, keyMode)) ?? laneIds[0] ?? '1';
    useEditorStore.getState().changeNoteType('playable', firstLane);
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Snapshot / diff
// ─────────────────────────────────────────────────────────────────────────────

export interface NoteSnap {
  /** Lane id ('SC', '1', ...); '' for BGM notes. */
  column: string;
  noteType: string;
  tick: number;
  /** End tick of a long note, null for a short note. */
  endTick: number | null;
  keysound: string;
  /** BGM lane (0 = first); null for lane notes and BGM notes without one. */
  bgmChannel: number | null;
  /** Extra keysound layers, sorted "type:keysound" (only when the note has any). */
  layers?: string[];
  // detail: true
  beat?: number;
  endBeat?: number | null;
  measure?: number;
  fraction?: number;
  endMeasure?: number | null;
  endFraction?: number | null;
  sourceBgmLine?: number | null;
}

export interface Snapshot {
  keyMode: string;
  hasUnsavedChanges: boolean;
  /** Sorted by (tick, column, bgmChannel, keysound, noteType, endTick). */
  notes: NoteSnap[];
  bpmChanges: Array<{ measure: number; fraction: number; bpm: number }>;
  stopEvents: Array<{ measure: number; fraction: number; duration: number }>;
  /** Sorted [measure, size] entries. */
  timeSignatures: Array<[number, number]>;
  headers: {
    /** player, genre, title, ... lnobj: the defined ones, sorted by name. */
    scalars: Array<[string, string | number]>;
    wav: Array<[string, string]>;
    bmp: Array<[string, string]>;
    bpmDef: Array<[string, number]>;
    stopDef: Array<[string, number]>;
    custom: Array<[string, string]>;
  } | null;
  bgaEvents: Array<{ measure: number; fraction: number; layer: string; bmpKey: string }>;
  /** Objects on channels the editor does not model, kept verbatim. */
  extraObjects: Array<{ measure: number; fraction: number; channel: string; value: string }>;
  /** Editor-only data kept in the .bms.meta sidecar. */
  meta: {
    gridSnapOverrides: Array<[number, number]>;
    minLnLength: number;
    bookmarks: Array<{ measure: number; name: string; color: string | null }>;
    customColors: Array<[string, string]>;
    /** Groups with their member notes as position keys (ids change on every load). */
    noteGroups: Array<{ id: string; name: string; color: string | null; noteKeys: string[] }>;
  };
}

export interface SnapshotOptions {
  /** Also record beat / endBeat / measure / fraction / endMeasure / endFraction / sourceBgmLine per note. */
  detail?: boolean;
  /**
   * Turn every keysound layer into a note of its own (as a reopened file has
   * them): 'bgm' layers become BGM notes (bgmChannel null), 'invisible' layers
   * invisible notes on the same lane.
   */
  expandLayers?: boolean;
}

const r9 = (x: number): number => Math.round(x * 1e9) / 1e9;
const cmp = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);
const sortedEntries = <V>(m: Map<string, V> | undefined): Array<[string, V]> =>
  [...(m ?? new Map<string, V>())].sort((a, b) => cmp(a[0], b[0]));

const HEADER_SCALARS = [
  'player', 'genre', 'title', 'subtitle', 'artist', 'subartist', 'bpm', 'playlevel', 'rank', 'total',
  'difficulty', 'stagefile', 'banner', 'backbmp', 'lntype', 'lnobj',
] as const;

function noteSnapOrder(a: NoteSnap, b: NoteSnap): number {
  return cmp(a.tick, b.tick)
    || cmp(a.column, b.column)
    || cmp(a.bgmChannel ?? -1, b.bgmChannel ?? -1)
    || cmp(a.keysound, b.keysound)
    || cmp(a.noteType, b.noteType)
    || cmp(a.endTick ?? -1, b.endTick ?? -1);
}

/**
 * Normalised, JSON-serialisable view of what the editor shows right now
 * (`useEditorStore`): notes, timing, headers, kept channels, sidecar data.
 * Fractions are rounded to 1e-9.
 */
export function snapshot(options: SnapshotOptions = {}): Snapshot {
  const s = useEditorStore.getState();
  const notes: NoteSnap[] = [];
  for (const n of s.notes) {
    const tick = n.tick ?? Math.round(n.beat * 960);
    const endTick = n.endTick ?? (n.endBeat !== undefined ? Math.round(n.endBeat * 960) : null);
    const layers = n.additionalKeysounds ?? [];
    const snap: NoteSnap = {
      column: n.column ?? '',
      noteType: n.noteType ?? 'playable',
      tick,
      endTick,
      keysound: n.keysound ?? '00',
      bgmChannel: n.noteType === 'bgm' ? (n.bgmChannel ?? null) : null,
    };
    if (!options.expandLayers && layers.length > 0) {
      snap.layers = layers.map((l) => `${l.type}:${l.keysound}`).sort();
    }
    if (options.detail) {
      snap.beat = r9(n.beat);
      snap.endBeat = n.endBeat !== undefined ? r9(n.endBeat) : null;
      snap.measure = n.measure;
      snap.fraction = typeof n.fraction === 'number' ? r9(n.fraction) : n.fraction;
      snap.endMeasure = n.endMeasure ?? null;
      snap.endFraction = typeof n.endFraction === 'number' ? r9(n.endFraction) : null;
      snap.sourceBgmLine = n.sourceBgmLine ?? null;
    }
    notes.push(snap);
    if (options.expandLayers) {
      for (const l of layers) {
        notes.push({
          column: l.type === 'bgm' ? '' : (n.column ?? ''),
          noteType: l.type,
          tick,
          endTick: null,
          keysound: l.keysound,
          bgmChannel: null,
        });
      }
    }
  }
  notes.sort(noteSnapOrder);

  const h = s.headers;
  const keys = notePositionKeys(s.notes);
  const keyById = new Map(s.notes.map((n, i) => [n.id, keys[i]]));
  const chart = s.editableChart;

  return {
    keyMode: s.keyMode,
    hasUnsavedChanges: s.hasUnsavedChanges,
    notes,
    bpmChanges: s.bpmChanges
      .map((b) => ({ measure: b.measure, fraction: r9(b.fraction), bpm: b.bpm }))
      .sort((a, b) => cmp(a.measure, b.measure) || cmp(a.fraction, b.fraction) || cmp(a.bpm, b.bpm)),
    stopEvents: s.stopEvents
      .map((e) => ({ measure: e.measure, fraction: r9(e.fraction), duration: e.duration }))
      .sort((a, b) => cmp(a.measure, b.measure) || cmp(a.fraction, b.fraction) || cmp(a.duration, b.duration)),
    timeSignatures: [...s.timeSignatures].map(([m, size]): [number, number] => [m, size]).sort((a, b) => cmp(a[0], b[0])),
    headers: h
      ? {
        scalars: HEADER_SCALARS
          .filter((k) => h[k] !== undefined && h[k] !== null)
          .map((k): [string, string | number] => [k, h[k] as string | number]),
        wav: sortedEntries(h.wav),
        bmp: sortedEntries(h.bmp),
        bpmDef: sortedEntries(h.bpmDef),
        stopDef: sortedEntries(h.stopDef),
        custom: sortedEntries(h.custom),
      }
      : null,
    bgaEvents: (chart?.bgaEvents ?? [])
      .map((e) => ({ measure: e.measure, fraction: r9(e.fraction), layer: e.layer, bmpKey: e.bmpKey }))
      .sort((a, b) => cmp(a.measure, b.measure) || cmp(a.fraction, b.fraction) || cmp(a.layer, b.layer) || cmp(a.bmpKey, b.bmpKey)),
    extraObjects: (chart?.extraObjects ?? [])
      .map((o) => ({ measure: o.measure, fraction: r9(o.fraction), channel: o.channel, value: o.value }))
      .sort((a, b) => cmp(a.measure, b.measure) || cmp(a.channel, b.channel) || cmp(a.fraction, b.fraction) || cmp(a.value, b.value)),
    meta: {
      gridSnapOverrides: [...s.gridSnapOverrides].map(([m, v]): [number, number] => [m, v]).sort((a, b) => cmp(a[0], b[0])),
      minLnLength: s.minLnLength,
      bookmarks: s.bookmarks
        .map((b) => ({ measure: b.measure, name: b.name, color: b.color ?? null }))
        .sort((a, b) => cmp(a.measure, b.measure) || cmp(a.name, b.name)),
      customColors: Object.entries(s.customColors ?? {})
        .filter((e): e is [string, string] => typeof e[1] === 'string')
        .sort((a, b) => cmp(a[0], b[0])),
      noteGroups: s.noteGroups
        .map((g) => ({
          id: g.id,
          name: g.name,
          color: g.color ?? null,
          noteKeys: g.noteIds.map((id) => keyById.get(id) ?? `missing:${id}`).sort(),
        }))
        .sort((a, b) => cmp(a.id, b.id)),
    },
  };
}

export interface DiffOptions {
  /**
   * Paths to leave out: a top-level key ('hasUnsavedChanges', 'meta',
   * 'extraObjects', ...), a sub-key ('headers.bpmDef', 'meta.bookmarks') or a
   * note field ('notes.bgmChannel', 'notes.layers').
   */
  ignore?: string[];
  /** Cap on reported lines per section (default 25); the rest is summarised. */
  maxPerSection?: number;
}

function multisetDiff(label: string, a: unknown[], b: unknown[], max: number, out: string[]): void {
  const count = new Map<string, number>();
  for (const x of a) { const k = JSON.stringify(x); count.set(k, (count.get(k) ?? 0) + 1); }
  for (const x of b) { const k = JSON.stringify(x); count.set(k, (count.get(k) ?? 0) - 1); }
  const lines: string[] = [];
  for (const [k, c] of count) {
    if (c > 0) lines.push(`${label}: only in A${c > 1 ? ` (x${c})` : ''}: ${k}`);
    else if (c < 0) lines.push(`${label}: only in B${c < -1 ? ` (x${-c})` : ''}: ${k}`);
  }
  if (lines.length === 0 && a.length !== b.length) lines.push(`${label}: length ${a.length} != ${b.length}`);
  out.push(...lines.slice(0, max));
  if (lines.length > max) out.push(`${label}: ... ${lines.length - max} more differences`);
}

/**
 * Human-readable differences between two snapshots; [] when they are equal.
 * Lists are compared as multisets (what is only in A, what is only in B).
 */
export function diffSnapshots(a: Snapshot, b: Snapshot, options: DiffOptions = {}): string[] {
  const ignore = new Set(options.ignore ?? []);
  const max = options.maxPerSection ?? 25;
  const out: string[] = [];
  const skip = (path: string) => ignore.has(path);

  if (!skip('keyMode') && a.keyMode !== b.keyMode) out.push(`keyMode: ${a.keyMode} != ${b.keyMode}`);
  if (!skip('hasUnsavedChanges') && a.hasUnsavedChanges !== b.hasUnsavedChanges) {
    out.push(`hasUnsavedChanges: ${a.hasUnsavedChanges} != ${b.hasUnsavedChanges}`);
  }

  if (!skip('notes')) {
    const dropped = [...ignore].filter((p) => p.startsWith('notes.')).map((p) => p.slice(6));
    const strip = (n: NoteSnap): Record<string, unknown> => {
      const copy: Record<string, unknown> = { ...n };
      for (const f of dropped) delete copy[f];
      return copy;
    };
    multisetDiff('notes', a.notes.map(strip), b.notes.map(strip), max, out);
  }
  for (const key of ['bpmChanges', 'stopEvents', 'timeSignatures', 'bgaEvents', 'extraObjects'] as const) {
    if (!skip(key)) multisetDiff(key, a[key], b[key], max, out);
  }

  if (!skip('headers')) {
    if (!a.headers || !b.headers) {
      if (a.headers !== b.headers) out.push(`headers: ${a.headers ? 'present' : 'null'} != ${b.headers ? 'present' : 'null'}`);
    } else {
      for (const key of ['scalars', 'wav', 'bmp', 'bpmDef', 'stopDef', 'custom'] as const) {
        if (!skip(`headers.${key}`)) multisetDiff(`headers.${key}`, a.headers[key], b.headers[key], max, out);
      }
    }
  }

  if (!skip('meta')) {
    if (!skip('meta.minLnLength') && a.meta.minLnLength !== b.meta.minLnLength) {
      out.push(`meta.minLnLength: ${a.meta.minLnLength} != ${b.meta.minLnLength}`);
    }
    for (const key of ['gridSnapOverrides', 'bookmarks', 'customColors', 'noteGroups'] as const) {
      if (!skip(`meta.${key}`)) multisetDiff(`meta.${key}`, a.meta[key], b.meta[key], max, out);
    }
  }
  return out;
}

/**
 * Checks the store's notes for states the editor should never be in.
 * Every line starts with a category: [tick] [beat-tick] [mf-tick] [ln]
 * [dup] (two lane notes of one type on the same tick and lane) [ln-overlap]
 * (a playable note inside, or on the end tick of, a long note in its lane)
 * [bgm-lane] (two BGM notes on the same tick and lane) [hidden-lane] (a lane
 * the key mode does not show; legitimate after a key mode switch) [keysound].
 * [] when nothing is off.
 */
export function checkInvariants(): string[] {
  const s = useEditorStore.getState();
  const out: string[] = [];
  const converter = createBeatConverter(s.timeSignatures);
  const lanes = new Set(getLaneIds(s.keyMode));
  const base62 = isBase62Headers(s.headers);
  const laneSeen = new Map<string, string>();
  const bgmSeen = new Map<string, string>();
  const spans = new Map<string, Array<{ id: string; from: number; to: number }>>();
  const at = (n: EditableBMSNote) => `${n.id} (${n.noteType} ${n.column || 'BGM' + (n.bgmChannel ?? '')} tick ${n.tick})`;

  for (const n of s.notes) {
    if (!Number.isInteger(n.tick) || n.tick < 0) out.push(`[tick] ${at(n)}: tick is not a non-negative integer`);
    if (Math.abs(n.beat * 960 - n.tick) > 0.5 + 1e-6) out.push(`[beat-tick] ${at(n)}: beat ${n.beat} is not tick ${n.tick}`);
    if (typeof n.measure === 'number' && typeof n.fraction === 'number') {
      const mfBeat = converter.mfToBeat(n.measure, n.fraction);
      if (n.fraction < 0 || n.fraction >= 1 || Math.abs(mfBeat * 960 - n.tick) > 0.5 + 1e-3) {
        out.push(`[mf-tick] ${at(n)}: measure ${n.measure} fraction ${n.fraction} is beat ${mfBeat}, tick says ${n.tick / 960}`);
      }
    }
    const isLn = n.endTick !== undefined || n.endBeat !== undefined;
    if (isLn) {
      if (n.endTick === undefined || n.endBeat === undefined) out.push(`[ln] ${at(n)}: endTick ${n.endTick} / endBeat ${n.endBeat} (one is missing)`);
      else if (Math.abs(n.endBeat * 960 - n.endTick) > 0.5 + 1e-6) out.push(`[ln] ${at(n)}: endBeat ${n.endBeat} is not endTick ${n.endTick}`);
      const endTick = n.endTick ?? Math.round((n.endBeat ?? n.beat) * 960);
      if (endTick <= n.tick) out.push(`[ln] ${at(n)}: ends at tick ${endTick}, not after its start`);
      if (n.noteType !== 'playable' || !n.column) out.push(`[ln] ${at(n)}: only playable lane notes can be long`);
    }
    if (n.noteType === 'bgm') {
      const key = `${n.tick}:${n.bgmChannel ?? 0}`;
      const other = bgmSeen.get(key);
      if (other) out.push(`[bgm-lane] ${at(n)} shares its BGM lane and tick with ${other}`);
      else bgmSeen.set(key, n.id);
    } else {
      if (!n.column) out.push(`[hidden-lane] ${at(n)}: lane note without a column`);
      else if (!lanes.has(n.column)) out.push(`[hidden-lane] ${at(n)}: lane ${n.column} is not shown in ${s.keyMode}`);
      const key = `${n.tick}:${n.column}:${n.noteType}`;
      const other = laneSeen.get(key);
      if (other) out.push(`[dup] ${at(n)} is on top of ${other}`);
      else laneSeen.set(key, n.id);
      if (n.noteType === 'playable' && n.column) {
        const endTick = n.endTick ?? (n.endBeat !== undefined ? Math.round(n.endBeat * 960) : n.tick);
        let list = spans.get(n.column);
        if (!list) { list = []; spans.set(n.column, list); }
        list.push({ id: n.id, from: n.tick, to: endTick });
      }
    }
    if (n.keysound && n.keysound !== canonicalObjectId(n.keysound, base62)) {
      out.push(`[keysound] ${at(n)}: keysound ${n.keysound} is not canonical`);
    }
  }
  for (const [column, list] of spans) {
    list.sort((a, b) => a.from - b.from || a.to - b.to);
    // The long note reaching furthest so far. A note starting exactly on its
    // end tick counts too: the writer has to shorten that end (and warns).
    let open: { id: string; from: number; to: number } | null = null;
    for (const span of list) {
      if (open && span.from > open.from && span.from <= open.to) {
        out.push(`[ln-overlap] lane ${column}: ${span.id} (tick ${span.from}) lies within long note ${open.id} (ticks ${open.from}-${open.to})`);
      }
      if (span.to > span.from && (!open || span.to > open.to)) open = span;
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Small helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Seeded PRNG (mulberry32): returns a function giving floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max] from a PRNG. */
export function randInt(rand: () => number, min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

/** One element of a non-empty list from a PRNG. */
export function pick<T>(rand: () => number, list: readonly T[]): T {
  return list[Math.floor(rand() * list.length)];
}

const REPO_ROOT = resolve(__dirname, '..', '..');

/** Bytes of a file in the repository, e.g. readRepoFile('tests/e2e/fixtures/test-chart.bms'). */
export function readRepoFile(relativePath: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(REPO_ROOT, relativePath)));
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Index of the first differing byte, -1 when equal (a length difference counts at the shorter length). */
export function firstByteDiff(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}

export interface BmsDataLine {
  /** 1-based line number in the text. */
  line: number;
  measure: number;
  /** Channel as written (two characters). */
  channel: string;
  /** Text after the colon, trimmed. */
  data: string;
  /** Index of this line among the lines of the same measure and channel (0 = first; the BGM column for channel 01). */
  lineIndex: number;
}

export interface BmsObjectRef {
  measure: number;
  channel: string;
  lineIndex: number;
  /** Slot of the object and the number of slots on its line: position = slot / slots of the measure. */
  slot: number;
  slots: number;
  fraction: number;
  /** Two-character object id as written. */
  value: string;
}

export interface ParsedBmsText {
  /** Lines starting with '#' that are not channel data, trimmed (headers, definitions, commands). */
  headerLines: string[];
  dataLines: BmsDataLine[];
  /** #xxx02 measure lengths: [measure, text after the colon]. */
  measureLengths: Array<[number, string]>;
  /** Every non-00 object of every data line except channel 02, in file order. */
  objects: BmsObjectRef[];
}

/** Splits BMS text into header lines and channel lines / objects, for line and byte level checks. */
export function parseBmsText(text: string): ParsedBmsText {
  const headerLines: string[] = [];
  const dataLines: BmsDataLine[] = [];
  const measureLengths: Array<[number, string]> = [];
  const objects: BmsObjectRef[] = [];
  const perSlot = new Map<string, number>();
  text.split(/\r\n|\r|\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line.startsWith('#')) return;
    const m = /^#(\d{3})([0-9A-Za-z]{2}):(.*)$/.exec(line);
    if (!m) { headerLines.push(line); return; }
    const measure = Number(m[1]);
    const channel = m[2];
    const data = m[3].trim();
    if (channel === '02') { measureLengths.push([measure, data]); return; }
    const key = `${measure}:${channel.toUpperCase()}`;
    const lineIndex = perSlot.get(key) ?? 0;
    perSlot.set(key, lineIndex + 1);
    dataLines.push({ line: i + 1, measure, channel, data, lineIndex });
    const slots = Math.floor(data.length / 2);
    for (let k = 0; k < slots; k++) {
      const value = data.slice(k * 2, k * 2 + 2);
      if (value !== '00') objects.push({ measure, channel, lineIndex, slot: k, slots, fraction: k / slots, value });
    }
  });
  return { headerLines, dataLines, measureLengths, objects };
}

/**
 * Objects of a BMS text as sorted strings "mmm cc @fraction = value" (channel
 * upper-cased; add `withLine` to tell the lines of one measure and channel
 * apart, i.e. the BGM columns): compare two saves with diffLists().
 */
export function bmsObjectList(text: string, withLine = false): string[] {
  return parseBmsText(text).objects
    .map((o) => `${String(o.measure).padStart(3, '0')} ${o.channel.toUpperCase()}${withLine ? `#${o.lineIndex}` : ''} @${r9(o.fraction)} = ${o.value}`)
    .sort();
}

/** Multiset difference of two string lists: "- x" only in a, "+ x" only in b. [] when equal. */
export function diffLists(a: readonly string[], b: readonly string[]): string[] {
  const count = new Map<string, number>();
  for (const x of a) count.set(x, (count.get(x) ?? 0) + 1);
  for (const x of b) count.set(x, (count.get(x) ?? 0) - 1);
  const out: string[] = [];
  for (const [k, c] of count) {
    for (let i = 0; i < c; i++) out.push(`- ${k}`);
    for (let i = 0; i < -c; i++) out.push(`+ ${k}`);
  }
  return out;
}

/** Line-level multiset difference of two texts (line ends ignored): "- line" only in a, "+ line" only in b. */
export function diffTextLines(a: string, b: string): string[] {
  const lines = (s: string) => s.split(/\r\n|\r|\n/);
  return diffLists(lines(a), lines(b));
}
