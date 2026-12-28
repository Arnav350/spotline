import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import type {
  Show,
  Formation,
  Performer,
  Prop,
  PerformerPosition,
  PropPosition,
  StageConfig,
  SelectableItem,
  HistoryEntry,
  HistorySnapshot,
  HistoryPatch,
  ArrayPatchEntry,
  Shape,
  PerformerGroup,
  AudioSegment,
  Song,
  ShowMemberRole,
} from '../lib/types';
import { supabase, isSupabaseConfigured, must } from '../lib/supabase';
import { hungarian } from '../lib/hungarian';
import { DEFAULT_MAX_TRANSITION_SPEED } from '../lib/formationMetrics';
import { colors } from '../lib/theme';
import { compareFormations, reindexFormations } from '../lib/formationOrder';
import type { Ordered } from '../lib/formationOrder';
import { APP_COLORS } from '../lib/colors';
import { changedFields, hasUnsaved, noteLocalChange, noteRemoteChange, noteDatabaseRow, queueDelete, resetSaved, saveChanges, wasJustDeleted, withoutUnsaved, LIST_KEYS } from '../lib/showSync';
import type { ListKey, SharedData } from '../lib/showSync';
import { bpmAt, compareSongs, songAt, MIN_SONG_LENGTH } from '../lib/songs';
import { cancelsOut, continuesTyping, describeStep } from '../lib/historySteps';


interface SpotlineClipboardItem {
  type: 'performer' | 'prop';
  name: string;
  color: string;
  shape: Shape;
  size?: number;
  x: number;
  y: number;
  departurePath?: { cpDx: number; cpDy: number };
}
let _memClipboard: SpotlineClipboardItem[] | null = null;
// Stage dimensions the clipboard items were copied from, so paste can rescale
// proportionally into a differently-sized stage instead of reusing raw coordinates.
let _memClipboardStage: { width: number; height: number } | null = null;

const DEFAULT_STAGE: StageConfig = {
  width: 60,
  height: 40,
  divisionsX: 5,
  divisionsY: 5,
  subdivisionsX: 2,
  subdivisionsY: 2,
  unit: 'ft',
  maxTransitionSpeed: DEFAULT_MAX_TRANSITION_SPEED,
};


export interface CollaboratorState {
  user_id: string;
  name: string;
  color: string;
  active_formation_id?: string | null;
}

interface ToastAction { label: string; run: () => void }

interface ShowState {
  show: Show | null;
  formations: Formation[];
  performers: Performer[];
  props: Prop[];
  performerPositions: Record<string, PerformerPosition>;
  propPositions: Record<string, PropPosition>;
  activeFormationId: string | null;
  selectedItem: SelectableItem;
  selectedItemIds: string[];
  // Local-only (never persisted or broadcast) multi-selection of formations in the timeline,
  // separate from activeFormationId — which keeps driving the stage canvas, panel fields,
  // playback, and collaborator presence exactly as it always has. Shift-click range-selects
  // from activeFormationId (the anchor) to the clicked one. A plain click clears this back
  // to empty.
  selectedFormationIds: string[];
  performerPaths: Record<string, { cpDx: number; cpDy: number }>;
  audioSegments: AudioSegment[];
  selectedAudioSegmentId: string | null;
  songs: Song[];
  // False when songs couldn't be loaded: they can't be saved either, so adding is turned off.
  songsAvailable: boolean;
  // Folded songs are a personal view setting, remembered in this browser only.
  foldedSongIds: string[];
  // Kept up to date by the timeline, for the song list.
  currentSongId: string | null;
  trackLength: number;
  audioVolume: number;
  audioMuted: boolean;
  performerGroups: PerformerGroup[];
  // Toggled from the "Stage balance" metric — shows the formation's center-of-mass vs. the stage center on canvas.
  showBalanceOverlay: boolean;
  setBalanceOverlay: (open: boolean) => void;
  viewMode: '2d' | '3d';
  isLoading: boolean;
  loadError: 'failed' | 'missing' | null; // why the show couldn't be opened
  collaborators: CollaboratorState[];
  localUserId: string;
  localUserName: string;
  localUserColor: string;
  currentUserRole: ShowMemberRole | null;
  toasts: Array<{ id: string; message: string; type: 'info' | 'success' | 'warning' | 'error'; actions?: ToastAction[] }>;
  realtimeConnected: boolean;
  history: HistoryEntry[];
  historyIndex: number;
  isSaving: boolean;
  saveFailed: boolean; // saving keeps failing, and there are changes only this tab has

  loadShow: (showId: string, opts?: { silent?: boolean }) => Promise<void>;
  createShow: () => Promise<string>;
  setLocalUser: (id: string, name: string, color: string) => void;
  updateShowTitle: (title: string) => void;
  updateShowBpm: (bpm: number | undefined) => void;
  updateStageConfig: (config: Partial<StageConfig>) => void;

  addFormation: () => void;
  addFormationAfter: (id: string) => void;
  addStartFormation: () => void;
  duplicateFormation: (id: string) => void;
  deleteFormation: (id: string) => Promise<void>;
  deleteFormations: (ids: string[]) => Promise<void>;
  setSelectedFormationIds: (ids: string[]) => void;
  selectFormationRange: (id: string) => void;
  updateFormation: (id: string, updates: Partial<Formation>) => void;
  reorderFormations: (sourceIndex: number, destIndex: number) => void;
  resetFormationToPrev: (id: string) => void;
  pastePositionsToFormation: (id: string, positions: { performers: Record<string, { x: number; y: number }>; props: Record<string, { x: number; y: number }> }) => void;
  pendingTransitionDuration: number | null;
  setActiveFormation: (id: string, transitionDuration?: number) => void;

  // Playback / animation state
  isPlaying: boolean;
  isAnimating: boolean;
  rawAnimProgress: number;
  animFromFormationId: string | null;
  setIsPlaying: (playing: boolean) => void;
  setAnimationState: (fromId: string, progress: number) => void;
  setRawAnimProgress: (p: number) => void;
  endAnimation: () => void;

  addPerformer: () => void;
  deletePerformer: (id: string) => Promise<void>;
  updatePerformer: (id: string, updates: Partial<Performer>) => void;
  movePerformer: (performerId: string, formationId: string, x: number, y: number) => void;
  bulkSetPerformerPositions: (formationId: string, updates: { id: string; x: number; y: number }[]) => void;
  reorderPerformers: (sourceIndex: number, destIndex: number) => void;

  addProp: () => void;
  deleteProp: (id: string) => Promise<void>;
  updateProp: (id: string, updates: Partial<Prop>) => void;
  moveProp: (propId: string, formationId: string, x: number, y: number) => void;
  reorderProps: (sourceIndex: number, destIndex: number) => void;

  setSelectedItem: (item: SelectableItem) => void;
  setSelectedItemIds: (ids: string[]) => void;
  toggleItemSelected: (id: string) => void;
  selectAllItems: () => void;
  copySelectedPerformers: () => void;
  pastePerformers: () => void;

  nudgeSelected: (dx: number, dy: number) => void;

  setPerformerPath: (performerId: string, fromFormationId: string, toFormationId: string, cpDx: number, cpDy: number) => void;
  clearPerformerPath: (performerId: string, fromFormationId: string, toFormationId: string) => void;
  optimizeFormationTransition: (fromFormationId: string, toFormationId: string) => void;
  arrangeSelectedPerformers: (shape: 'line-h' | 'line-v' | 'circle' | 'grid') => void;
  mirrorSelectedPerformers: (axis: 'horizontal' | 'vertical') => void;
  rotateSelectedPerformers: (degrees: 90 | 180 | 270) => void;
  swapPerformersAcrossRange: (performerIdA: string, performerIdB: string, fromFormationId: string, toFormationId: string) => void;

  addPerformerGroup: () => void;
  deletePerformerGroup: (id: string) => Promise<void>;
  updatePerformerGroup: (id: string, updates: Partial<PerformerGroup>) => void;
  reorderPerformerGroups: (sourceIndex: number, destIndex: number) => void;
  assignPerformerToGroup: (performerId: string, groupId: string | null) => void;

  setAudioVolume: (v: number) => void;
  setAudioMuted: (m: boolean) => void;

  addAudioSegment: () => void;
  updateAudioSegment: (id: string, changes: Partial<AudioSegment>) => void;
  deleteAudioSegment: (id: string) => Promise<void>;
  setSelectedAudioSegment: (id: string | null) => void;
  reorderAudioSegments: (sourceIndex: number, destIndex: number) => void;

  addSongAt: (t: number) => void;
  updateSong: (id: string, changes: Partial<Song>) => void;
  deleteSong: (id: string) => void;
  toggleSongFolded: (id: string) => void;
  foldAllSongs: () => void;
  unfoldAllSongs: () => void;

  setViewMode: (mode: '2d' | '3d') => void;

  undo: () => void;
  redo: () => void;
  jumpToHistory: (id: string | null) => void;
  captureSnapshot: () => void;
  pushHistory: () => void;
  beginHistoryGroup: () => void;
  endHistoryGroup: () => void;

  uploadMusic: (file: File) => Promise<void>;
  removeMusic: () => void;

  addToast: (message: string, type?: 'info' | 'success' | 'warning' | 'error', actions?: ToastAction[]) => void;
  removeToast: (id: string) => void;
  setRealtimeConnected: (connected: boolean) => void;
  setCurrentUserRole: (role: ShowMemberRole | null) => void;

  isPublicView: boolean;
  loadPublicShow: (token: string) => Promise<void>;
}

// Sorts by order_index, backfilling it by array position for rows saved before
// the column existed (order_index undefined) so old shows still get a stable order.
function withOrderIndex<T extends { order_index?: number }>(items: T[]): (T & { order_index: number })[] {
  return items
    .slice()
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
    .map((item, i) => ({ ...item, order_index: item.order_index ?? i })) as (T & { order_index: number })[];
}

function resolveSelectedItem(performers: Performer[], props: Prop[], ids: string[]): SelectableItem {
  if (ids.length !== 1) return null;
  const id = ids[0];
  if (performers.some(p => p.id === id)) return { type: 'performer', id };
  if (props.some(p => p.id === id)) return { type: 'prop', id };
  return null;
}

const MAX_HISTORY = 50;

// Calls a sender installed by useRealtimeSync, if live sync is running.
function broadcast(name: string, ...args: unknown[]) {
  (window as any)[`__spotlineBroadcast${name}`]?.(...args);
}

let saveTimeout: ReturnType<typeof setTimeout> | null = null;
let nudgeHistoryTimeout: ReturnType<typeof setTimeout> | null = null;
// PostgREST caps rows per request (Supabase's default project setting is 1000). For a show
// with enough performers/formations that performer_positions or prop_positions exceeds that
// cap, a plain .select('*').in('formation_id', ids) silently comes back truncated — some rows
// just missing, with no error — which is what made performers vanish or flicker only on
// larger shows. Page with .range() so everything actually gets fetched.
// Order by id so rows keep a stable position across pages and none are skipped or repeated.
export async function fetchAllByFormationIds<T>(table: string, formationIds: string[]): Promise<T[]> {
  if (formationIds.length === 0) return [];
  const PAGE_SIZE = 1000;
  const rows: T[] = [];
  let from = 0;
  while (true) {
    const data = must(await supabase.from(table).select('*').in('formation_id', formationIds).order('id').range(from, from + PAGE_SIZE - 1)) ?? [];
    rows.push(...(data as T[]));
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return rows;
}

// The database refuses changes from viewers, so there's no point sending any.
const cannotSave = (s: ShowState) => s.currentUserRole === 'viewer' && isSupabaseConfigured();

// Saves run one at a time, so an older one can't land on top of a newer one.
let dbQueue: Promise<unknown> = Promise.resolve();
let dbQueueLength = 0;
function enqueueSave(work: () => Promise<void>): Promise<void> {
  // Wait for the previous one, but not forever — a hung request mustn't block saving.
  const run = dbQueueLength === 0
    ? work()
    : Promise.race([dbQueue, new Promise(resolve => setTimeout(resolve, 10_000))]).then(work);
  dbQueueLength++;
  const settled = run.catch(() => {}).then(() => { dbQueueLength--; });
  dbQueue = settled;
  return run;
}

// Failed changes stay unsaved, so saving again retries them. A failure is often just a
// collaborator's new formation not having reached the database yet.
const MAX_SAVE_RETRIES = 5;
const FAILING_RETRY_MS = 10_000;
let failedSaves = 0;
// A reload was put off because it would have replaced changes that aren't saved yet.
let reloadOnceSaved = false;
function resetSaveFailures() {
  failedSaves = 0;
  reloadOnceSaved = false;
  if (useShowStore.getState().saveFailed) useShowStore.setState({ saveFailed: false });
}
function handleSaveResult(ok: boolean) {
  if (ok) {
    const reload = reloadOnceSaved;
    resetSaveFailures();
    // Something may have changed while that was saving, such as a collaborator putting back a
    // row we were deleting.
    const state = useShowStore.getState();
    if (!saveTimeout && hasUnsaved(state)) scheduleAutoSave(state);
    if (reload && state.show) state.loadShow(state.show.id, { silent: true });
    return;
  }
  failedSaves++;
  const failing = failedSaves > MAX_SAVE_RETRIES;
  if (failing) useShowStore.setState({ saveFailed: true });
  if (!saveTimeout) scheduleAutoSave(useShowStore.getState(), failing ? FAILING_RETRY_MS : 2000);
}

// A save can fail because we were made a viewer, or removed, while the show was open. Retrying
// won't help then, so go back to what's saved and say why. Returns whether that's what happened.
async function lostEditAccess(showId: string): Promise<boolean> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return false;
    const member = must(await supabase.from('show_members').select('role').eq('show_id', showId).eq('user_id', session.user.id).maybeSingle());
    const state = useShowStore.getState();
    if ((member && member.role !== 'viewer') || state.show?.id !== showId) return false;
    useShowStore.setState({ currentUserRole: 'viewer' });
    if (saveTimeout) clearTimeout(saveTimeout);
    saveTimeout = null;
    resetSaved(state);
    resetSaveFailures();
    state.addToast(member
      ? "You can only view this show now, so your last changes weren't saved."
      : "You no longer have access to this show, so your last changes weren't saved.", 'error');
    // Not awaited: loading waits for the save that called this to finish.
    void state.loadShow(showId, { silent: !!member });
    return true;
  } catch {
    return false;
  }
}

// Deletes rows already removed from the store: from the database on the next save, and from
// collaborators' screens now. Formation deletes have their own broadcast.
function removeRows(key: ListKey, ids: string[]) {
  if (!isSupabaseConfigured() || ids.length === 0) return;
  queueDelete(key, ids);
  if (key !== 'formations') broadcast('RowsDelete', key, ids);
}

function removedIds(prev: ShowState, changes: Partial<ShowState>, key: ListKey): string[] {
  const next = changes[key];
  if (!next) return [];
  const nextIds = new Set(next.map(x => x.id));
  return prev[key].map(x => x.id).filter(id => !nextIds.has(id));
}

function scheduleAutoSave(state: ShowState, delay = 800) {
  if (!state.show || cannotSave(state)) return;
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    saveTimeout = null;
    useShowStore.getState().persistAll();
  }, delay);
}

// Called when the page is about to unload/hide — without this, a pending debounced
// autosave (e.g. right after editing a field then refreshing) is silently dropped.
export function flushPendingAutoSave() {
  if (!saveTimeout && dbQueueLength === 0) return;
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = null;
  const state = useShowStore.getState();
  if (cannotSave(state)) return;
  // Skips the queue: a closing page can't wait for a save that's still running.
  if (isSupabaseConfigured()) saveChanges(state, true).then(handleSaveResult);
  else state.persistAll();
}

// Rows collaborators have edited, and when. Undoing our own "add" must not delete their work.
const editedByOthers = new Map<string, number>();
export const noteEditedByOthers = (ids: string[]) => ids.forEach(id => editedByOthers.set(id, Date.now()));

// Individual fields, positions and curves collaborators have changed, as "<key> <id> [field]".
const changedByOthers = new Set<string>();
function noteChangedByOthers(prev: ShowState, next: ShowState) {
  for (const key of LIST_KEYS) {
    if (prev[key] === next[key]) continue;
    const before = new Map((prev[key] as { id: string }[]).map(x => [x.id, x]));
    for (const x of next[key] as { id: string }[]) {
      const old = before.get(x.id);
      if (!old || old === x) continue;
      for (const field of Object.keys(changedFields(old, x) ?? {})) changedByOthers.add(`${key} ${x.id} ${field}`);
    }
  }
  for (const key of ['performerPositions', 'propPositions', 'performerPaths'] as const) {
    if (prev[key] === next[key]) continue;
    for (const k of new Set([...Object.keys(prev[key]), ...Object.keys(next[key])])) {
      if (prev[key][k] !== next[key][k]) changedByOthers.add(`${key} ${k}`);
    }
  }
}

