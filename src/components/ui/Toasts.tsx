import { useShowStore } from '../../store/showStore';
import { colors, fontSize, radius } from '../../lib/theme';

// Small messages in the corner. Ones that need an answer are shown as a Notice instead.
export function Toasts() {
  const { toasts, removeToast } = useShowStore();
  return (
    <div role="status" style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 999, display: 'flex', flexDirection: 'column', gap: 8, pointerEvents: 'none' }}>
      {toasts.filter(t => !t.actions).map(toast => (
        <div
          key={toast.id}
          style={{
            background: colors.bgCard, border: `1px solid ${colors.borderMed}`,
            borderRadius: radius.md, padding: '8px 14px', maxWidth: 420,
            fontSize: fontSize.sm, color: colors.text,
            boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
            display: 'flex', alignItems: 'center', gap: 8,
            animation: 'slideInRight 0.2s ease',
            pointerEvents: 'auto',
          }}
        >
          <div style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: toast.type === 'error' ? colors.danger : toast.type === 'warning' ? colors.dangerLight : toast.type === 'success' ? colors.success : colors.accent }} />
          {toast.message}
          <button
            aria-label="Close"
            onClick={() => removeToast(toast.id)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: colors.textFaint, padding: 0, marginLeft: 4, lineHeight: 1 }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
