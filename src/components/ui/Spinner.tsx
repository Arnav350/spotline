import type { ReactNode } from 'react';
import { colors, fontSize } from '../../lib/theme';

export function Spinner({ size = 14, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block', flexShrink: 0, boxSizing: 'border-box', width: size, height: size, borderRadius: '50%',
        border: `${size > 20 ? 3 : 2}px solid ${size > 20 ? colors.border : 'transparent'}`, borderTopColor: color,
        ...(size <= 20 && { borderRightColor: color }),
        animation: 'spin 0.8s linear infinite',
      }}
    />
  );
}

// Fills the window, for when there's nothing else to show yet (or at all).
export function FullScreenMessage({ loading, message, children }: { loading?: boolean; message?: string; children?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', background: colors.bg }}>
      <div role="status" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: 16, textAlign: 'center' }}>
        {loading && <Spinner size={32} color={colors.accent} />}
        {message && <span style={{ color: loading ? colors.textFaint : colors.textSecondary, fontSize: fontSize.md }}>{message}</span>}
        {children && <div style={{ display: 'flex', gap: 8 }}>{children}</div>}
      </div>
    </div>
  );
}