// Every change that comes from someone else goes through here, so it's never mistaken for ours
// when saving, or when recording what our next undo should revert.
export function applyRemote(update: (s: ShowState) => Partial<ShowState>) {
  const prev = useShowStore.getState();
  const changes = update(prev);
  useShowStore.setState({ ...changes, ...fixSelection(prev, changes) });
  const next = useShowStore.getState();
  noteRemoteChange(prev, next);
  noteChangedByOthers(prev, next);
  if (historyBaseline) historyBaseline = carryIntoSnapshot(historyBaseline, prev, next);
}

export type CastKey = 'performerGroups' | 'performers' | 'props' | 'audioSegments' | 'songs';
export type CastRow = { id: string; show_id?: string };

// Applies rows a collaborator sent: new ones whole, edited ones as just the changed fields.
export function applyRemoteRows(key: CastKey, rows: CastRow[]) {
  applyRemote(s => {
    const incoming = new Map(rows.map(r => [r.id, r]));
    const list = (s[key] as { id: string }[]).map(x => {
      const row = incoming.get(x.id);
      incoming.delete(x.id);
      if (!row) return x;
      // Songs have no database updates to settle it later, so the newest message wins, even over
      // an edit of ours that isn't saved yet.
      return { ...x, ...(key === 'songs' ? row : withoutUnsaved(key, x, row)) };
    });
    // One without a show id is an edit to a row we no longer have.
    const merged = [...list, ...[...incoming.values()].filter(r => r.show_id)];
    if (key === 'audioSegments') (merged as AudioSegment[]).sort(compareFormations);
    if (key === 'songs') (merged as Song[]).sort(compareSongs);
    return { [key]: merged };
  });
}

// Applies a row the database reported as inserted or updated.
export function applyDatabaseRow(key: ListKey, data: Record<string, unknown>, inserted: boolean) {
  const row = data as unknown as Formation; // stands in for any of the row types
  const sort = (list: Formation[]) => key === 'formations' || key === 'audioSegments' ? list.sort(compareFormations) : list;
  const rowsIn = (s: ShowState) => s[key] as Formation[];
  const local = rowsIn(useShowStore.getState()).find(x => x.id === row.id);
  if (!local) {
    if (inserted && !wasJustDeleted(row.id)) applyRemote(s => ({ [key]: sort([...rowsIn(s), row]) }));
    return;
  }
  const incoming = withoutUnsaved(key, local, row);
  if (!noteDatabaseRow(key, data) || !changedFields(local, { ...local, ...incoming })) return;
  applyRemote(s => ({ [key]: sort(rowsIn(s).map(x => x.id === row.id ? { ...x, ...incoming } : x)) }));
}

export function applyDatabaseShow(row: Record<string, unknown>) {
  const show = useShowStore.getState().show as (Show & { music_storage_path?: string | null }) | null;
  if (!show) return;
  const incoming = withoutUnsaved('show', show, row);
  // Same file: keep our own playback link, since the stored one may have expired.
  if (row.music_storage_path && row.music_storage_path === show.music_storage_path) {
    delete incoming.music_url;
    row = { ...row, music_url: show.music_url };
  }
  noteDatabaseRow('show', row);
  useShowStore.setState({ show: { ...show, ...incoming } });
}

// Removes rows along with their positions and curves.
export function withoutRows(s: SharedData, key: ListKey, ids: string[]): Partial<ShowState> {
  const gone = new Set(ids);
  const keep = <T,>(rec: Record<string, T>, refs: (key: string, value: T) => string[]) =>
    Object.fromEntries(Object.entries(rec).filter(([k, v]) => !refs(k, v).some(id => gone.has(id))));
  return {
    [key]: (s[key] as { id: string }[]).filter(x => !gone.has(x.id)),
    performerPositions: keep(s.performerPositions, (_, p) => [p.performer_id, p.formation_id]),
    propPositions: keep(s.propPositions, (_, p) => [p.prop_id, p.formation_id]),
    performerPaths: keep(s.performerPaths, k => [k.substring(0, 36), k.substring(37, 73), k.substring(74, 110)]),
    ...(key === 'performerGroups'
      ? { performers: s.performers.map(p => p.group_id && gone.has(p.group_id) ? { ...p, group_id: undefined } : p) }
      : {}),
  };
}

// The active formation if it still exists, otherwise the nearest one before it.
function nextActiveFormation(prev: Formation[], next: Formation[], activeId: string | null): string | null {
  if (!activeId || next.some(f => f.id === activeId)) return activeId;
  for (let i = prev.findIndex(f => f.id === activeId) - 1; i >= 0; i--) {
    if (next.some(f => f.id === prev[i].id)) return prev[i].id;
  }
  return next[0]?.id ?? null;
}

// Drops anything selected or open that `changes` removes.
function fixSelection(prev: ShowState, changes: Partial<ShowState>): Partial<ShowState> {
  const fixed: Partial<ShowState> = {};
  const formations = removedIds(prev, changes, 'formations');
  if (formations.length > 0) {
    fixed.activeFormationId = nextActiveFormation(prev.formations, changes.formations!, prev.activeFormationId);
    fixed.selectedFormationIds = prev.selectedFormationIds.filter(id => !formations.includes(id));
  }
  const items = [...removedIds(prev, changes, 'performers'), ...removedIds(prev, changes, 'props')];
  if (items.some(id => prev.selectedItemIds.includes(id) || prev.selectedItem?.id === id)) {
    fixed.selectedItemIds = prev.selectedItemIds.filter(id => !items.includes(id));
    fixed.selectedItem = resolveSelectedItem(prev.performers, prev.props, fixed.selectedItemIds);
  }
  if (removedIds(prev, changes, 'audioSegments').includes(prev.selectedAudioSegmentId ?? '')) fixed.selectedAudioSegmentId = null;
  return fixed;
}

// Delta-based history restore: only revert keys that changed between `from` and `to`,
// leaving keys that remote users may have changed independently untouched.
// Baseline snapshot captured before each local action. Remote changes are carried into it.
let historyBaseline: HistorySnapshot | null = null;
// While a drag is in progress, everything it changes becomes one undo step.
let historyGroupOpen = false;

// Copies what a collaborator just changed into the baseline, so our undo step leaves it out.
function carryIntoSnapshot(base: HistorySnapshot, prev: ShowState, next: ShowState): HistorySnapshot {
  const result = { ...base } as Record<keyof HistorySnapshot, unknown>;
  for (const key of LIST_KEYS) {
    if (prev[key] === next[key]) continue;
    const before = new Map((prev[key] as { id: string }[]).map(x => [x.id, x]));
    const after = new Map((next[key] as { id: string }[]).map(x => [x.id, x]));
    const list = (base[key] as { id: string }[])
      .filter(x => after.has(x.id) || !before.has(x.id))
      .map(x => before.has(x.id) && after.has(x.id) ? { ...x, ...changedFields(before.get(x.id)!, after.get(x.id)!) } : x);
    result[key] = [...list, ...[...after.values()].filter(x => !before.has(x.id))];
  }
  result.formations = [...result.formations as Formation[]].sort(compareFormations);
  result.audioSegments = [...result.audioSegments as AudioSegment[]].sort(compareFormations);
  result.songs = [...result.songs as Song[]].sort(compareSongs);
  for (const key of ['performerPositions', 'propPositions', 'performerPaths'] as const) {
    if (prev[key] === next[key]) continue;
    const rec: Record<string, unknown> = { ...base[key] };
    for (const k of new Set([...Object.keys(prev[key]), ...Object.keys(next[key])])) {
      if (prev[key][k] === next[key][k]) continue;
      if (next[key][k]) rec[k] = next[key][k]; else delete rec[k];
    }
    result[key] = rec;
  }
  return result as HistorySnapshot;
}

function snapshotState(state: ShowState): HistorySnapshot {
  return {
    performers: JSON.parse(JSON.stringify(state.performers)),
    props: JSON.parse(JSON.stringify(state.props)),
    formations: JSON.parse(JSON.stringify(state.formations)),
    performerPositions: JSON.parse(JSON.stringify(state.performerPositions)),
    propPositions: JSON.parse(JSON.stringify(state.propPositions)),
    performerPaths: JSON.parse(JSON.stringify(state.performerPaths)),
    performerGroups: JSON.parse(JSON.stringify(state.performerGroups)),
    audioSegments: JSON.parse(JSON.stringify(state.audioSegments)),
    songs: JSON.parse(JSON.stringify(state.songs)),
  };
}

// Compute what changed between two snapshots. Only changed keys are stored; null means deleted.
function computePatch(from: HistorySnapshot, to: HistorySnapshot): HistoryPatch {
  const patch: HistoryPatch = {};

  // Updates keep only the fields that changed, so undoing one never puts back old copies of
  // fields a collaborator has edited since.
  function fieldChanges<T extends { id: string }>(fromItem: T, toItem: T): Partial<T> {
    const fields: Partial<T> = {};
    for (const k of new Set([...Object.keys(fromItem), ...Object.keys(toItem)]) as Set<string & keyof T>) {
      if (JSON.stringify(fromItem[k]) !== JSON.stringify(toItem[k])) fields[k] = toItem[k];
    }
    return fields;
  }

  function diffArray<T extends { id: string }>(fromArr: T[], toArr: T[]): Record<string, ArrayPatchEntry<T>> | undefined {
    const fromMap = Object.fromEntries(fromArr.map(x => [x.id, x]));
    const toMap = Object.fromEntries(toArr.map(x => [x.id, x]));
    const diff: Record<string, ArrayPatchEntry<T>> = {};
    let changed = false;
    for (const [id, item] of Object.entries(toMap)) {
      if (JSON.stringify(fromMap[id]) !== JSON.stringify(item)) {
        diff[id] = fromMap[id] !== undefined
          ? { op: 'update', data: fieldChanges(fromMap[id], item) }
          : { op: 'insert', data: JSON.parse(JSON.stringify(item)) };
        changed = true;
      }
    }
    for (const id of Object.keys(fromMap)) {
      if (!toMap[id]) { diff[id] = null; changed = true; }
    }
    return changed ? diff : undefined;
  }

  const performers = diffArray(from.performers, to.performers);
  if (performers) patch.performers = performers;
  const props = diffArray(from.props, to.props);
  if (props) patch.props = props;
  // Adding or deleting renumbers everything after it. That's a side effect, not an edit —
  // applyOrderedPatch renumbers anyway — so only record order_index for real reorders.
  function diffOrdered<T extends Ordered>(fromArr: T[], toArr: T[]): Record<string, ArrayPatchEntry<T>> | undefined {
    const diff = diffArray(fromArr, toArr);
    if (!diff) return undefined;
    const toIds = new Set(toArr.map(x => x.id));
    const fromIds = new Set(fromArr.map(x => x.id));
    const keptBefore = fromArr.filter(x => toIds.has(x.id)).map(x => x.id).join();
    const keptAfter = toArr.filter(x => fromIds.has(x.id)).map(x => x.id).join();
    if (keptBefore === keptAfter) {
      for (const [id, entry] of Object.entries(diff)) {
        if (entry?.op !== 'update') continue;
        delete entry.data.order_index;
        if (Object.keys(entry.data).length === 0) delete diff[id];
      }
    }
    return Object.keys(diff).length > 0 ? diff : undefined;
  }

  const formations = diffOrdered(from.formations, to.formations);
  if (formations) patch.formations = formations;
  const audioSegments = diffOrdered(from.audioSegments, to.audioSegments);
  if (audioSegments) patch.audioSegments = audioSegments;
  const performerGroups = diffArray(from.performerGroups, to.performerGroups);
  if (performerGroups) patch.performerGroups = performerGroups;
  const songs = diffArray(from.songs, to.songs);
  if (songs) patch.songs = songs;

  function diffRecord<T>(
    fromRec: Record<string, T>,
    toRec: Record<string, T>,
  ): Record<string, T | null> | undefined {
    const allKeys = new Set([...Object.keys(fromRec), ...Object.keys(toRec)]);
    const changes: Record<string, T | null> = {};
    let hasChanges = false;
    for (const k of allKeys) {
      if (JSON.stringify(fromRec[k]) !== JSON.stringify(toRec[k])) {
        changes[k] = toRec[k] ?? null;
        hasChanges = true;
      }
    }
    return hasChanges ? changes : undefined;
  }

  const pp = diffRecord(from.performerPositions, to.performerPositions);
  if (pp) patch.performerPositions = pp as Record<string, PerformerPosition | null>;

  const prp = diffRecord(from.propPositions, to.propPositions);
  if (prp) patch.propPositions = prp as Record<string, PropPosition | null>;

  const paths = diffRecord(from.performerPaths, to.performerPaths);
  if (paths) patch.performerPaths = paths as Record<string, { cpDx: number; cpDy: number } | null>;

  return patch;
}

function applyArrayPatch<T extends { id: string }>(patch: Record<string, ArrayPatchEntry<T>>, current: T[]): T[] {
  const result: T[] = [];
  for (const item of current) {
    const entry = patch[item.id];
    if (entry === null) continue;       // deleted
    result.push(entry ? { ...item, ...entry.data } : item); // updated or unchanged
  }
  for (const [id, entry] of Object.entries(patch)) {
    // Only re-insert items that A originally created; skip updates to remotely-deleted items.
    if (entry !== null && entry.op === 'insert' && !current.some(x => x.id === id)) {
      result.push(entry.data);
    }
  }
  return result;
}

// order_index is relative to the other items, and collaborators may have added or removed some
// since the patch was recorded — so place by position, then renumber.
function applyOrderedPatch<T extends Ordered>(patch: Record<string, ArrayPatchEntry<T>>, current: T[]): T[] {
  const currentIds = new Set(current.map(x => x.id));
  const merged = applyArrayPatch(patch, current);
  const kept = merged
    .filter(x => currentIds.has(x.id))
    // On a tie, an item the patch moved goes ahead of one it knows nothing about.
    .sort((a, b) => a.order_index - b.order_index || Number(!patch[a.id]) - Number(!patch[b.id]) || compareFormations(a, b));
  const restored = merged.filter(x => !currentIds.has(x.id)).sort(compareFormations);
  for (const x of restored) {
    const offset = kept[0]?.order_index === -1 ? 1 : 0;
    kept.splice(x.order_index === -1 ? 0 : x.order_index + offset, 0, x);
  }
  return reindexFormations(kept);
}

function applyPatch(patch: HistoryPatch, current: ShowState): Partial<ShowState> {
  const result: Partial<ShowState> = {};

  if (patch.performers !== undefined)
    result.performers = applyArrayPatch(patch.performers, current.performers);
  if (patch.props !== undefined)
    result.props = applyArrayPatch(patch.props, current.props);
  if (patch.formations !== undefined)
    result.formations = applyOrderedPatch(patch.formations, current.formations)
      // A collaborator may have changed one of these two since; keep the pair valid.
      .map(f => f.transition_duration > f.duration ? { ...f, transition_duration: f.duration } : f);
  if (patch.audioSegments !== undefined)
    result.audioSegments = applyOrderedPatch(patch.audioSegments, current.audioSegments);
  if (patch.performerGroups !== undefined)
    result.performerGroups = applyArrayPatch(patch.performerGroups, current.performerGroups);
  if (patch.songs !== undefined)
    result.songs = applyArrayPatch(patch.songs, current.songs).sort(compareSongs);

  if (patch.performerPositions !== undefined) {
    const pos = { ...current.performerPositions };
    for (const [k, v] of Object.entries(patch.performerPositions)) {
      if (v === null) delete pos[k]; else pos[k] = v as PerformerPosition;
    }
    result.performerPositions = pos;
  }

  if (patch.propPositions !== undefined) {
    const pos = { ...current.propPositions };
    for (const [k, v] of Object.entries(patch.propPositions)) {
      if (v === null) delete pos[k]; else pos[k] = v as PropPosition;
    }
    result.propPositions = pos;
  }

  if (patch.performerPaths !== undefined) {
    const paths = { ...current.performerPaths };
    for (const [k, v] of Object.entries(patch.performerPaths)) {
      if (v === null) delete paths[k]; else paths[k] = v as { cpDx: number; cpDy: number };
    }
    result.performerPaths = paths;
  }

  return result;
}

