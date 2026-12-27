import { supabase, supabaseOnExit } from './supabase';
import type { AudioSegment, Formation, Performer, PerformerGroup, PerformerPosition, Prop, PropPosition, Show, Song } from './types';

// Works out what this device has changed since the last load or save, and saves only that.
// Saving the whole show instead would overwrite collaborators' newer edits with our older
// copies, and bring back rows they've deleted.

export interface SharedData {
  show: Show | null;
  formations: Formation[];
  performers: Performer[];
  props: Prop[];
  performerGroups: PerformerGroup[];
  audioSegments: AudioSegment[];
  songs: Song[];
  performerPositions: Record<string, PerformerPosition>;
  propPositions: Record<string, PropPosition>;
  performerPaths: Record<string, { cpDx: number; cpDy: number }>;
}

const LIST_TABLES = {
  formations: 'formations',
  performers: 'performers',
  props: 'props',
  performerGroups: 'performer_groups',
  audioSegments: 'audio_segments',
  songs: 'songs',
} as const;
export type ListKey = keyof typeof LIST_TABLES;
type RowKey = ListKey | 'performerPositions' | 'propPositions';
export const LIST_KEYS = Object.keys(LIST_TABLES) as ListKey[];
const ROW_KEYS: RowKey[] = [...LIST_KEYS, 'performerPositions', 'propPositions'];

type Row = Record<string, unknown>;
type Rows = Record<RowKey, Map<string, Row>>;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Fields that differ, with their new values. Cleared fields become null: undefined would be
// dropped from the request and never saved.
export function changedFields(from: object, to: object): Row | null {
  const a = from as Row, b = to as Row;
  const fields: Row = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'created_at' || k === 'updated_at') continue;
    if (!same(a[k], b[k])) fields[k] = b[k] ?? null;
  }
  return Object.keys(fields).length > 0 ? fields : null;
}

function rowsOf(data: SharedData): Rows {
  const rows = {} as Rows;
  for (const key of LIST_KEYS) rows[key] = new Map(data[key].map(x => [x.id, x as unknown as Row]));

  // Curves are stored on the destination's position row.
  // key = performerId-fromFormationId-toFormationId, each UUID is 36 chars
  const pathByDest: Record<string, { cpDx: number; cpDy: number }> = {};
  for (const [key, path] of Object.entries(data.performerPaths)) {
    pathByDest[`${key.substring(0, 36)}-${key.substring(74)}`] = path;
  }
  // One position pointing at a deleted performer, prop or formation makes the database reject
  // the whole batch, so leave those out. Ids are left out too: positions received from
  // collaborators have none, and mixing the two also gets the batch rejected.
  rows.performerPositions = new Map();
  for (const [key, p] of Object.entries(data.performerPositions)) {
    if (!rows.performers.has(p.performer_id) || !rows.formations.has(p.formation_id)) continue;
    const path = pathByDest[key];
    rows.performerPositions.set(key, {
      performer_id: p.performer_id, formation_id: p.formation_id, x: p.x, y: p.y,
      cp_dx: path?.cpDx ?? 0, cp_dy: path?.cpDy ?? 0,
    });
  }
  rows.propPositions = new Map();
  for (const [key, p] of Object.entries(data.propPositions)) {
    if (!rows.props.has(p.prop_id) || !rows.formations.has(p.formation_id)) continue;
    rows.propPositions.set(key, { prop_id: p.prop_id, formation_id: p.formation_id, x: p.x, y: p.y });
  }
  return rows;
}

// What the database holds, as far as this device knows. Null when there's nothing to save to.
let saved: { show: Row; rows: Rows } | null = null;
const pendingDeletes = new Map<string, ListKey>();
// Ids deleted in the last few seconds, so late database events about them can be ignored.
const recentDeletes = new Set<string>();

export function resetSaved(data: SharedData | null) {
  saved = data?.show ? { show: { ...data.show }, rows: cloneRows(rowsOf(data)) } : null;
  pendingDeletes.clear();
}

function cloneRows(rows: Rows): Rows {
  const copy = {} as Rows;
  for (const key of ROW_KEYS) copy[key] = new Map([...rows[key]].map(([id, row]) => [id, { ...row }]));
  return copy;
}

export function noteDeleted(ids: string[]) {
  for (const id of ids) {
    recentDeletes.add(id);
    setTimeout(() => recentDeletes.delete(id), 10_000);
  }
}
export const wasJustDeleted = (id: string) => pendingDeletes.has(id) || recentDeletes.has(id);

