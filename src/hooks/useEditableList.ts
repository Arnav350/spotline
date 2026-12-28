import { useState } from 'react';

// A list whose edits show right away, while they're still being saved. One that fails to save
// goes back to how it was, and `edit` throws.
export function useEditableList<T extends { id: string }>() {
  const [saved, setSaved] = useState<T[]>([]);
  const [saving, setSaving] = useState<{ id: string; changes: Partial<T> }[]>([]);

  const apply = (items: T[], { id, changes }: { id: string; changes: Partial<T> }) =>
    items.map(item => item.id === id ? { ...item, ...changes } : item);

  async function edit(id: string, changes: Partial<T>, save: () => Promise<void>) {
    const entry = { id, changes };
    setSaving(prev => [...prev, entry]);
    try {
      await save();
      setSaved(prev => apply(prev, entry));
    } finally {
      setSaving(prev => prev.filter(e => e !== entry));
    }
  }

  return { items: saving.reduce(apply, saved), setItems: setSaved, edit };
}
