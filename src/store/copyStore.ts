import { create } from 'zustand';

export interface ShowCopy {
  id: string; // of the new show
  title: string;
  folder_id: string | null;
  done: boolean;
}

// Shows being duplicated. Kept outside the dashboard, so a half-finished copy is still marked as
// one if you open another show and come back.
export const useCopyStore = create<{ copies: ShowCopy[]; finished: number }>(() => ({ copies: [], finished: 0 }));

export const startCopy = (copy: Omit<ShowCopy, 'done'>) =>
  useCopyStore.setState(s => ({ copies: [{ ...copy, done: false }, ...s.copies] }));

// Its placeholder stays until the dashboard has loaded the real thing.
export const finishCopy = (id: string) =>
  useCopyStore.setState(s => ({ copies: s.copies.map(c => c.id === id ? { ...c, done: true } : c), finished: s.finished + 1 }));

export const removeCopies = (ids: string[]) =>
  useCopyStore.setState(s => ({ copies: s.copies.filter(c => !ids.includes(c.id)) }));
