import { useState, useEffect, useRef, useCallback } from 'react';
import { useShowStore } from '../../store/showStore';
import { ViewOnly } from '../ui/ViewOnly';
import { colors, fontSize, radius, spacing } from '../../lib/theme';
import { PanelHeader } from '../ui/PanelHeader';
import { DEFAULT_MAX_TRANSITION_SPEED } from '../../lib/formationMetrics';

interface StagePanelProps {
  onClose: () => void;
}

interface NumericInputProps {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  isFloat?: boolean;
}

function NumericInput({ value, onChange, min, max, step = 1, isFloat = false }: NumericInputProps) {
  const [localValue, setLocalValue] = useState(String(value));
  const [upHovered, setUpHovered] = useState(false);
  const [downHovered, setDownHovered] = useState(false);
  const isFocused = useRef(false);

  useEffect(() => {
    if (!isFocused.current) setLocalValue(String(value));
  }, [value]);

  const parse = (s: string) => isFloat ? parseFloat(s) : parseInt(s, 10);

  function clamp(n: number) {
    return Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n));
  }

  function commit(s: string) {
    const n = parse(s);
    if (!isNaN(n)) {
      const clamped = clamp(n);
      onChange(clamped);
      setLocalValue(String(clamped));
    } else {
      setLocalValue(String(value));
    }
  }

  function increment(delta: number) {
    const current = parse(localValue);
    const base = isNaN(current) ? value : current;
    const next = clamp(base + delta);
    onChange(next);
    setLocalValue(String(next));
  }

  const arrowBase: React.CSSProperties = {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    padding: 0,
    lineHeight: 1,
    color: colors.textFaint,
    fontSize: fontSize.xs,
  };

  return (
    <div style={{ position: 'relative', display: 'flex' }}>
      <input
        type="number"
        className="panel-input no-spinner"
        value={localValue}
        min={min}
        max={max}
        style={{ paddingRight: 22 }}
        onChange={e => {
          setLocalValue(e.target.value);
          const n = parse(e.target.value);
          if (!isNaN(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) {
            onChange(n);
          }
        }}
        onFocus={() => { isFocused.current = true; }}
        onBlur={e => { isFocused.current = false; commit(e.target.value); }}
      />
      <div style={{
        position: 'absolute',
        right: 0,
        top: 0,
        bottom: 0,
        width: 20,
        display: 'flex',
        flexDirection: 'column',
      }}>
        <button
          tabIndex={-1}
          onMouseDown={e => { e.preventDefault(); increment(step); }}
          onMouseEnter={() => setUpHovered(true)}
          onMouseLeave={() => setUpHovered(false)}
          style={{ ...arrowBase, color: upHovered ? colors.textSecondary : colors.textFaint }}
        >
          ▲
        </button>
        <button
          tabIndex={-1}
          onMouseDown={e => { e.preventDefault(); increment(-step); }}
          onMouseEnter={() => setDownHovered(true)}
          onMouseLeave={() => setDownHovered(false)}
          style={{ ...arrowBase, color: downHovered ? colors.textSecondary : colors.textFaint }}
        >
          ▼
        </button>
      </div>
    </div>
  );
}

const UNIT_OPTIONS = [
  { value: 'ft', label: 'Feet (ft)' },
  { value: 'm', label: 'Meters (m)' },
  { value: 'yd', label: 'Yards (yd)' },
  { value: 'units', label: 'Units' },
];

function UnitSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = UNIT_OPTIONS.find(o => o.value === value)?.label ?? value;

  useEffect(() => {
    if (!open) return;
    function onDocDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const select = useCallback((v: string) => { onChange(v); setOpen(false); }, [onChange]);

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className="panel-input"
        onClick={() => setOpen(o => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          cursor: 'pointer', textAlign: 'left',
        }}
      >
        <span>{current}</span>
        <span style={{ color: colors.textFaint, fontSize: fontSize.xs, lineHeight: 1, marginLeft: spacing.xs }}>▼</span>
      </button>

      {/* Always opens below the trigger — never overlaps the input itself */}
      {open && (
        <div style={{
          position: 'absolute',
          top: '100%',
          left: 0,
          right: 0,
          marginTop: spacing.xs,
          zIndex: 50,
          background: colors.bgCard,
          border: `1px solid ${colors.borderMed}`,
          borderRadius: radius.sm,
          boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          overflow: 'hidden',
        }}>
          {UNIT_OPTIONS.map(o => (
            <button
              key={o.value}
              type="button"
              onClick={() => select(o.value)}
              style={{
                display: 'block', width: '100%', textAlign: 'left',
                padding: `${spacing.sm}px ${spacing.sm}px`,
                background: o.value === value ? colors.bgCardHover : 'transparent',
                border: 'none', cursor: 'pointer',
                fontSize: fontSize.md, color: o.value === value ? colors.text : colors.textSecondary,
              }}
              onMouseEnter={e => { e.currentTarget.style.background = colors.bgCardHover; }}
              onMouseLeave={e => { e.currentTarget.style.background = o.value === value ? colors.bgCardHover : 'transparent'; }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function StagePanel({ onClose }: StagePanelProps) {
  const { show, songs, updateStageConfig, updateShowBpm } = useShowStore();
  const config = show?.stage_config ?? {
    width: 60, height: 40,
    divisionsX: 5, divisionsY: 5,
    subdivisionsX: 2, subdivisionsY: 2,
    unit: 'ft',
    snapToGrid: false,
  };

  return (
    <div>
      <PanelHeader title="Stage" onClose={onClose} />
      <ViewOnly>
      <div style={{ padding: spacing.md, display: 'flex', flexDirection: 'column', gap: spacing.md }}>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: spacing.sm }}>
          <div>
            <label className="panel-label">Width</label>
            <NumericInput
              value={config.width}
              onChange={v => updateStageConfig({ width: v })}
              min={10} max={500} step={1} isFloat
            />
          </div>
          <div>
            <label className="panel-label">Height</label>
            <NumericInput
              value={config.height}
              onChange={v => updateStageConfig({ height: v })}
              min={10} max={500} step={1} isFloat
            />
          </div>
        </div>

        <div>
          <label className="panel-label">Unit</label>
          <UnitSelect value={config.unit} onChange={v => updateStageConfig({ unit: v })} />
        </div>

        <div>
          <label className="panel-label">Max Transition Speed ({config.unit}/s)</label>
          <NumericInput
            value={config.maxTransitionSpeed ?? DEFAULT_MAX_TRANSITION_SPEED}
            onChange={v => updateStageConfig({ maxTransitionSpeed: v })}
            min={1} max={100} step={0.5} isFloat
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: spacing.sm }}>
          <div>
            <label className="panel-label">Divs Width</label>
            <NumericInput
              value={config.divisionsX}
              onChange={v => updateStageConfig({ divisionsX: v })}
              min={1} max={20}
            />
          </div>
          <div>
            <label className="panel-label">Divs Height</label>
            <NumericInput
              value={config.divisionsY}
              onChange={v => updateStageConfig({ divisionsY: v })}
              min={1} max={20}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: spacing.sm }}>
          <div>
            <label className="panel-label">Subs Width</label>
            <NumericInput
              value={config.subdivisionsX}
              onChange={v => updateStageConfig({ subdivisionsX: v })}
              min={1} max={20}
            />
          </div>
          <div>
            <label className="panel-label">Subs Height</label>
            <NumericInput
              value={config.subdivisionsY}
              onChange={v => updateStageConfig({ subdivisionsY: v })}
              min={1} max={20}
            />
          </div>
        </div>

        <div>
          <label className="panel-label">{songs.length > 0 ? 'Default BPM' : 'BPM'}</label>
          <NumericInput
            value={show?.bpm ?? 0}
            onChange={v => updateShowBpm(v <= 0 ? undefined : v)}
            min={0} max={300} step={1} isFloat
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label className="panel-label" style={{ marginBottom: 0 }}>Snap to Grid</label>
          <button
            onClick={() => updateStageConfig({ snapToGrid: !config.snapToGrid })}
            style={{
              width: 36,
              height: 20,
              borderRadius: radius.xl,
              border: 'none',
              cursor: 'pointer',
              transition: 'background 0.2s',
              flexShrink: 0,
              background: config.snapToGrid ? colors.accent : colors.borderMed,
              position: 'relative',
            }}
          >
            <div style={{
              position: 'absolute',
              top: 3,
              left: config.snapToGrid ? 18 : 3,
              width: 14,
              height: 14,
              borderRadius: '50%',
              background: 'white',
              transition: 'left 0.2s',
            }} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label className="panel-label" style={{ marginBottom: 0 }}>Snap to Beat</label>
          <button
            onClick={() => updateStageConfig({ snapToBeat: !(config.snapToBeat ?? true) })}
            style={{
              width: 36,
              height: 20,
              borderRadius: radius.xl,
              border: 'none',
              cursor: 'pointer',
              transition: 'background 0.2s',
              flexShrink: 0,
              background: (config.snapToBeat ?? true) ? colors.accent : colors.borderMed,
              position: 'relative',
            }}
          >
            <div style={{
              position: 'absolute',
              top: 3,
              left: (config.snapToBeat ?? true) ? 18 : 3,
              width: 14,
              height: 14,
              borderRadius: '50%',
              background: 'white',
              transition: 'left 0.2s',
            }} />
          </button>
        </div>

      </div>
      </ViewOnly>
    </div>
  );
}
