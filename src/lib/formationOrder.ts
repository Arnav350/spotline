// Formations and audio segments are both ordered lists.
export type Ordered = { id: string; order_index: number };

// Ties on order_index happen when two collaborators add a formation at the same moment.
// Breaking them by id makes every client (and every reload) agree on the same order.
export function compareFormations(a: Ordered, b: Ordered): number {
  return a.order_index - b.order_index || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// Renumbers order_index to match array position — except a starting formation (see
// addStartFormation), pinned at order_index -1 and never renumbered, no matter how the
// rest shift around it. Centralized here since duplicate/delete/add-after/reorder all
// otherwise blindly reindex every formation by position.
export function reindexFormations<T extends Ordered>(formations: T[]): T[] {
  let next = 0;
  return formations.map(f => f.order_index === -1 ? f : { ...f, order_index: next++ });
}