// Deletions are always explicit. A row merely missing from the store is never deleted.
export function queueDelete(key: ListKey, ids: string[]) {
  for (const id of ids) pendingDeletes.set(id, key);
}

function forgetRows(key: ListKey, ids: string[]) {
  if (!saved) return;
  const gone = new Set(ids);
  for (const id of ids) saved.rows[key].delete(id);
  // The database deletes their positions with them.
  for (const posKey of ['performerPositions', 'propPositions'] as const) {
    for (const [id, row] of saved.rows[posKey]) {
      if (gone.has(row.formation_id as string) || gone.has((row.performer_id ?? row.prop_id) as string)) saved.rows[posKey].delete(id);
    }
  }
}

// Saves everything changed on this device. Resolves to false if anything failed; whatever
// failed still counts as unsaved, so calling this again retries it. `exiting` is for when the
// page may be about to close and can't wait for anything.
export async function saveChanges(data: SharedData, exiting = false): Promise<boolean> {
  const db = exiting ? supabaseOnExit : supabase;
  const base = saved;
  if (!base || !data.show || base.show.id !== data.show.id) return true;
  const now = rowsOf(data);
  let ok = true;

  async function send(request: PromiseLike<{ error: unknown }>, onSaved: () => void) {
    try {
      const { error } = await request;
      if (error) ok = false;
      else if (saved === base) onSaved();
    } catch {
      ok = false;
    }
  }

  const deletes: { key: ListKey; ids: string[] }[] = [];
  for (const key of LIST_KEYS) {
    const ids: string[] = [];
    for (const [id, k] of pendingDeletes) {
      if (k !== key) continue;
      // Put back by an undo or redo before it was ever deleted.
      if (now[key].has(id)) pendingDeletes.delete(id);
      else ids.push(id);
    }
    if (ids.length > 0) deletes.push({ key, ids });
  }

  const inserts = {} as Record<RowKey, [string, Row][]>;
  const updates = {} as Record<RowKey, [string, Row][]>;
  for (const key of ROW_KEYS) {
    inserts[key] = [];
    updates[key] = [];
    for (const [id, row] of now[key]) {
      const old = base.rows[key].get(id);
      if (!old) { inserts[key].push([id, { ...row }]); continue; }
      const fields = old === row ? null : changedFields(old, row);
      if (fields) updates[key].push([id, fields]);
    }
  }
  const showFields = changedFields(base.show, data.show);
  if (!showFields && deletes.length === 0 && ROW_KEYS.every(k => !inserts[k].length && !updates[k].length)) return true;

  function sendList(key: ListKey): Promise<void>[] {
    const jobs: Promise<void>[] = [];
    if (inserts[key].length > 0) {
      const sent = inserts[key];
      jobs.push(send(
        db.from(LIST_TABLES[key]).upsert(sent.map(([, row]) => row), { defaultToNull: false }),
        () => sent.forEach(([id, row]) => base!.rows[key].set(id, row)),
      ));
    }
    // update, not upsert: an update can't bring back a row a collaborator has deleted.
    // Rows getting the same change share one request.
    const byChange = new Map<string, { fields: Row; ids: string[] }>();
    for (const [id, fields] of updates[key]) {
      const k = JSON.stringify(fields);
      const group = byChange.get(k);
      if (group) group.ids.push(id); else byChange.set(k, { fields, ids: [id] });
    }
    for (const { fields, ids } of byChange.values()) {
      jobs.push(send(
        db.from(LIST_TABLES[key]).update(fields).in('id', ids),
        () => ids.forEach(id => Object.assign(base!.rows[key].get(id) ?? {}, fields)),
      ));
    }
    return jobs;
  }

  function sendPositions(key: 'performerPositions' | 'propPositions', table: string, onConflict: string): Promise<void>[] {
    const ids = [...inserts[key], ...updates[key]].map(([id]) => id);
    if (ids.length === 0) return [];
    return [send(
      db.from(table).upsert(ids.map(id => now[key].get(id)!), { onConflict }),
      () => ids.forEach(id => base!.rows[key].set(id, { ...now[key].get(id)! })),
    )];
  }

  // Everything goes out at once, so a closing tab can still send it — except that new rows
  // must exist before anything that references them.
  const first = Promise.all([
    // update, not upsert: upsert also checks the insert policy, which rejects editors who
    // aren't the owner.
    send(
      db.from('shows').update({ ...showFields, updated_at: new Date().toISOString() }).eq('id', data.show.id),
      () => Object.assign(base.show, showFields),
    ),
    ...deletes.map(({ key, ids }) => send(
      db.from(LIST_TABLES[key]).delete().in('id', ids),
      () => {
        ids.forEach(id => pendingDeletes.delete(id));
        noteDeleted(ids);
        forgetRows(key, ids);
      },
    )),
    ...sendList('formations'), ...sendList('props'), ...sendList('performerGroups'), ...sendList('audioSegments'), ...sendList('songs'),
  ]);
  if (!exiting && inserts.performerGroups.length > 0) await first;
  const performers = Promise.all(sendList('performers'));
  if (!exiting && (inserts.formations.length > 0 || inserts.props.length > 0)) await first;
  if (!exiting && inserts.performers.length > 0) await performers;
  await Promise.all([
    first, performers,
    ...sendPositions('performerPositions', 'performer_positions', 'performer_id,formation_id'),
    ...sendPositions('propPositions', 'prop_positions', 'prop_id,formation_id'),
  ]);
  return ok;
}