// Remove position/path keys that reference entities deleted by remote users.
// Runs on the fully-assembled applyPatch result so resurrected entities are already present.
function sanitize(result: Partial<ShowState>, current: ShowState): Partial<ShowState> {
  const performers = result.performers ?? current.performers;
  const props = result.props ?? current.props;
  const formations = result.formations ?? current.formations;
  const performerIds = new Set(performers.map(p => p.id));
  const propIds = new Set(props.map(p => p.id));
  const formationIds = new Set(formations.map(f => f.id));

  if (result.performerPositions) {
    const cleaned: Record<string, PerformerPosition> = {};
    for (const [key, pos] of Object.entries(result.performerPositions)) {
      if (performerIds.has(pos.performer_id) && formationIds.has(pos.formation_id)) {
        cleaned[key] = pos;
      }
    }
    result.performerPositions = cleaned;
  }

  if (result.propPositions) {
    const cleaned: Record<string, PropPosition> = {};
    for (const [key, pos] of Object.entries(result.propPositions)) {
      if (propIds.has(pos.prop_id) && formationIds.has(pos.formation_id)) {
        cleaned[key] = pos;
      }
    }
    result.propPositions = cleaned;
  }

  if (result.performerPaths) {
    const cleaned: Record<string, { cpDx: number; cpDy: number }> = {};
    for (const key of Object.keys(result.performerPaths)) {
      // key = performerId(36)-fromFormationId(36)-toFormationId(36), each UUID is 36 chars
      const performerId = key.substring(0, 36);
      const fromFormationId = key.substring(37, 73);
      const toFormationId = key.substring(74, 110);
      if (performerIds.has(performerId) && formationIds.has(fromFormationId) && formationIds.has(toFormationId)) {
        cleaned[key] = result.performerPaths[key];
      }
    }
    result.performerPaths = cleaned;
  }

  return result;
}

function isPatchEmpty(patch: HistoryPatch): boolean {
  return patch.performers === undefined && patch.props === undefined &&
    patch.formations === undefined && patch.performerGroups === undefined &&
    patch.performerPositions === undefined && patch.propPositions === undefined &&
    patch.performerPaths === undefined && patch.audioSegments === undefined &&
    patch.songs === undefined;
}

// Broadcast changes so peers see them immediately. Narrow enough that both a full ShowState
// (undo/redo) and a HistorySnapshot (pushHistory) satisfy it structurally.
function broadcastHistoryChanges(
  prev: HistorySnapshot,
  next: Partial<HistorySnapshot>,
) {
  noteLocalChange({ ...prev, show: null }, { ...prev, ...next, show: null });

  // Before positions, which refer to these.
  for (const key of ['performerGroups', 'performers', 'props', 'audioSegments', 'songs'] as const) {
    if (!next[key] || next[key] === prev[key]) continue;
    const old = new Map((prev[key] as { id: string }[]).map(x => [x.id, x]));
    const rows = (next[key] as { id: string }[]).flatMap(x => {
      const before = old.get(x.id);
      const fields = before ? changedFields(before, x) : x;
      return fields ? [{ ...fields, id: x.id }] : [];
    });
    if (rows.length > 0) broadcast('Rows', key, rows);
  }

  const nextFormations = next.formations;
  const nextPerfPos = next.performerPositions ?? prev.performerPositions;
  const nextPropPos = next.propPositions ?? prev.propPositions;

  if (nextFormations) {
    const nextIds = new Set(nextFormations.map(f => f.id));
    for (const f of nextFormations) {
      const old = prev.formations.find(x => x.id === f.id);
      if (old) {
        // Only what changed: sending the rest could undo a collaborator's edit that's still
        // on its way to us.
        const fields = changedFields(old, f);
        if (fields) broadcast('FormationUpsert', { id: f.id, ...fields });
      } else {
        broadcast('FormationUpsert', {
          ...f,
          performerPositions: Object.values(nextPerfPos)
            .filter(p => p.formation_id === f.id)
            .map(p => ({ performerId: p.performer_id, formationId: p.formation_id, x: p.x, y: p.y })),
          propPositions: Object.values(nextPropPos)
            .filter(p => p.formation_id === f.id)
            .map(p => ({ propId: p.prop_id, formationId: p.formation_id, x: p.x, y: p.y })),
        });
      }
    }
    for (const f of prev.formations) {
      if (!nextIds.has(f.id)) broadcast('FormationDelete', f.id);
    }
    if (nextFormations.some(f => {
      const old = prev.formations.find(x => x.id === f.id);
      return old && old.order_index !== f.order_index;
    })) {
      broadcast('FormationsReorder', 
        nextFormations.map(f => ({ id: f.id, order_index: f.order_index })),
      );
    }
  }

  const positionUpdates: { type: 'performer' | 'prop'; id: string; formationId: string; x: number; y: number }[] = [];
  if (next.performerPositions) {
    for (const [key, pos] of Object.entries(next.performerPositions)) {
      const old = prev.performerPositions[key];
      if (!old || old.x !== pos.x || old.y !== pos.y) {
        positionUpdates.push({ type: 'performer', id: pos.performer_id, formationId: pos.formation_id, x: pos.x, y: pos.y });
      }
    }
  }
  if (next.propPositions) {
    for (const [key, pos] of Object.entries(next.propPositions)) {
      const old = prev.propPositions[key];
      if (!old || old.x !== pos.x || old.y !== pos.y) {
        positionUpdates.push({ type: 'prop', id: pos.prop_id, formationId: pos.formation_id, x: pos.x, y: pos.y });
      }
    }
  }
  if (positionUpdates.length > 0) broadcast('Positions', positionUpdates);

  if (next.performerPaths) {
    const pathUpdates: { key: string; path: { cpDx: number; cpDy: number } | null }[] = [];
    for (const key of new Set([...Object.keys(prev.performerPaths), ...Object.keys(next.performerPaths)])) {
      const path = next.performerPaths[key] ?? null;
      if (JSON.stringify(prev.performerPaths[key] ?? null) !== JSON.stringify(path)) pathUpdates.push({ key, path });
    }
    if (pathUpdates.length > 0) broadcast('Paths', pathUpdates);
  }
}

// Tells collaborators which existing rows we've edited, so their undo doesn't delete our work.
function broadcastEdited(...patches: HistoryPatch[]) {
  const edited = new Set<string>();
  patches.forEach(patch => collectEdited(patch, edited));
  if (edited.size > 0) broadcast('Edited', [...edited]);
}

function collectEdited(patch: HistoryPatch, edited: Set<string>) {
  const inserted = new Set<string>();
  for (const key of LIST_KEYS) {
    for (const [id, entry] of Object.entries(patch[key] ?? {})) {
      if (entry?.op === 'update') edited.add(id);
      if (entry?.op === 'insert') inserted.add(id);
    }
  }
  // Adding a performer places them in every formation; that isn't an edit to those formations.
  const addRefs = (ids: string[]) => { if (!ids.some(id => inserted.has(id))) ids.forEach(id => edited.add(id)); };
  for (const p of Object.values(patch.performerPositions ?? {})) if (p) addRefs([p.performer_id, p.formation_id]);
  for (const p of Object.values(patch.propPositions ?? {})) if (p) addRefs([p.prop_id, p.formation_id]);
  for (const k of Object.keys(patch.performerPaths ?? {})) addRefs([k.substring(0, 36), k.substring(74, 110)]);
}

// Splits a patch in two: the parts matching `held` ("<key> <id> [field]"), and the rest.
function splitPatch(patch: HistoryPatch, held: Set<string>): { rest: HistoryPatch; taken: HistoryPatch } {
  const out: { rest: Record<string, Record<string, unknown>>; taken: Record<string, Record<string, unknown>> } = { rest: {}, taken: {} };
  const put = (side: 'rest' | 'taken', key: string, id: string, value: unknown) => { (out[side][key] ??= {})[id] = value; };
  for (const [key, entries] of Object.entries(patch) as [string, Record<string, unknown>][]) {
    for (const [id, entry] of Object.entries(entries)) {
      const update = entry as { op?: string; data?: object } | null;
      if (held.has(`${key} ${id}`)) put('taken', key, id, entry);
      else if (update?.op !== 'update') put('rest', key, id, entry);
      else {
        const fields = Object.entries(update.data!);
        const taken = fields.filter(([f]) => held.has(`${key} ${id} ${f}`));
        const rest = fields.filter(([f]) => !held.has(`${key} ${id} ${f}`));
        if (taken.length > 0) put('taken', key, id, { op: 'update', data: Object.fromEntries(taken) });
        if (rest.length > 0) put('rest', key, id, { op: 'update', data: Object.fromEntries(rest) });
      }
    }
  }
  return out as { rest: HistoryPatch; taken: HistoryPatch };
}

// Finds the parts of an undo or redo that would overwrite something a collaborator has done
// since. `expected` is the opposite patch: the values our own change left behind.
function findConflicts(state: ShowState, patch: HistoryPatch, expected: HistoryPatch, since: number) {
  const held = new Set<string>();
  const names = new Set<string>();
  let holdAll = false;
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

  for (const key of LIST_KEYS) {
    const current = new Map((state[key] as { id: string; name: string }[]).map(x => [x.id, x]));
    const wanted = (expected[key] ?? {}) as Record<string, ArrayPatchEntry<{ id: string }>>;
    const reordered: string[] = [];
    for (const [id, entry] of Object.entries(patch[key] ?? {})) {
      const item = current.get(id);
      if (!item) continue;
      if (entry === null) {
        if ((editedByOthers.get(id) ?? 0) <= since) continue;
        held.add(`${key} ${id}`);
        names.add(item.name);
        // Adding a formation can also change its neighbors' lengths, so it's all or nothing.
        if (key === 'formations' || key === 'audioSegments') holdAll = true;
      } else if (entry.op === 'update') {
        const ours = wanted[id];
        for (const [field, target] of Object.entries(entry.data)) {
          if (field === 'order_index') { reordered.push(id); continue; }
          const now = (item as unknown as Record<string, unknown>)[field];
          const left = ours?.op === 'update' ? (ours.data as Record<string, unknown>)[field] : undefined;
          if (same(now, left) || same(now, target) || !changedByOthers.has(`${key} ${id} ${field}`)) continue;
          held.add(`${key} ${id} ${field}`);
          names.add(item.name);
        }
      }
    }
    // Numbers shift whenever anyone adds or deletes, so compare the order itself.
    if (reordered.some(id => changedByOthers.has(`${key} ${id} order_index`))) {
      const orderIn = (get: (id: string) => number) => [...reordered].sort((a, b) => get(a) - get(b)).join();
      const now = orderIn(id => (current.get(id) as unknown as Ordered).order_index);
      const left = orderIn(id => (wanted[id] as unknown as { data: Ordered }).data.order_index);
      if (now !== left) {
        reordered.forEach(id => held.add(`${key} ${id} order_index`));
        names.add(key === 'formations' ? 'The formation order' : key === 'audioSegments' ? 'The segment order' : 'The order');
      }
    }
  }

  const isRemoved = (id: string) => LIST_KEYS.some(key => patch[key]?.[id] === null);
  const nameOf = (id: string) => [...state.performers, ...state.props].find(x => x.id === id)?.name;
  for (const key of ['performerPositions', 'propPositions', 'performerPaths'] as const) {
    const point = (v: unknown) => {
      const p = v as { x?: number; y?: number; cpDx?: number; cpDy?: number } | null | undefined;
      return p ? [p.x, p.y, p.cpDx, p.cpDy] : null;
    };
    for (const [k, target] of Object.entries(patch[key] ?? {})) {
      const owner = k.substring(0, 36);
      if (held.has(`performers ${owner}`) || held.has(`props ${owner}`)) { held.add(`${key} ${k}`); continue; }
      if (isRemoved(owner) || isRemoved(k.substring(37, 73)) || isRemoved(k.substring(74, 110))) continue;
      const now = point(state[key][k]);
      if (same(now, point(expected[key]?.[k])) || same(now, point(target)) || !changedByOthers.has(`${key} ${k}`)) continue;
      const name = nameOf(owner);
      // Gone because the item or formation was deleted, not because it was changed.
      if (!name || (!now && key !== 'performerPaths')) continue;
      held.add(`${key} ${k}`);
      names.add(name);
    }
  }
  if (holdAll) {
    for (const [key, entries] of Object.entries(patch)) for (const id of Object.keys(entries)) held.add(`${key} ${id}`);
  }
  return { held, names: [...names] };
}

// An offer to force or skip a step only makes sense until something else happens.
function dismissOffers(set: (update: (s: ShowState) => Partial<ShowState>) => void) {
  set(s => s.toasts.some(t => t.actions) ? { toasts: s.toasts.filter(t => !t.actions) } : {});
}

// Random color, avoiding the neighbors' so two in a row never match.
function colorUnlike(...neighbors: (string | undefined)[]): string {
  const pool = APP_COLORS.filter(c => !neighbors.includes(c));
  return pool[Math.floor(Math.random() * pool.length)];
}

// When the formation at `index` starts (or the last one ends).
function startOf(formations: Formation[], index: number): number {
  return formations.slice(0, index).reduce((t, f) => t + f.duration, 0);
}

// Removes formations, giving their time to a neighbor so the rest don't move: the one before,
// or the one after if there's none before. In a show with songs, one in the same song comes first,
// so formations don't stretch from one song into another. Time at the very end is just dropped.
function removeAndAbsorb(formations: Formation[], gone: Set<string>, songs: Song[]): Formation[] {
  const songIds = formations.map((_, i) => songAt(songs, startOf(formations, i))?.id);
  // The starting formation has no duration, so it can't take any.
  const canAbsorb = (f: Formation) => !gone.has(f.id) && f.order_index !== -1;
  const extra = new Map<number, number>();
  formations.forEach((f, i) => {
    if (!gone.has(f.id)) return;
    const before = formations.findLastIndex((x, j) => j < i && canAbsorb(x));
    const after = formations.findIndex((x, j) => j > i && canAbsorb(x));
    if (after === -1) return;
    const sameSong = [before, after].find(j => j !== -1 && songIds[j] === songIds[i]);
    const target = sameSong ?? (before !== -1 ? before : after);
    extra.set(target, (extra.get(target) ?? 0) + f.duration);
  });
  return formations.flatMap((f, i) => gone.has(f.id) ? [] : [extra.has(i) ? { ...f, duration: f.duration + extra.get(i)! } : f]);
}

const isTooClose = (songs: Song[], start: number) => songs.some(s => Math.abs(s.start_time - start) < MIN_SONG_LENGTH - 1e-6);

const foldedKey = (showId: string) => `spotline-folded-songs:${showId}`;
function loadFolded(showId: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(foldedKey(showId)) ?? '[]');
  } catch {
    return [];
  }
}
function setFolded(foldedSongIds: string[]) {
  const { show } = useShowStore.getState();
  if (show) localStorage.setItem(foldedKey(show.id), JSON.stringify(foldedSongIds));
  useShowStore.setState({ foldedSongIds });
}
// Something was just added here, so it needs to be visible.
function unfoldAt(t: number) {
  const { songs, foldedSongIds } = useShowStore.getState();
  const id = songAt(songs, t)?.id;
  if (id && foldedSongIds.includes(id)) setFolded(foldedSongIds.filter(x => x !== id));
}

type SetState = (changes: Partial<ShowState> | ((s: ShowState) => Partial<ShowState>)) => void;

// Sends and saves everything undo or redo changed since `before`.
function publishSteps(before: ShowState, after: ShowState, patches: HistoryPatch[]) {
  broadcastHistoryChanges(before, after);
  broadcastEdited(...patches);
  LIST_KEYS.forEach(key => removeRows(key, removedIds(before, after, key)));
  scheduleAutoSave(after);
}

// Undoes or redoes, in order, until the step with this id is the latest one in effect.
function jumpHistory(get: () => ShowState, set: SetState, targetId: string | null) {
  if (historyGroupOpen) return;
  const targetIndex = () => targetId === null ? -1 : get().history.map(e => e.id).lastIndexOf(targetId);
  const start = get();
  const undoing = targetIndex() < start.historyIndex;
  const patches: HistoryPatch[] = [];
  // Collaborators get one update for the whole jump. If it stops to ask, it carries on once answered.
  for (;;) {
    const { historyIndex } = get();
    const target = targetIndex();
    if (target < 0 && targetId !== null) break;
    if (undoing ? historyIndex <= target : historyIndex >= target) break;
    if (!stepHistory(get, set, undoing ? 'undo' : 'redo', { patches, resume: () => jumpHistory(get, set, targetId) })) break;
  }
  if (patches.length > 0) publishSteps(start, get(), patches);
}

