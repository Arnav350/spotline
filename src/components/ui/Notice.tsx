import type { ReactNode } from 'react';
import { colors, fontSize, fontWeight, radius } from '../../lib/theme';

// A large notice over the canvas, for things that shouldn't be missed.
export function Notice({ message, danger, children }: { message: string; danger?: boolean; children: ReactNode }) {
  return (
    <div
      style={{
        background: colors.bgCard, border: `2px solid ${danger ? colors.danger : colors.accentLight}`,
        borderRadius: radius.lg, padding: '14px 16px', maxWidth: 640,
        fontSize: fontSize.lg, fontWeight: fontWeight.medium, color: colors.text,
        boxShadow: `0 12px 40px rgba(0,0,0,0.7), 0 0 24px ${danger ? 'rgba(239,68,68,0.4)' : 'rgba(124,58,237,0.45)'}`,
        display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12,
        animation: 'noticeDrop 0.25s ease-out',
        pointerEvents: 'auto',
      }}
    >
      <span style={{ flex: '1 1 260px' }}>{message}</span>
      {children}
    </div>
  );
}
