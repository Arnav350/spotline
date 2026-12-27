import type { HistoryEntry, HistoryPatch, HistorySnapshot } from './types';

type ListPatch = Record<string, { op: 'insert' | 'update'; data: Record<string, unknown> } | null>;

// In the order they're described: deleting a group also changes its performers, for example.
const NOUNS = [
  ['formations', 'formation'],
  ['performerGroups', 'group'],
  ['performers', 'performer'],
  ['props', 'prop'],
  ['audioSegments', 'segment'],
  ['songs', 'song'],
] as const;

// What a step did, in words. `before` and `after` are the show on either side of it.
export function describeStep(
  forward: HistoryPatch,
  reverse: HistoryPatch,
  before: Pick<HistorySnapshot, typeof NOUNS[number][0]>,
  after: Pick<HistorySnapshot, typeof NOUNS[number][0]>,
): string {
  const names = new Map<string, string>();
  for (const side of [before, after]) for (const [key] of NOUNS) for (const x of side[key]) names.set(x.id, x.name);
  const nameOf = (id: string) => names.get(id)?.trim() || 'Untitled';
  const count = (ids: string[], noun: string) => ids.length === 1 ? `${noun} ${nameOf(ids[0])}` : `${ids.length} ${noun}s`;

  for (const [key, noun] of NOUNS) {
    const entries = Object.entries((forward[key] ?? {}) as ListPatch);
    const added = entries.filter(([, e]) => e?.op === 'insert').map(([id]) => id);
    const deleted = entries.filter(([, e]) => e === null).map(([id]) => id);
    if (added.length > 0) return `Added ${count(added, noun)}`;
    if (deleted.length > 0) return `Deleted ${count(deleted, noun)}`;
  }

  // Moves come before edits, which here can only be side effects.
  const moved = [...Object.values(forward.performerPositions ?? {}), ...Object.values(forward.propPositions ?? {})].flatMap(p => p ? [p] : []);
  if (moved.length > 0) {
    const items = [...new Set(moved.map(p => 'prop_id' in p ? p.prop_id : p.performer_id))];
    const places = [...new Set(moved.map(p => p.formation_id))];
    const noun = !forward.propPositions ? 'performers' : !forward.performerPositions ? 'props' : 'items';
    return `Moved ${items.length === 1 ? nameOf(items[0]) : `${items.length} ${noun}`} in ${places.length === 1 ? nameOf(places[0]) : `${places.length} formations`}`;
  }

  for (const [key, noun] of NOUNS) {
    const edits = Object.entries((forward[key] ?? {}) as ListPatch).flatMap(([id, e]) => {
      const fields = Object.keys(e?.data ?? {}).filter(f => f !== 'order_index');
      return fields.length > 0 ? [{ id, fields, data: e!.data }] : [];
    });
    if (edits.length === 0) continue;
    const what = count(edits.map(e => e.id), noun);
    const has = (field: string) => edits.some(e => e.fields.includes(field));
    if (has('name')) {
      if (edits.length > 1) return `Renamed ${what}`;
      const old = (reverse[key] as ListPatch | undefined)?.[edits[0].id]?.data.name as string | undefined;
      return `Renamed ${noun} ${old?.trim() || 'Untitled'} to ${(edits[0].data.name as string).trim() || 'Untitled'}`;
    }
    if (has('group_id')) {
      const group = edits[0].data.group_id as string | null | undefined;
      return group ? `Put ${what} in ${nameOf(group)}` : `Took ${what} out of its group`;
    }
    if (has('notes')) return `Edited notes for ${what}`;
    if (has('start_time')) return `Moved ${what}`;
    if (has('bpm')) return `Changed BPM of ${what}`;
    if (has('duration')) return `Changed length of ${what}`;
    if (has('transition_duration')) return `Changed transition time of ${what}`;
    if (has('transition_easing')) return `Changed easing of ${what}`;
    if (has('color')) return `Changed color of ${what}`;
    if (has('shape')) return `Changed shape of ${what}`;
    if (has('width') || has('depth')) return `Resized ${what}`;
    return `Edited ${what}`;
  }

  for (const [key, noun] of NOUNS) if (forward[key]) return `Reordered ${noun}s`;

  const curves = Object.entries(forward.performerPaths ?? {});
  if (curves.length > 0) {
    const owners = [...new Set(curves.map(([k]) => k.substring(0, 36)))];
    return `${curves.every(([, v]) => v === null) ? 'Cleared' : 'Changed'} path of ${count(owners, 'performer')}`;
  }
  return 'Edited show';
}

const TYPED_FIELDS = ['name', 'notes', 'color', 'width', 'depth'];
const TYPING_PAUSE_MS = 2000;

// The one field this patch changes, if it's the kind that changes on every keystroke.
function typedField(patch: HistoryPatch) {
  const lists = Object.entries(patch) as [string, ListPatch][];
  if (lists.length !== 1) return null;
  const rows = Object.entries(lists[0][1]);
  const entry = rows[0]?.[1];
  if (rows.length !== 1 || entry?.op !== 'update') return null;
  const fields = Object.entries(entry.data);
  if (fields.length !== 1 || !TYPED_FIELDS.includes(fields[0][0])) return null;
  return { path: `${lists[0][0]} ${rows[0][0]} ${fields[0][0]}`, value: fields[0][1] };
}

// Whether a new change just continues the typing (or color picking) in the previous step.
export function continuesTyping(last: HistoryEntry | undefined, forward: HistoryPatch, reverse: HistoryPatch): boolean {
  if (!last || Date.now() - last.at > TYPING_PAUSE_MS) return false;
  const earlier = typedField(last.forward), now = typedField(forward), from = typedField(reverse);
  // If the values don't join up, someone else changed it in between.
  return !!earlier && !!now && !!from && earlier.path === now.path && earlier.value === from.value;
}

export function cancelsOut(forward: HistoryPatch, reverse: HistoryPatch): boolean {
  return typedField(forward)?.value === typedField(reverse)?.value;
}