// Undo and redo, which differ only in direction. Steps are always taken strictly in order: one that
// would overwrite a collaborator's newer change stops here until the user forces or skips it.
// Returns whether it got past the step. During a jump, `patches` collects what to send at the end.
function stepHistory(get: () => ShowState, set: SetState, direction: 'undo' | 'redo', jump?: { patches: HistoryPatch[]; resume: () => void }): boolean {
  if (historyGroupOpen) return false;
  const state = get();
  const undoing = direction === 'undo';
  const history = [...state.history];
  let historyIndex = state.historyIndex;
  const nextIndex = () => undoing ? historyIndex : historyIndex + 1;
  // A step the user skipped was passed without being applied, so passing back over it changes
  // nothing: it just becomes an ordinary step again, in the same place.
  const passSkipped = () => {
    for (let i = nextIndex(); history[i]?.skipped; i = nextIndex()) {
      history[i] = { ...history[i], skipped: undefined };
      historyIndex += undoing ? -1 : 1;
    }
  };

  dismissOffers(set);
  passSkipped();
  const index = nextIndex();
  const entry = history[index];
  if (!entry) {
    set({ history, historyIndex });
    return false;
  }

  function apply(patch: HistoryPatch, history: HistoryEntry[], historyIndex: number, patches?: HistoryPatch[]) {
    const before = get();
    const changes = sanitize(applyPatch(patch, before), before);
    set({ ...changes, ...fixSelection(before, changes), history, historyIndex });
    if (patches) patches.push(patch);
    else publishSteps(before, get(), [patch]);
  }

  const [patch, opposite] = undoing ? [entry.reverse, entry.forward] : [entry.forward, entry.reverse];
  // Redoing a delete: only edits made since it was undone count.
  const { held, names } = findConflicts(state, patch, opposite, undoing ? 0 : entry.undoneAt ?? 0);
  const { rest, taken } = splitPatch(patch, held);

  // The held parts stay next in line, so the step isn't passed until the user decides.
  const toEntry = (own: HistoryPatch, other: HistoryPatch): HistoryEntry =>
    ({ id: entry.id, at: entry.at, label: entry.label, ...(undoing ? { reverse: own, forward: other } : { forward: own, reverse: other }) });
  const oppositeParts = splitPatch(opposite, held);
  const isEmpty = isPatchEmpty(rest);
  const applied = isEmpty ? [] : [{ ...toEntry(rest, oppositeParts.rest), undoneAt: undoing ? Date.now() : undefined }];
  const waiting = isPatchEmpty(taken) ? [] : [{ ...toEntry(taken, oppositeParts.taken), undoneAt: entry.undoneAt }];
  if (applied.length > 0 && waiting.length > 0) {
    applied[0].id = uuidv4();
    for (const part of [applied[0], waiting[0]]) part.label = describeStep(part.forward, part.reverse, state, state);
  }
  history.splice(index, 1, ...(undoing ? [...waiting, ...applied] : [...applied, ...waiting]));
  if (undoing) historyIndex += waiting.length - 1;
  else historyIndex += applied.length;
  if (waiting.length === 0) passSkipped();
  if (isEmpty) set({ history, historyIndex });
  else apply(rest, history, historyIndex, jump?.patches);
  if (names.length === 0) return true;

  const listed = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  const verb = undoing ? 'undone' : 'redone';
  // Runs only while the held step is still the next one, so nothing can happen out of order.
  const decide = (run: (now: ShowState, steps: HistoryEntry[], at: number) => void) => () => {
    const now = get();
    const at = undoing ? now.historyIndex : now.historyIndex + 1;
    if (historyGroupOpen || now.history[at] !== waiting[0]) return;
    run(now, [...now.history], at);
    jump?.resume();
  };
  get().addToast(
    names.length === 1
      ? `${listed} wasn't ${verb} because someone else has changed it since.`
      : `${listed} weren't ${verb} because someone else has changed them since.`,
    'info',
    [
      {
        label: undoing ? 'Undo anyway' : 'Redo anyway',
        run: decide((now, steps, at) => {
          // Recorded so that redo (or undo, after "Redo anyway") brings their version back.
          const before = snapshotState(now);
          const after = { ...before, ...sanitize(applyPatch(taken, now), now) };
          const there = computePatch(before, after), back = computePatch(after, before);
          if (isPatchEmpty(there) && isPatchEmpty(back)) {
            steps.splice(at, 1);
            set({ history: steps, historyIndex: undoing ? at - 1 : now.historyIndex });
            return;
          }
          steps[at] = { ...toEntry(there, back), undoneAt: undoing ? Date.now() : undefined };
          apply(taken, steps, undoing ? at - 1 : at);
        }),
      },
      {
        label: 'Skip',
        run: decide((_now, steps, at) => {
          steps[at] = { ...steps[at], skipped: true };
          set({ history: steps, historyIndex: undoing ? at - 1 : at });
        }),
      },
    ],
  );
  return false;
}

