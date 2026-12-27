import { useEffect, useRef, useState } from 'react';
import { History } from 'lucide-react';
import { useShowStore } from '../store/showStore';
import { colors, fontSize, fontWeight, radius, spacing } from '../lib/theme';

// Every undo step, newest first. Clicking one takes the show to just after it.
export default function HistoryMenu() {
  const history = useShowStore(s => s.history);
  const historyIndex = useShowStore(s => s.historyIndex);
  const jumpToHistory = useShowStore(s => s.jumpToHistory);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    currentRef.current?.scrollIntoView({ block: 'nearest' });
    function onMouseDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function jump(id: string | null) {
    jumpToHistory(id);
    // It stopped to ask about a collaborator's change: get out of the way of the question.
    if (useShowStore.getState().toasts.some(t => t.actions)) setOpen(false);
  }

  const rows = [
    ...history.map((entry, i) => ({
      key: `${entry.id} ${i}`, id: entry.id as string | null, label: entry.label,
      current: i === historyIndex, undone: i > historyIndex, skipped: !!entry.skipped,
    })).reverse(),
    { key: 'start', id: null, label: 'Start', current: historyIndex < 0, undone: false, skipped: false },
  ];

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="btn-icon" onClick={() => setOpen(v => !v)} disabled={history.length === 0} title="History" aria-expanded={open}>
        <History size={17} />
      </button>
      {open && history.length > 0 && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, marginTop: spacing.sm, zIndex: 200, width: 300,
          background: colors.bgCard, border: `1px solid ${colors.borderMed}`, borderRadius: radius.md,
          boxShadow: '0 8px 24px rgba(0,0,0,0.5)', overflow: 'hidden',
        }}>
          <div style={{ padding: `${spacing.sm}px ${spacing.md}px`, borderBottom: `1px solid ${colors.borderSubtle}`, fontSize: fontSize.md, fontWeight: fontWeight.medium, color: colors.text }}>
            Your changes
          </div>
          <div style={{ maxHeight: 360, overflowY: 'auto', padding: `${spacing.xs}px 0` }}>
            {rows.map(row => (
              <button
                key={row.key}
                ref={row.current ? currentRef : undefined}
                onClick={() => jump(row.id)}
                aria-current={row.current ? 'step' : undefined}
                title={row.label}
                style={{
                  display: 'flex', alignItems: 'center', gap: spacing.sm, width: '100%',
                  padding: `6px ${spacing.md}px`, border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: fontSize.md,
                  background: row.current ? 'rgba(124,58,237,0.25)' : 'transparent',
                  color: row.undone && !row.skipped ? colors.textFaint : colors.text,
                }}
                onMouseEnter={e => { if (!row.current) e.currentTarget.style.background = colors.bgCardHover; }}
                onMouseLeave={e => { e.currentTarget.style.background = row.current ? 'rgba(124,58,237,0.25)' : 'transparent'; }}
              >
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</span>
                {(row.skipped || row.current) && (
                  <span style={{ flexShrink: 0, fontSize: fontSize.sm, color: row.current ? colors.accentLight : colors.textMuted }}>
                    {row.skipped ? 'Skipped' : 'Current'}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