// Whether anything here still differs from the database.
export function hasUnsaved(data: SharedData): boolean {
  if (!saved || !data.show || saved.show.id !== data.show.id) return false;
  if (pendingDeletes.size > 0 || changedFields(saved.show, data.show)) return true;
  const base = saved.rows, now = rowsOf(data);
  return ROW_KEYS.some(key => [...now[key]].some(([id, row]) => {
    const old = base[key].get(id);
    return !old || changedFields(old, row) !== null;
  }));
}

// Collaborators take it that whoever makes a change saves it. So once we've sent them one,
// always save it — even if it only puts back the value we last saw, since they may have saved
// something else in between.
const MUST_SAVE = '\0unsaved';
export function noteLocalChange(prev: SharedData, next: SharedData) {
  if (!saved) return;
  const before = rowsOf(prev), after = rowsOf(next);
  for (const key of ROW_KEYS) {
    for (const [id, row] of after[key]) {
      const savedRow = saved.rows[key].get(id);
      const old = before[key].get(id);
      if (!savedRow || old === row) continue;
      // Restored by an undo: insert it again, in case it never reached the database.
      if (!old) { saved.rows[key].delete(id); continue; }
      for (const f of Object.keys(changedFields(old, row) ?? {})) savedRow[f] = MUST_SAVE;
    }
  }
}

// A collaborator's change is theirs to save, so record it as saved — unless we have an unsaved
// change to the same field, which still needs saving.
export function noteRemoteChange(prev: SharedData, next: SharedData) {
  if (!saved) return;
  const before = rowsOf(prev), after = rowsOf(next);
  for (const key of ROW_KEYS) {
    const savedRows = saved.rows[key];
    for (const [id, row] of after[key]) {
      const old = before[key].get(id);
      if (old === row) continue;
      if (!old) { savedRows.set(id, { ...row }); continue; }
      const savedRow = savedRows.get(id);
      const fields = savedRow && changedFields(old, row);
      if (!fields) continue;
      for (const f of Object.keys(fields)) if (same(old[f], savedRow[f])) savedRow[f] = fields[f];
    }
  }
  for (const key of LIST_KEYS) {
    const gone = [...before[key].keys()].filter(id => !after[key].has(id));
    if (gone.length > 0) forgetRows(key, gone);
  }
}

// Drops the fields we've changed but not saved yet, so an incoming row can't undo them.
export function withoutUnsaved<T extends object>(key: ListKey | 'show', local: object, incoming: T): Partial<T> {
  const savedRow = key === 'show' ? saved?.show : saved?.rows[key].get((local as { id: string }).id);
  if (!savedRow) return incoming;
  return Object.fromEntries(
    Object.entries(incoming).filter(([f]) => same((local as Row)[f], savedRow[f])),
  ) as Partial<T>;
}

// Records a row the database has just told us about. False if we haven't saved it ourselves
// yet, meaning this is the echo of our own insert.
export function noteDatabaseRow(key: ListKey | 'show', row: Row): boolean {
  const savedRow = key === 'show' ? saved?.show : saved?.rows[key].get(row.id as string);
  if (!savedRow) return false;
  Object.assign(savedRow, row);
  return true;
}