export const useShowStore = create<ShowState & { persistAll: () => Promise<void> }>((set, get) => ({
  show: null,
  formations: [],
  performers: [],
  props: [],
  performerPositions: {},
  propPositions: {},
  activeFormationId: null,
  selectedItem: null,
  selectedItemIds: [],
  selectedFormationIds: [],
  performerPaths: {},
  audioSegments: [],
  selectedAudioSegmentId: null,
  songs: [],
  songsAvailable: true,
  foldedSongIds: [],
  currentSongId: null,
  trackLength: 0,
  audioVolume: 1,
  audioMuted: false,
  performerGroups: [],
  showBalanceOverlay: false,
  viewMode: '2d',
  isLoading: false,
  loadError: null,
  collaborators: [],
  localUserId: uuidv4(),
  localUserName: 'Anonymous',
  localUserColor: colors.accent,
  currentUserRole: null,
  toasts: [],
  realtimeConnected: true,
  history: [],
  historyIndex: -1,
  isSaving: false,
  saveFailed: false,
  pendingTransitionDuration: null,
  isPlaying: false,
  isAnimating: false,
  rawAnimProgress: 0,
  animFromFormationId: null,
  isPublicView: false,

  loadShow: async (showId: string, opts?: { silent?: boolean }) => {
    const silent = opts?.silent ?? false;
    if (!silent) set({ isLoading: true, loadError: null });
    if (!isSupabaseConfigured()) {
      const localData = localStorage.getItem(`show-${showId}`);
      if (localData) {
        const data = JSON.parse(localData);
        const priorActiveId = get().activeFormationId;
        const stillValid = silent && priorActiveId && (data.formations || []).some((f: Formation) => f.id === priorActiveId);
        set({
          show: data.show,
          formations: data.formations || [],
          performers: withOrderIndex(data.performers || []),
          props: withOrderIndex(data.props || []),
          performerPositions: data.performerPositions || {},
          propPositions: data.propPositions || {},
          performerPaths: data.performerPaths || {},
          performerGroups: withOrderIndex(data.performerGroups || []),
          audioSegments: (data.audioSegments || [])
            .sort((a: any, b: any) => (a.order_index ?? a.start_time ?? 0) - (b.order_index ?? b.start_time ?? 0))
            .map((s: any, i: number) => ({ ...s, order_index: i, start_time: undefined })),
          songs: (data.songs || []).sort(compareSongs),
          songsAvailable: true,
          foldedSongIds: loadFolded(showId),
          activeFormationId: stillValid ? priorActiveId : (data.formations?.[0]?.id || null),
          currentUserRole: 'owner',
          history: [],
          historyIndex: -1,
          toasts: get().toasts.filter(t => !t.actions),
          isLoading: false,
        });
      } else {
        const show: Show = {
          id: showId,
          title: 'Untitled Show',
          stage_config: DEFAULT_STAGE,
          music_url: null,
          music_filename: null,
        };
        set({ show, songs: [], songsAvailable: true, foldedSongIds: [], isLoading: false });
      }
      return;
    }

    // Save first, or loading would throw away anything still waiting (and show us rows we've
    // deleted). Not forever, in case we're offline.
    if (saveTimeout || dbQueueLength > 0) {
      if (saveTimeout) clearTimeout(saveTimeout);
      saveTimeout = null;
      await Promise.race([get().persistAll(), new Promise(resolve => setTimeout(resolve, 10_000))]);
    }

    try {
      // None of these depend on each other, so fire them all at once instead of one
      // round-trip at a time.
      const [
        showRes, formationsRes, performersRes, propsRes, audioSegsRes, performerGroupsRes,
        { data: songsData, error: songsError },
        { data: { user } },
      ] = await Promise.all([
        supabase.from('shows').select('*').eq('id', showId).maybeSingle(),
        supabase.from('formations').select('*').eq('show_id', showId).order('order_index'),
        supabase.from('performers').select('*').eq('show_id', showId),
        supabase.from('props').select('*').eq('show_id', showId),
        supabase.from('audio_segments').select('*').eq('show_id', showId).order('order_index'),
        supabase.from('performer_groups').select('*').eq('show_id', showId),
        supabase.from('songs').select('*').eq('show_id', showId),
        supabase.auth.getUser(),
      ]);
      // Anything missing would look like it had been deleted, so all of it has to load.
      const show = must(showRes);
      const formations = must(formationsRes);
      const performers = must(performersRes);
      const props = must(propsRes);
      const audioSegsData = must(audioSegsRes);
      const performerGroupsData = must(performerGroupsRes);
      if (!show && !silent) {
        set({ show: null, isLoading: false, loadError: 'missing' });
        return;
      }

      const formationIds = (formations || []).map(f => f.id);
      const storagePath = (show as any)?.music_storage_path;
      const [perfPositions, propPosData, memberRow, signedData] = await Promise.all([
        fetchAllByFormationIds<PerformerPosition>('performer_positions', formationIds),
        fetchAllByFormationIds<PropPosition>('prop_positions', formationIds),
        user
          ? supabase.from('show_members').select('role').eq('show_id', showId).eq('user_id', user.id).maybeSingle().then(r => must(r))
          : Promise.resolve(null),
        storagePath
          ? supabase.storage.from('audio').createSignedUrl(storagePath, 604800).then(r => r.data)
          : Promise.resolve(null),
      ]);
      // Someone who isn't a member can only be here because the show has a public link. If a reload
      // couldn't tell who we are, nothing about our role has changed.
      const currentUserRole: ShowMemberRole | null = !user && silent ? get().currentUserRole : memberRow?.role ?? 'viewer';

      const sortedFormations = (formations || []).slice().sort(compareFormations);
      const performerPositions: Record<string, PerformerPosition> = {};
      const performerPaths: Record<string, { cpDx: number; cpDy: number }> = {};
      (perfPositions || []).forEach(p => {
        performerPositions[`${p.performer_id}-${p.formation_id}`] = p;
        if (p.cp_dx || p.cp_dy) {
          const toIdx = sortedFormations.findIndex(f => f.id === p.formation_id);
          if (toIdx > 0) {
            const fromFormationId = sortedFormations[toIdx - 1].id;
            performerPaths[`${p.performer_id}-${fromFormationId}-${p.formation_id}`] = { cpDx: p.cp_dx ?? 0, cpDy: p.cp_dy ?? 0 };
          }
        }
      });

      const propPositions: Record<string, PropPosition> = {};
      (propPosData || []).forEach(p => {
        propPositions[`${p.prop_id}-${p.formation_id}`] = p;
      });

      const resolvedShow = signedData?.signedUrl ? { ...show, music_url: signedData.signedUrl } as any : show;

      if (silent) {
        if (get().show?.id !== showId) return;
        // Changes not in what was just loaded: save them, then load again. If they can't be
        // saved, keep them rather than replacing them, and load once they are.
        if (!cannotSave(get()) && hasUnsaved(get())) {
          await get().persistAll();
          if (failedSaves === 0) return await get().loadShow(showId, opts);
          reloadOnceSaved = true;
          return;
        }
      }

      const priorActiveId = get().activeFormationId;
      const stillValid = silent && priorActiveId && (formations || []).some(f => f.id === priorActiveId);

      set({
        show: resolvedShow,
        formations: sortedFormations,
        performers: withOrderIndex(performers || []),
        props: withOrderIndex(props || []),
        performerPositions,
        propPositions,
        performerPaths,
        performerGroups: withOrderIndex(performerGroupsData || []),
        audioSegments: (audioSegsData || []).sort((a: any, b: any) => a.order_index - b.order_index),
        // If a reload can't get the songs, keep the ones already showing.
        ...(songsError && silent
          ? {}
          : { songs: (songsData || []).sort(compareSongs), songsAvailable: !songsError, foldedSongIds: loadFolded(showId) }),
        activeFormationId: stillValid ? priorActiveId : (sortedFormations[0]?.id || null),
        currentUserRole,
        history: [],
        historyIndex: -1,
        toasts: get().toasts.filter(t => !t.actions),
        isLoading: false,
      });
      resetSaved(get());
      resetSaveFailures();
      editedByOthers.clear();
      changedByOthers.clear();
    } catch {
      if (!silent) set({ show: null, isLoading: false, loadError: 'failed' });
    }
  },

  loadPublicShow: async (token: string) => {
    if (!isSupabaseConfigured()) return;
    set({ isLoading: true, loadError: null });
    try {
      const { data: showId, error: tokenError } = await supabase.rpc('get_show_from_public_token', { public_token: token });
      // 22P02: not a real token, such as a link that was cut short.
      if (tokenError && tokenError.code !== '22P02') throw tokenError;
      if (!showId) {
        set({ isLoading: false, loadError: 'missing' });
        return;
      }

      const [showRes, formationsRes, performersRes, propsRes, audioSegsRes, performerGroupsRes, { data: songsData }] = await Promise.all([
        supabase.from('shows').select('*').eq('id', showId).maybeSingle(),
        supabase.from('formations').select('*').eq('show_id', showId).order('order_index'),
        supabase.from('performers').select('*').eq('show_id', showId),
        supabase.from('props').select('*').eq('show_id', showId),
        supabase.from('audio_segments').select('*').eq('show_id', showId).order('order_index'),
        supabase.from('performer_groups').select('*').eq('show_id', showId),
        supabase.from('songs').select('*').eq('show_id', showId),
      ]);
      const show = must(showRes);
      const formations = must(formationsRes);
      const performers = must(performersRes);
      const props = must(propsRes);
      const audioSegsData = must(audioSegsRes);
      const performerGroupsData = must(performerGroupsRes);

      const formationIds = (formations || []).map((f: any) => f.id);
      const storagePath = (show as any)?.music_storage_path;
      const [perfPositions, propPosData, signedData] = await Promise.all([
        fetchAllByFormationIds<PerformerPosition>('performer_positions', formationIds),
        fetchAllByFormationIds<PropPosition>('prop_positions', formationIds),
        storagePath
          ? supabase.storage.from('audio').createSignedUrl(storagePath, 604800).then(r => r.data)
          : Promise.resolve(null),
      ]);

      const sortedFormations = (formations as any[] || []).slice().sort(compareFormations);
      const performerPositions: Record<string, PerformerPosition> = {};
      const performerPaths: Record<string, { cpDx: number; cpDy: number }> = {};
      (perfPositions || []).forEach((p: any) => {
        performerPositions[`${p.performer_id}-${p.formation_id}`] = p;
        if (p.cp_dx || p.cp_dy) {
          const toIdx = sortedFormations.findIndex((f: any) => f.id === p.formation_id);
          if (toIdx > 0) {
            const fromFormationId = sortedFormations[toIdx - 1].id;
            performerPaths[`${p.performer_id}-${fromFormationId}-${p.formation_id}`] = { cpDx: p.cp_dx ?? 0, cpDy: p.cp_dy ?? 0 };
          }
        }
      });

      const propPositions: Record<string, PropPosition> = {};
      (propPosData || []).forEach((p: any) => {
        propPositions[`${p.prop_id}-${p.formation_id}`] = p;
      });

      const resolvedShow = signedData?.signedUrl ? { ...show, music_url: signedData.signedUrl } as any : show;

      set({
        show: resolvedShow,
        formations: sortedFormations,
        performers: withOrderIndex(performers || []),
        props: withOrderIndex(props || []),
        performerPositions,
        propPositions,
        performerPaths,
        performerGroups: withOrderIndex(performerGroupsData || []),
        audioSegments: (audioSegsData || []).sort((a: any, b: any) => a.order_index - b.order_index),
        songs: (songsData || []).sort(compareSongs),
        foldedSongIds: loadFolded(showId),
        activeFormationId: sortedFormations[0]?.id || null,
        currentUserRole: 'viewer',
        isPublicView: true,
        history: [],
        historyIndex: -1,
        toasts: get().toasts.filter(t => !t.actions),
        isLoading: false,
      });
      resetSaved(null);
      resetSaveFailures();
    } catch {
      set({ isLoading: false, loadError: 'failed' });
    }
  },

  createShow: async () => {
    const id = uuidv4();
    const show: Show = {
      id,
      title: 'Untitled Show',
      stage_config: DEFAULT_STAGE,
      music_url: null,
      music_filename: null,
    };

    if (isSupabaseConfigured()) {
      const { data: { user } } = await supabase.auth.getUser();
      const ownerId = user?.id ?? null;
      must(await supabase.from('shows').insert({ ...show, owner_id: ownerId }));
      if (ownerId) {
        must(await supabase.from('show_members').insert({ show_id: id, user_id: ownerId, role: 'owner' }));
      }
    } else {
      localStorage.setItem(`show-${id}`, JSON.stringify({ show, formations: [], performers: [], props: [], performerPositions: {}, propPositions: {} }));
    }

    set({
      show,
      loadError: null,
      formations: [],
      performers: [],
      props: [],
      performerPositions: {},
      propPositions: {},
      performerPaths: {},
      performerGroups: [],
      audioSegments: [],
      selectedAudioSegmentId: null,
      songs: [],
      songsAvailable: true,
      foldedSongIds: [],
      activeFormationId: null,
      selectedItem: null,
      selectedItemIds: [],
      selectedFormationIds: [],
      history: [],
      historyIndex: -1,
      toasts: get().toasts.filter(t => !t.actions),
    });
    resetSaved(get());
    resetSaveFailures();
    editedByOthers.clear();
    changedByOthers.clear();
    return id;
  },

  setLocalUser: (id: string, name: string, color: string) => {
    set({ localUserId: id, localUserName: name, localUserColor: color });
  },

  updateShowTitle: (title: string) => {
    set(s => ({ show: s.show ? { ...s.show, title } : null }));
    scheduleAutoSave(get());
  },

  updateShowBpm: (bpm: number | undefined) => {
    set(s => ({ show: s.show ? { ...s.show, bpm } : null }));
    scheduleAutoSave(get());
  },

  updateStageConfig: (config: Partial<StageConfig>) => {
    const before = get();
    set(s => {
      if (!s.show) return {};
      const oldCfg = s.show.stage_config;
      const newCfg = { ...oldCfg, ...config };
      const scaleX = (config.width !== undefined && oldCfg.width > 0) ? newCfg.width / oldCfg.width : 1;
      const scaleY = (config.height !== undefined && oldCfg.height > 0) ? newCfg.height / oldCfg.height : 1;
      const rescalePositions = <T extends { x: number; y: number }>(positions: Record<string, T>): Record<string, T> => {
        if (scaleX === 1 && scaleY === 1) return positions;
        const result: Record<string, T> = {};
        for (const key in positions) {
          result[key] = { ...positions[key], x: positions[key].x * scaleX, y: positions[key].y * scaleY };
        }
        return result;
      };
      return {
        show: { ...s.show, stage_config: newCfg },
        performerPositions: rescalePositions(s.performerPositions),
        propPositions: rescalePositions(s.propPositions),
      };
    });
    broadcastHistoryChanges(before, { performerPositions: get().performerPositions, propPositions: get().propPositions });
    scheduleAutoSave(get());
  },

  setBalanceOverlay: (open: boolean) => set({ showBalanceOverlay: open }),

  addFormation: () => {
    const state = get();
    if (!state.show) return;
    const id = uuidv4();
    const orderIndex = state.formations.filter(f => f.order_index !== -1).length;
    const startsAt = startOf(state.formations, state.formations.length);
    const bpm = bpmAt(state.songs, state.show.bpm, startsAt);
    const defaultDuration = bpm ? (60 / bpm) * 8 : 8;
    const formation: Formation = {
      id,
      show_id: state.show.id,
      name: `Formation ${orderIndex + 1}`,
      notes: '',
      duration: defaultDuration,
      transition_duration: 2,
      transition_easing: 'ease',
      order_index: orderIndex,
    };
    const srcFormationId = state.activeFormationId;
    const newPerformerPositions = { ...state.performerPositions };
    state.performers.forEach(p => {
      const key = `${p.id}-${id}`;
      const srcPos = srcFormationId ? state.performerPositions[`${p.id}-${srcFormationId}`] : null;
      newPerformerPositions[key] = {
        id: uuidv4(),
        performer_id: p.id,
        formation_id: id,
        x: srcPos?.x ?? (state.show!.stage_config.width / 2 + (Math.random() - 0.5) * 10),
        y: srcPos?.y ?? (state.show!.stage_config.height / 2 + (Math.random() - 0.5) * 10),
      };
    });
    const newPropPositions = { ...state.propPositions };
    state.props.forEach(p => {
      const key = `${p.id}-${id}`;
      const srcPos = srcFormationId ? state.propPositions[`${p.id}-${srcFormationId}`] : null;
      newPropPositions[key] = {
        id: uuidv4(),
        prop_id: p.id,
        formation_id: id,
        x: srcPos?.x ?? state.show!.stage_config.width / 2,
        y: srcPos?.y ?? state.show!.stage_config.height / 2,
      };
    });
    get().captureSnapshot();
    set(s => ({
      formations: [...s.formations, formation],
      activeFormationId: id,
      performerPositions: newPerformerPositions,
      propPositions: newPropPositions,
    }));
    unfoldAt(startsAt);
    broadcast('FormationUpsert', {
      ...formation,
      performerPositions: Object.values(newPerformerPositions)
        .filter(p => p.formation_id === id)
        .map(p => ({ performerId: p.performer_id, formationId: p.formation_id, x: p.x, y: p.y })),
      propPositions: Object.values(newPropPositions)
        .filter(p => p.formation_id === id)
        .map(p => ({ propId: p.prop_id, formationId: p.formation_id, x: p.x, y: p.y })),
    });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  addStartFormation: () => {
    const state = get();
    if (!state.show) return;
    // There's only ever one — it's the pose held at t=0 before the song starts. Pinned
    // at order_index -1, a dedicated identity entirely outside the normal 0..n sequence
    // (see reindexFormations), so a second one would have no distinct slot to occupy.
    if (state.formations.some(f => f.order_index === -1)) return;
    const id = uuidv4();
    const formation: Formation = {
      id,
      show_id: state.show.id,
      name: 'Starting Position',
      notes: '',
      duration: 0,
      transition_duration: 0,
      transition_easing: 'ease',
      order_index: -1,
    };
    // Default to wherever performers currently stand (today's first formation, if any) —
    // a sensible starting pose to then adjust, same as addFormation does off the active one.
    const srcFormationId = state.formations[0]?.id ?? state.activeFormationId;
    const newPerformerPositions = { ...state.performerPositions };
    state.performers.forEach(p => {
      const key = `${p.id}-${id}`;
      const srcPos = srcFormationId ? state.performerPositions[`${p.id}-${srcFormationId}`] : null;
      newPerformerPositions[key] = {
        id: uuidv4(),
        performer_id: p.id,
        formation_id: id,
        x: srcPos?.x ?? state.show!.stage_config.width / 2,
        y: srcPos?.y ?? state.show!.stage_config.height / 2,
      };
    });
    const newPropPositions = { ...state.propPositions };
    state.props.forEach(p => {
      const key = `${p.id}-${id}`;
      const srcPos = srcFormationId ? state.propPositions[`${p.id}-${srcFormationId}`] : null;
      newPropPositions[key] = {
        id: uuidv4(),
        prop_id: p.id,
        formation_id: id,
        x: srcPos?.x ?? state.show!.stage_config.width / 2,
        y: srcPos?.y ?? state.show!.stage_config.height / 2,
      };
    });
    // Nothing else's order_index needs to move — -1 sits entirely outside the rest's
    // 0..n sequence, unlike inserting a normal formation at the front.
    const updated = [formation, ...state.formations];
    get().captureSnapshot();
    set({
      formations: updated,
      activeFormationId: id,
      performerPositions: newPerformerPositions,
      propPositions: newPropPositions,
    });
    broadcast('FormationUpsert', {
      ...formation,
      performerPositions: Object.values(newPerformerPositions)
        .filter(p => p.formation_id === id)
        .map(p => ({ performerId: p.performer_id, formationId: p.formation_id, x: p.x, y: p.y })),
      propPositions: Object.values(newPropPositions)
        .filter(p => p.formation_id === id)
        .map(p => ({ propId: p.prop_id, formationId: p.formation_id, x: p.x, y: p.y })),
    });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  addFormationAfter: (id: string) => {
    const state = get();
    if (!state.show) return;
    const srcIdx = state.formations.findIndex(f => f.id === id);
    if (srcIdx === -1) return;
    const src = state.formations[srcIdx];
    const newId = uuidv4();
    const startsAt = startOf(state.formations, srcIdx + 1);
    const bpm = bpmAt(state.songs, state.show.bpm, startsAt);
    const defaultDuration = bpm ? (60 / bpm) * 8 : 8;
    const newFormation: Formation = {
      id: newId,
      show_id: state.show.id,
      name: `Formation ${state.formations.length + 1}`,
      notes: '',
      duration: defaultDuration,
      transition_duration: src.transition_duration,
      transition_easing: src.transition_easing,
      order_index: srcIdx + 1,
    };
    const newPerformerPositions = { ...state.performerPositions };
    state.performers.forEach(p => {
      const srcPos = state.performerPositions[`${p.id}-${id}`];
      newPerformerPositions[`${p.id}-${newId}`] = {
        id: uuidv4(),
        performer_id: p.id,
        formation_id: newId,
        x: srcPos?.x ?? state.show!.stage_config.width / 2,
        y: srcPos?.y ?? state.show!.stage_config.height / 2,
      };
    });
    const newPropPositions = { ...state.propPositions };
    state.props.forEach(p => {
      const srcPos = state.propPositions[`${p.id}-${id}`];
      newPropPositions[`${p.id}-${newId}`] = {
        id: uuidv4(),
        prop_id: p.id,
        formation_id: newId,
        x: srcPos?.x ?? state.show!.stage_config.width / 2,
        y: srcPos?.y ?? state.show!.stage_config.height / 2,
      };
    });
    const updated = [...state.formations];
    updated.splice(srcIdx + 1, 0, newFormation);
    const reindexed = reindexFormations(updated);
    get().captureSnapshot();
    set({ formations: reindexed, activeFormationId: newId, performerPositions: newPerformerPositions, propPositions: newPropPositions });
    unfoldAt(startsAt);
    get().pushHistory();
    scheduleAutoSave(get());
  },

  resetFormationToPrev: (id: string) => {
    const state = get();
    const idx = state.formations.findIndex(f => f.id === id);
    if (idx <= 0) return;
    const prevId = state.formations[idx - 1].id;
    const newPerformerPositions = { ...state.performerPositions };
    state.performers.forEach(p => {
      const prevPos = state.performerPositions[`${p.id}-${prevId}`];
      if (prevPos) {
        newPerformerPositions[`${p.id}-${id}`] = {
          ...newPerformerPositions[`${p.id}-${id}`],
          x: prevPos.x,
          y: prevPos.y,
        };
      }
    });
    const newPropPositions = { ...state.propPositions };
    state.props.forEach(p => {
      const prevPos = state.propPositions[`${p.id}-${prevId}`];
      if (prevPos) {
        newPropPositions[`${p.id}-${id}`] = {
          ...newPropPositions[`${p.id}-${id}`],
          x: prevPos.x,
          y: prevPos.y,
        };
      }
    });
    get().captureSnapshot();
    set({ performerPositions: newPerformerPositions, propPositions: newPropPositions });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  pastePositionsToFormation: (id: string, positions: { performers: Record<string, { x: number; y: number }>; props: Record<string, { x: number; y: number }> }) => {
    const state = get();
    const newPerformerPositions = { ...state.performerPositions };
    Object.entries(positions.performers).forEach(([name, pos]) => {
      const performer = state.performers.find(p => p.name.toLowerCase() === name.toLowerCase());
      if (!performer) return;
      const key = `${performer.id}-${id}`;
      if (newPerformerPositions[key]) {
        newPerformerPositions[key] = { ...newPerformerPositions[key], x: pos.x, y: pos.y };
      }
    });
    const newPropPositions = { ...state.propPositions };
    Object.entries(positions.props).forEach(([name, pos]) => {
      const prop = state.props.find(p => p.name.toLowerCase() === name.toLowerCase());
      if (!prop) return;
      const key = `${prop.id}-${id}`;
      if (newPropPositions[key]) {
        newPropPositions[key] = { ...newPropPositions[key], x: pos.x, y: pos.y };
      }
    });
    get().captureSnapshot();
    set({ performerPositions: newPerformerPositions, propPositions: newPropPositions });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  deleteFormation: async (id: string) => {
    const state = get();
    const idx = state.formations.findIndex(f => f.id === id);
    if (idx === -1) return;
    const remaining = reindexFormations(removeAndAbsorb(state.formations, new Set([id]), state.songs));
    const newActive = nextActiveFormation(state.formations, remaining, state.activeFormationId);
    const newPerformerPositions = { ...state.performerPositions };
    const newPropPositions = { ...state.propPositions };
    const newPerformerPaths = { ...state.performerPaths };
    Object.keys(newPerformerPositions).forEach(k => { if (k.endsWith(`-${id}`)) delete newPerformerPositions[k]; });
    Object.keys(newPropPositions).forEach(k => { if (k.endsWith(`-${id}`)) delete newPropPositions[k]; });
    Object.keys(newPerformerPaths).forEach(k => { if (k.includes(`-${id}-`) || k.endsWith(`-${id}`)) delete newPerformerPaths[k]; });
    get().captureSnapshot();
    set({ formations: remaining, activeFormationId: newActive, performerPositions: newPerformerPositions, propPositions: newPropPositions, performerPaths: newPerformerPaths });
    broadcast('FormationDelete', id);
    get().pushHistory();
    removeRows('formations', [id]);
    scheduleAutoSave(get());
  },

  // Bulk version of deleteFormation, for the multi-select timeline selection — one history
  // entry and one save instead of N.
  deleteFormations: async (ids: string[]) => {
    const state = get();
    const idSet = new Set(ids);
    if (idSet.size === 0) return;
    const sorted = [...state.formations].sort(compareFormations);
    const reindexed = reindexFormations(removeAndAbsorb(sorted, idSet, state.songs));
    const newActive = nextActiveFormation(state.formations, reindexed, state.activeFormationId);
    const newPerformerPositions = { ...state.performerPositions };
    const newPropPositions = { ...state.propPositions };
    const newPerformerPaths = { ...state.performerPaths };
    for (const id of idSet) {
      Object.keys(newPerformerPositions).forEach(k => { if (k.endsWith(`-${id}`)) delete newPerformerPositions[k]; });
      Object.keys(newPropPositions).forEach(k => { if (k.endsWith(`-${id}`)) delete newPropPositions[k]; });
      Object.keys(newPerformerPaths).forEach(k => { if (k.includes(`-${id}-`) || k.endsWith(`-${id}`)) delete newPerformerPaths[k]; });
    }
    get().captureSnapshot();
    set({
      formations: reindexed,
      activeFormationId: newActive,
      selectedFormationIds: [],
      performerPositions: newPerformerPositions,
      propPositions: newPropPositions,
      performerPaths: newPerformerPaths,
    });
    idSet.forEach(id => broadcast('FormationDelete', id));
    get().pushHistory();
    removeRows('formations', Array.from(idSet));
    scheduleAutoSave(get());
  },

  setSelectedFormationIds: (ids: string[]) => set({ selectedFormationIds: ids }),

  // Range-selects from activeFormationId (the anchor — unmoved by shift clicks, only a
  // plain click changes it) to the clicked formation, inclusive, by order_index. Always
  // recomputed fresh from that same anchor, so repeated shift-clicks resize one range rather
  // than accumulating from the last shift-clicked formation.
  selectFormationRange: (id: string) => {
    const state = get();
    const anchor = state.activeFormationId;
    if (!anchor) { set({ selectedFormationIds: [id] }); return; }
    const sorted = [...state.formations].filter(f => f.order_index !== -1).sort(compareFormations);
    const startFormation = state.formations.find(f => f.order_index === -1);
    const ordered = startFormation ? [startFormation, ...sorted] : sorted;
    const aIdx = ordered.findIndex(f => f.id === anchor);
    const bIdx = ordered.findIndex(f => f.id === id);
    if (aIdx === -1 || bIdx === -1) { set({ selectedFormationIds: [id] }); return; }
    const lo = Math.min(aIdx, bIdx);
    const hi = Math.max(aIdx, bIdx);
    set({ selectedFormationIds: ordered.slice(lo, hi + 1).map(f => f.id) });
  },

  updateFormation: (id: string, updates: Partial<Formation>) => {
    const before = get().formations.find(f => f.id === id);
    get().captureSnapshot();
    set(s => ({
      formations: s.formations.map(f => {
        if (f.id !== id) return f;
        const merged = { ...f, ...updates };
        if (merged.duration < merged.transition_duration) merged.transition_duration = merged.duration;
        return merged;
      }),
    }));
    const updated = get().formations.find(f => f.id === id);
    const fields = before && updated && changedFields(before, updated);
    if (fields) broadcast('FormationUpsert', { id, ...fields });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  reorderFormations: (sourceIndex: number, destIndex: number) => {
    const state = get();
    // sourceIndex/destIndex come from the timeline UI, which never renders (or lets you
    // drag) the starting formation — it's excluded from the reorderable list entirely,
    // so these indices are always relative to the real, time-ordered formations only.
    const startFormation = state.formations.find(f => f.order_index === -1);
    const rest = state.formations.filter(f => f.order_index !== -1);
    const reordered = [...rest];
    const [removed] = reordered.splice(sourceIndex, 1);
    reordered.splice(destIndex, 0, removed);
    const merged = startFormation ? [startFormation, ...reordered] : reordered;
    const updated = reindexFormations(merged);
    get().captureSnapshot();
    set({ formations: updated });
    broadcast('FormationsReorder', updated.map(f => ({ id: f.id, order_index: f.order_index })));
    get().pushHistory();
    scheduleAutoSave(get());
  },

  duplicateFormation: (id: string) => {
    const state = get();
    if (!state.show) return;
    const srcIdx = state.formations.findIndex(f => f.id === id);
    if (srcIdx === -1) return;
    const src = state.formations[srcIdx];
    const newId = uuidv4();
    const halfDuration = Math.max(0.3, src.duration / 2);
    // Both halves shrink to halfDuration, so the transition carried over from the
    // source formation can no longer be longer than that — same clamp as updateFormation.
    const clampedTransition = Math.min(src.transition_duration, halfDuration);

    const newFormation: Formation = {
      id: newId,
      show_id: state.show.id,
      name: src.name,
      notes: src.notes,
      duration: halfDuration,
      transition_duration: clampedTransition,
      transition_easing: src.transition_easing,
      order_index: srcIdx + 1,
    };

    const newPerformerPositions = { ...state.performerPositions };
    state.performers.forEach(p => {
      const srcPos = state.performerPositions[`${p.id}-${id}`];
      newPerformerPositions[`${p.id}-${newId}`] = {
        id: uuidv4(),
        performer_id: p.id,
        formation_id: newId,
        x: srcPos?.x ?? state.show!.stage_config.width / 2,
        y: srcPos?.y ?? state.show!.stage_config.height / 2,
      };
    });

    const newPropPositions = { ...state.propPositions };
    state.props.forEach(p => {
      const srcPos = state.propPositions[`${p.id}-${id}`];
      newPropPositions[`${p.id}-${newId}`] = {
        id: uuidv4(),
        prop_id: p.id,
        formation_id: newId,
        x: srcPos?.x ?? state.show!.stage_config.width / 2,
        y: srcPos?.y ?? state.show!.stage_config.height / 2,
      };
    });

    const updatedFormations = state.formations.map(f =>
      f.id === id ? { ...f, duration: halfDuration, transition_duration: clampedTransition } : f
    );
    updatedFormations.splice(srcIdx + 1, 0, newFormation);
    const reindexed = reindexFormations(updatedFormations);

    get().captureSnapshot();
    set({
      formations: reindexed,
      activeFormationId: newId,
      performerPositions: newPerformerPositions,
      propPositions: newPropPositions,
    });
    unfoldAt(startOf(reindexed, srcIdx + 1));
    get().pushHistory();
    scheduleAutoSave(get());
  },

  setActiveFormation: (id: string, transitionDuration?: number) => {
    set({ activeFormationId: id, pendingTransitionDuration: transitionDuration ?? null });
  },

  setIsPlaying: (playing: boolean) => { set({ isPlaying: playing }); },
  setAnimationState: (fromId: string, progress: number) => {
    set({ isAnimating: true, animFromFormationId: fromId, rawAnimProgress: progress });
  },
  setRawAnimProgress: (p: number) => { set({ rawAnimProgress: p }); },
  endAnimation: () => { set({ isAnimating: false, animFromFormationId: null, rawAnimProgress: 0 }); },

  addPerformer: () => {
    const state = get();
    if (!state.show) return;
    const id = uuidv4();
    const colors = ['#1560ed', '#ed158c', '#ed1515', '#8015ed', '#15ee4c', '#ee7015', '#eec315', '#ffffff'];
    const color = colors[state.performers.length % colors.length];
    const shapes: Shape[] = ['circle', 'square', 'triangle', 'star'];
    const performer: Performer = {
      id,
      show_id: state.show.id,
      name: `P${state.performers.length + 1}`,
      color,
      shape: shapes[state.performers.length % shapes.length],
      order_index: state.performers.length,
    };
    const cfg = state.show!.stage_config;
    const spawnX = (cfg.width / 8) * (state.performers.length % 8) + cfg.width / 16;
    const spawnY = -5;
    const newPositions = { ...state.performerPositions };
    state.formations.forEach(f => {
      const key = `${id}-${f.id}`;
      newPositions[key] = {
        id: uuidv4(),
        performer_id: id,
        formation_id: f.id,
        x: spawnX,
        y: spawnY,
      };
    });
    get().captureSnapshot();
    set(s => ({ performers: [...s.performers, performer], performerPositions: newPositions }));
    get().pushHistory();
    scheduleAutoSave(get());
  },

  deletePerformer: async (id: string) => {
    const state = get();
    const newPositions = { ...state.performerPositions };
    const newPaths = { ...state.performerPaths };
    Object.keys(newPositions).forEach(k => { if (k.startsWith(`${id}-`)) delete newPositions[k]; });
    Object.keys(newPaths).forEach(k => { if (k.startsWith(`${id}-`)) delete newPaths[k]; });
    get().captureSnapshot();
    set(s => ({
      performers: s.performers.filter(p => p.id !== id),
      performerPositions: newPositions,
      performerPaths: newPaths,
      selectedItem: s.selectedItem?.type === 'performer' && s.selectedItem.id === id ? null : s.selectedItem,
      selectedItemIds: s.selectedItemIds.filter(x => x !== id),
    }));
    get().pushHistory();
    removeRows('performers', [id]);
    scheduleAutoSave(get());
  },

  updatePerformer: (id: string, updates: Partial<Performer>) => {
    get().captureSnapshot();
    set(s => ({ performers: s.performers.map(p => p.id === id ? { ...p, ...updates } : p) }));
    get().pushHistory();
    scheduleAutoSave(get());
  },

  movePerformer: (performerId: string, formationId: string, x: number, y: number) => {
    const key = `${performerId}-${formationId}`;
    set(s => ({
      performerPositions: {
        ...s.performerPositions,
        [key]: { ...s.performerPositions[key], id: s.performerPositions[key]?.id || uuidv4(), performer_id: performerId, formation_id: formationId, x, y },
      },
    }));
    scheduleAutoSave(get());
  },

  bulkSetPerformerPositions: (formationId: string, updates: { id: string; x: number; y: number }[]) => {
    const state = get();
    const newPositions = { ...state.performerPositions };
    updates.forEach(({ id, x, y }) => {
      const key = `${id}-${formationId}`;
      if (newPositions[key]) {
        newPositions[key] = { ...newPositions[key], x, y };
      }
    });
    get().captureSnapshot();
    set({ performerPositions: newPositions });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  reorderPerformers: (sourceIndex: number, destIndex: number) => {
    const state = get();
    const reordered = [...state.performers];
    const [removed] = reordered.splice(sourceIndex, 1);
    reordered.splice(destIndex, 0, removed);
    const updated = reordered.map((p, i) => ({ ...p, order_index: i }));
    get().captureSnapshot();
    set({ performers: updated });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  addProp: () => {
    const state = get();
    if (!state.show) return;
    const id = uuidv4();
    const prop: Prop = {
      id,
      show_id: state.show.id,
      name: `Prop ${state.props.length + 1}`,
      color: colors.textMuted,
      shape: 'square',
      width: 2,
      depth: 2,
      order_index: state.props.length,
    };
    const cfg2 = state.show!.stage_config;
    const propSpawnX = (cfg2.width / 8) * (state.props.length % 8) + cfg2.width / 16;
    const propSpawnY = cfg2.height + 5;
    const newPositions = { ...state.propPositions };
    state.formations.forEach(f => {
      const key = `${id}-${f.id}`;
      newPositions[key] = {
        id: uuidv4(),
        prop_id: id,
        formation_id: f.id,
        x: propSpawnX,
        y: propSpawnY,
      };
    });
    get().captureSnapshot();
    set(s => ({ props: [...s.props, prop], propPositions: newPositions }));
    get().pushHistory();
    scheduleAutoSave(get());
  },

  deleteProp: async (id: string) => {
    const state = get();
    const newPositions = { ...state.propPositions };
    Object.keys(newPositions).forEach(k => { if (k.startsWith(`${id}-`)) delete newPositions[k]; });
    get().captureSnapshot();
    set(s => ({
      props: s.props.filter(p => p.id !== id),
      propPositions: newPositions,
      selectedItem: s.selectedItem?.type === 'prop' && s.selectedItem.id === id ? null : s.selectedItem,
      selectedItemIds: s.selectedItemIds.filter(x => x !== id),
    }));
    get().pushHistory();
    removeRows('props', [id]);
    scheduleAutoSave(get());
  },

  updateProp: (id: string, updates: Partial<Prop>) => {
    get().captureSnapshot();
    set(s => ({ props: s.props.map(p => p.id === id ? { ...p, ...updates } : p) }));
    get().pushHistory();
    scheduleAutoSave(get());
  },

  moveProp: (propId: string, formationId: string, x: number, y: number) => {
    const key = `${propId}-${formationId}`;
    set(s => ({
      propPositions: {
        ...s.propPositions,
        [key]: { ...s.propPositions[key], id: s.propPositions[key]?.id || uuidv4(), prop_id: propId, formation_id: formationId, x, y },
      },
    }));
    scheduleAutoSave(get());
  },

  reorderProps: (sourceIndex: number, destIndex: number) => {
    const state = get();
    const reordered = [...state.props];
    const [removed] = reordered.splice(sourceIndex, 1);
    reordered.splice(destIndex, 0, removed);
    const updated = reordered.map((p, i) => ({ ...p, order_index: i }));
    get().captureSnapshot();
    set({ props: updated });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  nudgeSelected: (dx: number, dy: number) => {
    const state = get();
    if (!state.activeFormationId || !state.show || state.selectedItemIds.length === 0) return;
    const afId = state.activeFormationId;
    const newPerfPositions = { ...state.performerPositions };
    const newPropPositions = { ...state.propPositions };
    state.selectedItemIds.forEach(id => {
      const pk = `${id}-${afId}`;
      if (newPerfPositions[pk]) {
        newPerfPositions[pk] = { ...newPerfPositions[pk], x: newPerfPositions[pk].x + dx, y: newPerfPositions[pk].y + dy };
      }
      if (newPropPositions[pk]) {
        newPropPositions[pk] = { ...newPropPositions[pk], x: newPropPositions[pk].x + dx, y: newPropPositions[pk].y + dy };
      }
    });
    if (!nudgeHistoryTimeout) get().captureSnapshot();
    set({ performerPositions: newPerfPositions, propPositions: newPropPositions });
    if (nudgeHistoryTimeout) clearTimeout(nudgeHistoryTimeout);
    nudgeHistoryTimeout = setTimeout(() => { get().pushHistory(); nudgeHistoryTimeout = null; }, 400);
    scheduleAutoSave(get());
    const afterState = get();
    if (afterState.activeFormationId) {
      const afId = afterState.activeFormationId;
      const nudgeUpdates: { type: 'performer' | 'prop'; id: string; formationId: string; x: number; y: number }[] = [];
      afterState.selectedItemIds.forEach(id => {
        const perf = afterState.performerPositions[`${id}-${afId}`];
        if (perf) { nudgeUpdates.push({ type: 'performer', id, formationId: afId, x: perf.x, y: perf.y }); return; }
        const prop = afterState.propPositions[`${id}-${afId}`];
        if (prop) nudgeUpdates.push({ type: 'prop', id, formationId: afId, x: prop.x, y: prop.y });
      });
      if (nudgeUpdates.length > 0) broadcast('Positions', nudgeUpdates);
    }
  },

  setPerformerPath: (performerId: string, fromFormationId: string, toFormationId: string, cpDx: number, cpDy: number) => {
    const key = `${performerId}-${fromFormationId}-${toFormationId}`;
    set(s => ({ performerPaths: { ...s.performerPaths, [key]: { cpDx, cpDy } } }));
    scheduleAutoSave(get());
  },

  clearPerformerPath: (performerId: string, fromFormationId: string, toFormationId: string) => {
    const key = `${performerId}-${fromFormationId}-${toFormationId}`;
    set(s => {
      const newPaths = { ...s.performerPaths };
      delete newPaths[key];
      return { performerPaths: newPaths };
    });
    scheduleAutoSave(get());
  },

  optimizeFormationTransition: (fromFormationId: string, toFormationId: string) => {
    const state = get();
    const { performers, performerPositions, performerPaths } = state;
    const newPositions = { ...performerPositions };
    const newPaths = { ...performerPaths };

    // Bucket performers by group_id (ungrouped treated as their own pool)
    const buckets = new Map<string, typeof performers>();
    for (const p of performers) {
      const key = p.group_id ?? '__ungrouped__';
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(p);
    }

    for (const bucket of buckets.values()) {
      // Only include performers present in both formations
      const eligible = bucket.filter(p =>
        performerPositions[`${p.id}-${fromFormationId}`] &&
        performerPositions[`${p.id}-${toFormationId}`]
      );
      if (eligible.length < 2) continue;

      // cost[i][j] = squared distance — minimizing Σd² penalizes outliers quadratically,
      // producing more balanced travel distances than minimizing Σd
      const cost = eligible.map(pi => {
        const from = performerPositions[`${pi.id}-${fromFormationId}`];
        return eligible.map(pj => {
          const to = performerPositions[`${pj.id}-${toFormationId}`];
          const dx = from.x - to.x;
          const dy = from.y - to.y;
          return dx * dx + dy * dy;
        });
      });

      const assignment = hungarian(cost);

      // Greedy swap pass: reduce max travel distance without meaningfully increasing total.
      // Uses raw Euclidean (not d²) so swap decisions reflect actual visual movement.
      const rawDist = (pi: typeof eligible[0], pj: typeof eligible[0]) => {
        const from = performerPositions[`${pi.id}-${fromFormationId}`];
        const to   = performerPositions[`${pj.id}-${toFormationId}`];
        return Math.sqrt((from.x - to.x) ** 2 + (from.y - to.y) ** 2);
      };
      let improved = true;
      while (improved) {
        improved = false;
        for (let a = 0; a < eligible.length; a++) {
          for (let b = a + 1; b < eligible.length; b++) {
            const curDA  = rawDist(eligible[a], eligible[assignment[a]]);
            const curDB  = rawDist(eligible[b], eligible[assignment[b]]);
            const swapDA = rawDist(eligible[a], eligible[assignment[b]]);
            const swapDB = rawDist(eligible[b], eligible[assignment[a]]);
            if (Math.max(swapDA, swapDB) < Math.max(curDA, curDB) &&
                swapDA + swapDB <= (curDA + curDB) * 1.01) {
              [assignment[a], assignment[b]] = [assignment[b], assignment[a]];
              improved = true;
            }
          }
        }
      }

      // Snapshot to-positions before mutating
      const snapshot = eligible.map(p => ({ ...performerPositions[`${p.id}-${toFormationId}`] }));

      // Reassign: performer i gets the to-position originally held by performer assignment[i]
      for (let i = 0; i < eligible.length; i++) {
        const posKey = `${eligible[i].id}-${toFormationId}`;
        const src = snapshot[assignment[i]];
        newPositions[posKey] = { ...newPositions[posKey], x: src.x, y: src.y };
        // Stale paths must be cleared after reassignment
        delete newPaths[`${eligible[i].id}-${fromFormationId}-${toFormationId}`];
      }
    }

    get().captureSnapshot();
    set({ performerPositions: newPositions, performerPaths: newPaths });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  // Shapes only ever move performers — a selected prop sitting in the mix is left alone.
  // With nothing selected, arranges every performer in the formation instead of no-op'ing.
  arrangeSelectedPerformers: (shape: 'line-h' | 'line-v' | 'circle' | 'grid') => {
    const state = get();
    const { activeFormationId, selectedItemIds, performerPositions, performers, show } = state;
    if (!activeFormationId || !show) return;
    const performerIdSet = new Set(performers.map(p => p.id));
    const targetIds = selectedItemIds.length > 0
      ? selectedItemIds.filter(id => performerIdSet.has(id))
      : performers.map(p => p.id);
    const eligible = targetIds
      .map(id => ({ id, pos: performerPositions[`${id}-${activeFormationId}`] }))
      .filter((x): x is { id: string; pos: typeof performerPositions[string] } => !!x.pos);
    if (eligible.length < 2) return;
    const n = eligible.length;
    const cfg = show.stage_config;
    const snapPos = (x: number, y: number) => {
      if (!cfg.snapToGrid) return { x, y };
      const sx = cfg.width / cfg.divisionsX / cfg.subdivisionsX;
      const sy = cfg.height / cfg.divisionsY / cfg.subdivisionsY;
      return { x: Math.round(x / sx) * sx, y: Math.round(y / sy) * sy };
    };
    const cx = eligible.reduce((s, x) => s + x.pos.x, 0) / n;
    const cy = eligible.reduce((s, x) => s + x.pos.y, 0) / n;
    const avgR = eligible.reduce((s, x) => s + Math.sqrt((x.pos.x - cx) ** 2 + (x.pos.y - cy) ** 2), 0) / n;
    const r = Math.max(5, avgR);
    const gap = n > 1 ? Math.min(cfg.width * 0.7 / (n - 1), 8) : 6;
    let targets: { x: number; y: number }[];
    switch (shape) {
      case 'line-h': targets = Array.from({ length: n }, (_, i) => snapPos(cx - (n - 1) / 2 * gap + i * gap, cy)); break;
      case 'line-v': targets = Array.from({ length: n }, (_, i) => snapPos(cx, cy - (n - 1) / 2 * gap + i * gap)); break;
      case 'circle': targets = Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return snapPos(cx + r * Math.cos(a), cy + r * Math.sin(a)); }); break;
      case 'grid': default: {
        const cols = Math.ceil(Math.sqrt(n));
        const rows = Math.ceil(n / cols);
        const gGap = Math.min(6, cfg.width * 0.1);
        targets = Array.from({ length: n }, (_, i) => snapPos(cx - (cols - 1) / 2 * gGap + (i % cols) * gGap, cy - (rows - 1) / 2 * gGap + Math.floor(i / cols) * gGap));
      }
    }
    // Closest-path assignment: greedily pair whichever (performer, target) is nearest, so
    // each performer moves to the target closest to it instead of by selection order —
    // which otherwise made performers needlessly cross paths to reach the shape.
    const usedPerf = new Set<number>();
    const usedTarget = new Set<number>();
    const perfForTarget: number[] = new Array(n).fill(-1);
    for (let k = 0; k < n; k++) {
      let bestP = -1, bestT = -1, bestD = Infinity;
      for (let p = 0; p < n; p++) {
        if (usedPerf.has(p)) continue;
        for (let t = 0; t < n; t++) {
          if (usedTarget.has(t)) continue;
          const dx = eligible[p].pos.x - targets[t].x;
          const dy = eligible[p].pos.y - targets[t].y;
          const d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; bestP = p; bestT = t; }
        }
      }
      usedPerf.add(bestP);
      usedTarget.add(bestT);
      perfForTarget[bestT] = bestP;
    }
    const newPerfPositions = { ...performerPositions };
    for (let t = 0; t < n; t++) {
      const item = eligible[perfForTarget[t]];
      const key = `${item.id}-${activeFormationId}`;
      newPerfPositions[key] = { ...newPerfPositions[key], x: targets[t].x, y: targets[t].y };
    }
    get().captureSnapshot();
    set({ performerPositions: newPerfPositions });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  // With nothing selected, mirrors every performer and prop in the formation instead of
  // no-op'ing.
  mirrorSelectedPerformers: (axis: 'horizontal' | 'vertical') => {
    const state = get();
    const { activeFormationId, selectedItemIds, performerPositions, propPositions, performers, props, show } = state;
    if (!activeFormationId || !show) return;
    const targetIds = selectedItemIds.length > 0 ? selectedItemIds : [...performers.map(p => p.id), ...props.map(p => p.id)];
    if (targetIds.length === 0) return;
    const cfg = show.stage_config;
    const { width, height } = cfg;
    // Pivot around the (selected, or if nothing's selected, every) performers' centroid —
    // props never count toward it, and if no performer is in play, fall back to stage center.
    const performerIdSet = new Set(performers.map(p => p.id));
    const pivotPerformerPos = targetIds
      .filter(id => performerIdSet.has(id))
      .map(id => performerPositions[`${id}-${activeFormationId}`])
      .filter((p): p is NonNullable<typeof p> => !!p);
    const cx = pivotPerformerPos.length > 0 ? pivotPerformerPos.reduce((s, p) => s + p.x, 0) / pivotPerformerPos.length : width / 2;
    const cy = pivotPerformerPos.length > 0 ? pivotPerformerPos.reduce((s, p) => s + p.y, 0) / pivotPerformerPos.length : height / 2;
    const snapPos = (x: number, y: number) => {
      if (!cfg.snapToGrid) return { x, y };
      const sx = width / cfg.divisionsX / cfg.subdivisionsX;
      const sy = height / cfg.divisionsY / cfg.subdivisionsY;
      return { x: Math.round(x / sx) * sx, y: Math.round(y / sy) * sy };
    };
    const newPerfPositions = { ...performerPositions };
    const newPropPositions = { ...propPositions };
    targetIds.forEach(id => {
      const key = `${id}-${activeFormationId}`;
      const pos = newPerfPositions[key] ?? newPropPositions[key];
      if (!pos) return;
      const raw = axis === 'horizontal' ? { x: 2 * cx - pos.x, y: pos.y } : { x: pos.x, y: 2 * cy - pos.y };
      const snapped = snapPos(raw.x, raw.y);
      if (newPerfPositions[key]) newPerfPositions[key] = { ...newPerfPositions[key], ...snapped };
      else newPropPositions[key] = { ...newPropPositions[key], ...snapped };
    });
    get().captureSnapshot();
    set({ performerPositions: newPerfPositions, propPositions: newPropPositions });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  // With nothing selected, rotates every performer and prop in the formation instead of
  // no-op'ing.
  rotateSelectedPerformers: (degrees: 90 | 180 | 270) => {
    const state = get();
    const { activeFormationId, selectedItemIds, performerPositions, propPositions, performers, props, show } = state;
    if (!activeFormationId || !show) return;
    const targetIds = selectedItemIds.length > 0 ? selectedItemIds : [...performers.map(p => p.id), ...props.map(p => p.id)];
    if (targetIds.length === 0) return;
    const cfg = show.stage_config;
    // Pivot around the (selected, or if nothing's selected, every) performers' centroid —
    // props never count toward it, and if no performer is in play, fall back to stage center.
    const performerIdSet = new Set(performers.map(p => p.id));
    const pivotPerformerPos = targetIds
      .filter(id => performerIdSet.has(id))
      .map(id => performerPositions[`${id}-${activeFormationId}`])
      .filter((p): p is NonNullable<typeof p> => !!p);
    const pivotX = pivotPerformerPos.length > 0 ? pivotPerformerPos.reduce((s, p) => s + p.x, 0) / pivotPerformerPos.length : cfg.width / 2;
    const pivotY = pivotPerformerPos.length > 0 ? pivotPerformerPos.reduce((s, p) => s + p.y, 0) / pivotPerformerPos.length : cfg.height / 2;
    const snapPos = (x: number, y: number) => {
      if (!cfg.snapToGrid) return { x, y };
      const sx = cfg.width / cfg.divisionsX / cfg.subdivisionsX;
      const sy = cfg.height / cfg.divisionsY / cfg.subdivisionsY;
      return { x: Math.round(x / sx) * sx, y: Math.round(y / sy) * sy };
    };
    const newPerfPositions = { ...performerPositions };
    const newPropPositions = { ...propPositions };
    targetIds.forEach(id => {
      const key = `${id}-${activeFormationId}`;
      const pos = newPerfPositions[key] ?? newPropPositions[key];
      if (!pos) return;
      const dx = pos.x - pivotX;
      const dy = pos.y - pivotY;
      let nx: number, ny: number;
      if (degrees === 90)       { nx = pivotX - dy; ny = pivotY + dx; }
      else if (degrees === 270) { nx = pivotX + dy; ny = pivotY - dx; }
      else                      { nx = 2 * pivotX - pos.x; ny = 2 * pivotY - pos.y; }
      const snapped = snapPos(nx, ny);
      if (newPerfPositions[key]) newPerfPositions[key] = { ...newPerfPositions[key], ...snapped };
      else newPropPositions[key] = { ...newPropPositions[key], ...snapped };
    });
    get().captureSnapshot();
    set({ performerPositions: newPerfPositions, propPositions: newPropPositions });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  // Swaps two performers' positions in every formation across an inclusive range (the start
  // formation, order_index -1, counts as a valid endpoint too) — the bulk alternative to
  // dragging each performer individually in every one of those formations.
  swapPerformersAcrossRange: (performerIdA, performerIdB, fromFormationId, toFormationId) => {
    const state = get();
    const sorted = [...state.formations].filter(f => f.order_index !== -1).sort(compareFormations);
    const startFormation = state.formations.find(f => f.order_index === -1);
    const ordered = startFormation ? [startFormation, ...sorted] : sorted;
    const startIdx = ordered.findIndex(f => f.id === fromFormationId);
    const endIdx = ordered.findIndex(f => f.id === toFormationId);
    if (startIdx === -1 || endIdx === -1) return;
    const lo = Math.min(startIdx, endIdx);
    const hi = Math.max(startIdx, endIdx);
    const rangeIds = new Set(ordered.slice(lo, hi + 1).map(f => f.id));

    // Swap only x/y, keeping each entry's own id/performer_id/formation_id —
    // swapping the whole object would leave those fields pointing at the wrong
    // performer, so persistAll (which upserts by performer_id+formation_id from
    // those embedded fields, not the map key) would write the positions back
    // unswapped on save.
    const newPositions = { ...state.performerPositions };
    for (const fid of rangeIds) {
      const keyA = `${performerIdA}-${fid}`;
      const keyB = `${performerIdB}-${fid}`;
      const posA = newPositions[keyA];
      const posB = newPositions[keyB];
      if (posA && posB) {
        newPositions[keyA] = { ...posA, x: posB.x, y: posB.y };
        newPositions[keyB] = { ...posB, x: posA.x, y: posA.y };
      } else if (posA && !posB) {
        delete newPositions[keyA];
        newPositions[keyB] = { ...posA, id: uuidv4(), performer_id: performerIdB, formation_id: fid };
      } else if (posB && !posA) {
        delete newPositions[keyB];
        newPositions[keyA] = { ...posB, id: uuidv4(), performer_id: performerIdA, formation_id: fid };
      }
    }

    // Per-transition curve offsets (performerPaths) are keyed to specific from/to geometry.
    // A transition fully inside the range has both its endpoints' positions swapped, so the
    // two performers' curve offsets swap with them. A transition straddling the range's edge
    // has only one endpoint change, so its old curve no longer matches either performer's new
    // path — clear it rather than leave a stale, now-wrong-looking curve.
    const newPaths = { ...state.performerPaths };
    for (let i = 0; i < ordered.length - 1; i++) {
      const fromF = ordered[i].id;
      const toF = ordered[i + 1].id;
      const fromInRange = rangeIds.has(fromF);
      const toInRange = rangeIds.has(toF);
      if (!fromInRange && !toInRange) continue;
      const keyA = `${performerIdA}-${fromF}-${toF}`;
      const keyB = `${performerIdB}-${fromF}-${toF}`;
      if (fromInRange && toInRange) {
        const pA = newPaths[keyA];
        const pB = newPaths[keyB];
        if (pB) newPaths[keyA] = pB; else delete newPaths[keyA];
        if (pA) newPaths[keyB] = pA; else delete newPaths[keyB];
      } else {
        delete newPaths[keyA];
        delete newPaths[keyB];
      }
    }

    get().captureSnapshot();
    set({ performerPositions: newPositions, performerPaths: newPaths });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  setSelectedItem: (item: SelectableItem) => {
    set({ selectedItem: item });
  },

  setSelectedItemIds: (ids: string[]) => {
    const state = get();
    const item = resolveSelectedItem(state.performers, state.props, ids);
    set({ selectedItemIds: ids, selectedItem: item });
  },

  toggleItemSelected: (id: string) => {
    const state = get();
    const already = state.selectedItemIds.includes(id);
    const newIds = already ? state.selectedItemIds.filter(x => x !== id) : [...state.selectedItemIds, id];
    const item = resolveSelectedItem(state.performers, state.props, newIds);
    set({ selectedItemIds: newIds, selectedItem: item });
  },

  selectAllItems: () => {
    const state = get();
    const ids = [...state.performers.map(p => p.id), ...state.props.map(p => p.id)];
    set({ selectedItemIds: ids, selectedItem: null });
  },

  copySelectedPerformers: () => {
    const state = get();
    if (!state.activeFormationId || !state.show) return;
    const sortedForms = state.formations.slice().sort(compareFormations);
    const activeIdx = sortedForms.findIndex(f => f.id === state.activeFormationId);
    const nextFormationId = activeIdx < sortedForms.length - 1 ? sortedForms[activeIdx + 1].id : null;
    const items: SpotlineClipboardItem[] = [];
    state.selectedItemIds.forEach(id => {
      const performer = state.performers.find(p => p.id === id);
      if (performer) {
        const pos = state.performerPositions[`${id}-${state.activeFormationId}`];
        const departurePath = nextFormationId
          ? state.performerPaths[`${id}-${state.activeFormationId}-${nextFormationId}`]
          : undefined;
        if (pos) items.push({ type: 'performer', name: performer.name, color: performer.color, shape: performer.shape, x: pos.x, y: pos.y, departurePath });
        return;
      }
      const prop = state.props.find(p => p.id === id);
      if (prop) {
        const pos = state.propPositions[`${id}-${state.activeFormationId}`];
        if (pos) items.push({ type: 'prop', name: prop.name, color: prop.color, shape: prop.shape, size: prop.size ?? 2, x: pos.x, y: pos.y });
      }
    });
    const stageWidth = state.show.stage_config.width;
    const stageHeight = state.show.stage_config.height;
    _memClipboard = items;
    _memClipboardStage = { width: stageWidth, height: stageHeight };
    navigator.clipboard.writeText(JSON.stringify({ spotlineClipboard: true, version: 1, stageWidth, stageHeight, items })).catch(() => {});
  },

  pastePerformers: () => {
    (async () => {
      const state = get();
      if (!state.activeFormationId || !state.show) return;
      get().captureSnapshot();

      let items: SpotlineClipboardItem[] = [];
      let srcStage: { width: number; height: number } | null = null;
      try {
        const text = await navigator.clipboard.readText();
        const parsed = JSON.parse(text);
        if (parsed?.spotlineClipboard && Array.isArray(parsed.items)) {
          items = parsed.items;
          if (typeof parsed.stageWidth === 'number' && typeof parsed.stageHeight === 'number') {
            srcStage = { width: parsed.stageWidth, height: parsed.stageHeight };
          }
        }
      } catch { /* permission denied or parse error */ }
      if (!items.length && _memClipboard) { items = _memClipboard; srcStage = _memClipboardStage; }
      if (!items.length) return;

      const freshState = get();
      // Rescale copied positions proportionally when pasting into a differently-sized
      // stage, instead of reusing the source stage's raw coordinates verbatim.
      const destCfg = freshState.show!.stage_config;
      const scaleX = srcStage && srcStage.width > 0 ? destCfg.width / srcStage.width : 1;
      const scaleY = srcStage && srcStage.height > 0 ? destCfg.height / srcStage.height : 1;
      if (scaleX !== 1 || scaleY !== 1) {
        items = items.map(item => ({
          ...item,
          x: item.x * scaleX,
          y: item.y * scaleY,
          departurePath: item.departurePath
            ? { cpDx: item.departurePath.cpDx * scaleX, cpDy: item.departurePath.cpDy * scaleY }
            : undefined,
        }));
      }
      const newPerformers: Performer[] = [];
      const newProps: Prop[] = [];
      const posUpdates: { type: 'performer' | 'prop'; id: string; x: number; y: number }[] = [];

      for (const item of items) {
        if (item.type === 'performer') {
          let p = freshState.performers.find(p => p.name.toLowerCase() === item.name.toLowerCase());
          if (!p) {
            p = { id: uuidv4(), show_id: freshState.show!.id, name: item.name, color: item.color, shape: item.shape, order_index: freshState.performers.length + newPerformers.length, created_at: new Date().toISOString() };
            newPerformers.push(p);
          }
          posUpdates.push({ type: 'performer', id: p.id, x: item.x, y: item.y });
        } else {
          let pr = freshState.props.find(p => p.name.toLowerCase() === item.name.toLowerCase());
          if (!pr) {
            const s = item.size ?? 2;
            pr = { id: uuidv4(), show_id: freshState.show!.id, name: item.name, color: item.color, shape: item.shape, width: s, depth: s, order_index: freshState.props.length + newProps.length, created_at: new Date().toISOString() };
            newProps.push(pr);
          }
          posUpdates.push({ type: 'prop', id: pr!.id, x: item.x, y: item.y });
        }
      }

      const afId = freshState.activeFormationId!;
      const cfg = freshState.show!.stage_config;
      const newPerfPositions = { ...freshState.performerPositions };
      const newPropPositions = { ...freshState.propPositions };

      // Place newly created performers backstage in all formations except the paste target
      const allPerformerCountBase = freshState.performers.length;
      newPerformers.forEach((p, i) => {
        const spawnX = (cfg.width / 8) * ((allPerformerCountBase + i) % 8) + cfg.width / 16;
        const spawnY = -5;
        freshState.formations.forEach(f => {
          if (f.id === afId) return;
          const key = `${p.id}-${f.id}`;
          newPerfPositions[key] = { id: uuidv4(), performer_id: p.id, formation_id: f.id, x: spawnX, y: spawnY };
        });
      });

      posUpdates.forEach(({ type, id, x, y }) => {
        if (type === 'performer') {
          const key = `${id}-${afId}`;
          newPerfPositions[key] = { ...newPerfPositions[key], id: newPerfPositions[key]?.id || uuidv4(), performer_id: id, formation_id: afId, x, y };
        } else {
          const key = `${id}-${afId}`;
          newPropPositions[key] = { ...newPropPositions[key], id: newPropPositions[key]?.id || uuidv4(), prop_id: id, formation_id: afId, x, y };
        }
      });

      set(s => ({
        performers: [...s.performers, ...newPerformers],
        props: [...s.props, ...newProps],
        performerPositions: newPerfPositions,
        propPositions: newPropPositions,
      }));

      // Apply departure paths to the next formation if present in the clipboard
      const sortedForms = freshState.formations.slice().sort(compareFormations);
      const activeIdx = sortedForms.findIndex(f => f.id === afId);
      const nextFormationId = activeIdx < sortedForms.length - 1 ? sortedForms[activeIdx + 1].id : null;
      if (nextFormationId) {
        const allPerformers = [...freshState.performers, ...newPerformers];
        for (const item of items) {
          if (item.type === 'performer' && item.departurePath) {
            const p = allPerformers.find(p => p.name.toLowerCase() === item.name.toLowerCase());
            if (p) get().setPerformerPath(p.id, afId, nextFormationId, item.departurePath.cpDx, item.departurePath.cpDy);
          }
        }
      }

      get().pushHistory();
      scheduleAutoSave(get());
    })();
  },

  addPerformerGroup: () => {
    const state = get();
    if (!state.show) return;
    const id = uuidv4();
    const group: PerformerGroup = {
      id,
      show_id: state.show.id,
      name: `Group ${state.performerGroups.length + 1}`,
      color: APP_COLORS[state.performerGroups.length % APP_COLORS.length],
      order_index: state.performerGroups.length,
    };
    get().captureSnapshot();
    set(s => ({ performerGroups: [...s.performerGroups, group] }));
    get().pushHistory();
    scheduleAutoSave(get());
  },

  deletePerformerGroup: async (id: string) => {
    get().captureSnapshot();
    set(s => ({
      performerGroups: s.performerGroups.filter(g => g.id !== id),
      performers: s.performers.map(p => p.group_id === id ? { ...p, group_id: undefined } : p),
    }));
    get().pushHistory();
    removeRows('performerGroups', [id]);
    scheduleAutoSave(get());
  },

  updatePerformerGroup: (id: string, updates: Partial<PerformerGroup>) => {
    const before = get();
    set(s => ({ performerGroups: s.performerGroups.map(g => g.id === id ? { ...g, ...updates } : g) }));
    broadcastHistoryChanges(before, { performerGroups: get().performerGroups });
    scheduleAutoSave(get());
  },

  reorderPerformerGroups: (sourceIndex: number, destIndex: number) => {
    const state = get();
    const reordered = [...state.performerGroups];
    const [removed] = reordered.splice(sourceIndex, 1);
    reordered.splice(destIndex, 0, removed);
    const updated = reordered.map((g, i) => ({ ...g, order_index: i }));
    get().captureSnapshot();
    set({ performerGroups: updated });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  assignPerformerToGroup: (performerId: string, groupId: string | null) => {
    get().captureSnapshot();
    set(s => ({
      performers: s.performers.map(p => p.id === performerId ? { ...p, group_id: groupId ?? undefined } : p),
    }));
    get().pushHistory();
    scheduleAutoSave(get());
  },

  setAudioVolume: (v: number) => {
    set({ audioVolume: v });
  },

  setAudioMuted: (m: boolean) => {
    set({ audioMuted: m });
  },

  addAudioSegment: () => {
    const state = get();
    if (!state.show) return;
    const sorted = [...state.audioSegments].sort((a, b) => a.order_index - b.order_index);

    const selIdx = state.selectedAudioSegmentId
      ? sorted.findIndex(s => s.id === state.selectedAudioSegmentId)
      : -1;
    // Insert right after the selected segment, or at the end if nothing's selected.
    const insertAfterIdx = selIdx >= 0 ? selIdx : sorted.length - 1;

    const startsAt = sorted.slice(0, insertAfterIdx + 1).reduce((t, s) => t + s.duration, 0);
    const bpm = bpmAt(state.songs, state.show.bpm, startsAt);
    const beatDur = bpm ? 60 / bpm : 1;

    const seg: AudioSegment = {
      id: uuidv4(),
      show_id: state.show.id,
      name: 'Segment',
      duration: beatDur * 8,
      order_index: insertAfterIdx + 1,
      color: colorUnlike(sorted[insertAfterIdx]?.color, sorted[insertAfterIdx + 1]?.color),
    };

    const before = sorted.slice(0, insertAfterIdx + 1);
    const after = sorted.slice(insertAfterIdx + 1);
    const newSegments = [...before, seg, ...after].map((s, i) => ({ ...s, order_index: i }));

    get().captureSnapshot();
    set({ audioSegments: newSegments, selectedAudioSegmentId: seg.id });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  updateAudioSegment: (id: string, changes: Partial<AudioSegment>) => {
    const { audioSegments } = get();
    get().captureSnapshot();
    set({ audioSegments: audioSegments.map(s => s.id === id ? { ...s, ...changes } : s) });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  deleteAudioSegment: async (id: string) => {
    const { audioSegments, selectedAudioSegmentId } = get();
    const sorted = [...audioSegments].sort((a, b) => a.order_index - b.order_index);
    const idx = sorted.findIndex(s => s.id === id);
    const remaining = sorted.filter(s => s.id !== id).map((s, i) => ({ ...s, order_index: i }));
    let nextSelected = selectedAudioSegmentId;
    if (selectedAudioSegmentId === id) {
      nextSelected = (remaining[idx] ?? remaining[idx - 1] ?? null)?.id ?? null;
    }
    get().captureSnapshot();
    set({ audioSegments: remaining, selectedAudioSegmentId: nextSelected });
    get().pushHistory();
    removeRows('audioSegments', [id]);
    scheduleAutoSave(get());
  },

  setSelectedAudioSegment: (id: string | null) => {
    set({ selectedAudioSegmentId: id });
  },

  reorderAudioSegments: (sourceIndex: number, destIndex: number) => {
    const state = get();
    const sorted = [...state.audioSegments].sort((a, b) => a.order_index - b.order_index);
    const [removed] = sorted.splice(sourceIndex, 1);
    sorted.splice(destIndex, 0, removed);
    const updated = sorted.map((s, i) => ({ ...s, order_index: i }));
    get().captureSnapshot();
    set({ audioSegments: updated });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  addSongAt: (t: number) => {
    const { show, songs, songsAvailable } = get();
    if (!show || !songsAvailable) return;
    // The first song would leave the time before it without one, so that becomes a song too.
    const starts = songs.length > 0 ? [Math.max(0, t)] : t < MIN_SONG_LENGTH ? [0] : [0, t];
    if (starts.some(start => isTooClose(songs, start))) {
      get().addToast('Songs must start at least 1 second apart', 'warning');
      return;
    }
    let all = songs;
    for (const start of starts) {
      let n = all.length + 1;
      while (all.some(s => s.name === `Song ${n}`)) n++;
      const next = all.find(s => s.start_time > start);
      const song: Song = {
        id: uuidv4(),
        show_id: show.id,
        name: `Song ${n}`,
        start_time: start,
        color: colorUnlike(songAt(all, start)?.color, next?.color),
        bpm: null,
      };
      all = [...all, song].sort(compareSongs);
    }
    unfoldAt(starts.at(-1)!);
    get().captureSnapshot();
    set({ songs: all });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  updateSong: (id: string, changes: Partial<Song>) => {
    const { songs } = get();
    const song = songs.find(s => s.id === id);
    if (!song) return; // a collaborator may have just deleted it
    if (changes.start_time !== undefined && isTooClose(songs.filter(s => s.id !== id), changes.start_time)) {
      get().addToast('Songs must start at least 1 second apart', 'warning');
      return;
    }
    if (!changedFields(song, { ...song, ...changes })) return;
    get().captureSnapshot();
    set({ songs: songs.map(s => s.id === id ? { ...s, ...changes } : s).sort(compareSongs) });
    get().pushHistory();
    scheduleAutoSave(get());
  },

  // Its formations stay: the time simply becomes part of the song before.
  deleteSong: (id: string) => {
    const { songs } = get();
    const idx = songs.findIndex(s => s.id === id);
    if (idx === -1) return;
    get().captureSnapshot();
    set({ songs: songs.filter(s => s.id !== id) });
    get().pushHistory();
    removeRows('songs', [id]);
    scheduleAutoSave(get());
    if (idx > 0) get().addToast(`${songs[idx].name}'s formations are now in ${songs[idx - 1].name}`);
    else if (songs.length > 1) get().addToast(`${songs[idx].name}'s formations are no longer in a song`);
  },

  toggleSongFolded: (id: string) => {
    const { foldedSongIds } = get();
    setFolded(foldedSongIds.includes(id) ? foldedSongIds.filter(x => x !== id) : [...foldedSongIds, id]);
  },

  foldAllSongs: () => setFolded(get().songs.map(s => s.id)),

  unfoldAllSongs: () => setFolded([]),

  setViewMode: (mode: '2d' | '3d') => {
    set({ viewMode: mode });
  },

  captureSnapshot: () => {
    if (historyGroupOpen) return;
    historyBaseline = snapshotState(get());
  },

  beginHistoryGroup: () => {
    get().captureSnapshot();
    historyGroupOpen = true;
  },

  endHistoryGroup: () => {
    if (!historyGroupOpen) return;
    historyGroupOpen = false;
    get().pushHistory();
  },

  pushHistory: () => {
    if (!historyBaseline || historyGroupOpen) return;
    const state = get();
    const postSnapshot = snapshotState(state);
    const forward = computePatch(historyBaseline, postSnapshot);
    const reverse = computePatch(postSnapshot, historyBaseline);
    const baseline = historyBaseline;
    historyBaseline = null;
    if (isPatchEmpty(forward) && isPatchEmpty(reverse)) return;
    // Every action that captures a snapshot and pushes history — not just undo/redo — should
    // broadcast whatever formations/positions it changed, so paste, "reset to previous formation",
    // arrange/mirror/rotate tools etc. show up live for collaborators too, the same as a drag does.
    broadcastHistoryChanges(baseline, postSnapshot);
    broadcastEdited(forward);
    // A new change drops what was undone. Steps the user skipped undoing are still in effect, so they stay.
    const newHistory = state.history
      .filter((e, i) => (i <= state.historyIndex) !== !!e.skipped)
      .map(e => e.skipped ? { ...e, skipped: undefined } : e);
    const last = newHistory.at(-1);
    if (state.historyIndex === state.history.length - 1 && continuesTyping(last, forward, reverse)) {
      newHistory.pop();
      if (!cancelsOut(forward, last!.reverse)) {
        newHistory.push({ ...last!, forward, at: Date.now(), label: describeStep(forward, last!.reverse, baseline, postSnapshot) });
      }
    } else {
      newHistory.push({ id: uuidv4(), at: Date.now(), label: describeStep(forward, reverse, baseline, postSnapshot), forward, reverse });
    }
    if (newHistory.length > MAX_HISTORY) newHistory.shift();
    set({ history: newHistory, historyIndex: newHistory.length - 1 });
    dismissOffers(set);
  },

  undo: () => { stepHistory(get, set, 'undo'); },

  redo: () => { stepHistory(get, set, 'redo'); },

  // Goes to just after the given step, or to before all of them.
  jumpToHistory: (id) => jumpHistory(get, set, id),

  uploadMusic: async (file: File) => {
    if (!file.type.startsWith('audio/')) {
      throw new Error('Only audio files are supported.');
    }
    if (file.size > 52_428_800) {
      throw new Error('Audio file must be under 50 MB.');
    }
    const state = get();
    if (!state.show) return;
    if (isSupabaseConfigured()) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${state.show.id}/${safeName}`;
      const { error } = await supabase.storage.from('audio').upload(path, file, { upsert: true });
      if (error) throw new Error(error.message);
      const { data: signedData } = await supabase.storage.from('audio').createSignedUrl(path, 604800); // 7 days
      const playbackUrl = signedData?.signedUrl ?? '';
      // Store path for re-signing, use signed URL for immediate playback
      set(s => ({ show: s.show ? { ...s.show, music_url: playbackUrl, music_filename: file.name, music_storage_path: path } as any : null }));
    } else {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      set(s => ({ show: s.show ? { ...s.show, music_url: url, music_filename: file.name } : null }));
    }
    scheduleAutoSave(get());
  },

  removeMusic: () => {
    const show = get().show;
    const storagePath = (show as any)?.music_storage_path as string | null | undefined;
    set(s => ({ show: s.show ? { ...s.show, music_url: null, music_filename: null, music_storage_path: null } as any : null }));
    if (isSupabaseConfigured() && show?.id) {
      supabase.from('shows').update({ music_url: null, music_filename: null, music_storage_path: null }).eq('id', show.id).then(() => {});
      if (storagePath) {
        supabase.storage.from('audio').remove([storagePath]).then(() => {});
      }
    }
    scheduleAutoSave(get());
  },

  addToast: (message, type = 'info', actions) => {
    const id = uuidv4();
    // Only the newest offer stays up, so its buttons are never ambiguous.
    set(s => ({ toasts: [...(actions ? s.toasts.filter(t => !t.actions) : s.toasts), { id, message, type: type!, actions }] }));
    // An offer waits for an answer.
    if (actions) return;
    setTimeout(() => {
      set(s => ({ toasts: s.toasts.filter(t => t.id !== id) }));
    }, type === 'error' ? 8000 : 4000);
  },

  removeToast: (id) => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })),

  setRealtimeConnected: (connected) => set({ realtimeConnected: connected }),

  setCurrentUserRole: (role) => set({ currentUserRole: role }),

  persistAll: () => enqueueSave(async () => {
    const state = get();
    if (!state.show || cannotSave(state)) return;
    set({ isSaving: true });

    if (!isSupabaseConfigured()) {
      localStorage.setItem(`show-${state.show.id}`, JSON.stringify({
        show: state.show,
        formations: state.formations,
        performers: state.performers,
        props: state.props,
        performerPositions: state.performerPositions,
        propPositions: state.propPositions,
        performerPaths: state.performerPaths,
        performerGroups: state.performerGroups,
        audioSegments: state.audioSegments,
        songs: state.songs,
      }));
      setTimeout(() => set({ isSaving: false }), 300);
      return;
    }

    try {
      const ok = await saveChanges(state);
      if (ok || !(await lostEditAccess(state.show.id))) handleSaveResult(ok);
    } finally {
      set({ isSaving: false });
    }
  }),
}));

export const useIsViewer = () => useShowStore(s => s.currentUserRole === 'viewer');

// Viewers can't change a show. Stopping it here covers every button, field, drag and shortcut.
const EDIT_ACTIONS = [
  'updateShowTitle', 'updateShowBpm', 'updateStageConfig', 'uploadMusic', 'removeMusic',
  'addFormation', 'addFormationAfter', 'addStartFormation', 'duplicateFormation', 'deleteFormation', 'deleteFormations',
  'updateFormation', 'reorderFormations', 'resetFormationToPrev', 'pastePositionsToFormation', 'optimizeFormationTransition',
  'addPerformer', 'deletePerformer', 'updatePerformer', 'reorderPerformers', 'movePerformer', 'bulkSetPerformerPositions',
  'addProp', 'deleteProp', 'updateProp', 'reorderProps', 'moveProp',
  'pastePerformers', 'nudgeSelected', 'setPerformerPath', 'clearPerformerPath',
  'arrangeSelectedPerformers', 'mirrorSelectedPerformers', 'rotateSelectedPerformers', 'swapPerformersAcrossRange',
  'addPerformerGroup', 'deletePerformerGroup', 'updatePerformerGroup', 'reorderPerformerGroups', 'assignPerformerToGroup',
  'addAudioSegment', 'updateAudioSegment', 'deleteAudioSegment', 'reorderAudioSegments',
  'addSongAt', 'updateSong', 'deleteSong',
  'undo', 'redo', 'jumpToHistory',
] as const satisfies readonly (keyof ShowState)[];

const actions = useShowStore.getState() as unknown as Record<string, (...args: unknown[]) => unknown>;
useShowStore.setState(Object.fromEntries(EDIT_ACTIONS.map(name => {
  const action = actions[name];
  return [name, (...args: unknown[]) => useShowStore.getState().currentUserRole === 'viewer' ? undefined : action(...args)];
})) as Partial<ShowState>);
