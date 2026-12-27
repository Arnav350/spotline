import { useEffect, useRef } from 'react';
import { colors, fontSize, fontWeight, radius, spacing } from '../../lib/theme';

export interface Confirmation {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

// Asks before something that can't be undone. Escape, Cancel or clicking outside backs out.
export function ConfirmDialog({ title, message, confirmLabel, onConfirm, onClose }: Confirmation & { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-message"
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        margin: 'auto', padding: 0, width: 400, maxWidth: 'calc(100vw - 32px)',
        background: colors.bgPanel, color: colors.text, border: `1px solid ${colors.borderMed}`,
        borderRadius: radius.lg, boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
      }}
    >
      <div style={{ padding: spacing.xl }}>
        <div id="confirm-title" style={{ fontSize: fontSize.xl, fontWeight: fontWeight.bold, overflowWrap: 'anywhere' }}>{title}</div>
        <div id="confirm-message" style={{ marginTop: spacing.sm, fontSize: fontSize.lg, lineHeight: 1.5, color: colors.textSecondary }}>{message}</div>
        <div style={{ marginTop: spacing.xl, display: 'flex', justifyContent: 'flex-end', gap: spacing.sm }}>
          {/* First, so it has the focus: Enter alone never deletes anything. */}
          <button className="btn-ghost" onClick={onClose} style={{ padding: '7px 14px', border: `1px solid ${colors.borderStrong}`, color: colors.text }}>Cancel</button>
          <button className="btn-danger" onClick={() => { onClose(); onConfirm(); }}>{confirmLabel}</button>
        </div>
      </div>
    </dialog>
  );
}
