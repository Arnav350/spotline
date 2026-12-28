import { useState, useEffect, useRef } from 'react';
import { Trash2, Shuffle, Copy } from 'lucide-react';
import { useIsViewer, useShowStore } from '../../store/showStore';
import { ViewOnly } from '../ui/ViewOnly';
import type { TransitionEasing } from '../../lib/types';
import { colors, fontSize, fontWeight, radius, spacing } from '../../lib/theme';
import { PanelHeader } from '../ui/PanelHeader';
import { ColorPicker } from '../ui/ColorPicker';
import { SegmentedControl } from '../ui/SegmentedControl';
import { ArrangeTools } from '../ui/ArrangeTools';
import { SwapTools } from '../ui/SwapTools';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { FormationMetrics } from './FormationMetrics';
import type { Shape } from '../../lib/types';
import { compareFormations } from '../../lib/formationOrder';

function NumericInput({ value, onChange, min, max, step = 0.5 }: { value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number }) {
  const [local, setLocal] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setLocal(String(value)); }, [value]);
  function commit(s: string) {
    const n = parseFloat(s);
    if (!isNaN(n)) {
      const clamped = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n));
      onChange(clamped);
      setLocal(String(clamped));
    } else {
      setLocal(String(value));
    }
  }
  return (
    <input
      type="number"
      className="panel-input"
      value={local}
      min={min}
      max={max}
      step={step}
      onChange={e => {
        setLocal(e.target.value);
        const n = parseFloat(e.target.value);
        if (!isNaN(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) onChange(n);
      }}
      onFocus={() => { focused.current = true; }}
      onBlur={e => { focused.current = false; commit(e.target.value); }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}

const SHAPES: { value: Shape; label: string }[] = [
  { value: 'circle', label: '● Circle' },
  { value: 'square', label: '■ Square' },
  { value: 'triangle', label: '▲ Triangle' },
  { value: 'star', label: '★ Star' },
];

const EASING_OPTIONS: { value: TransitionEasing; label: string; title: string }[] = [
  { value: 'linear', label: '—', title: 'Linear' },
  { value: 'ease', label: '◡', title: 'Ease' },
  { value: 'ease-in', label: '╱', title: 'Ease In' },
  { value: 'ease-out', label: '╲', title: 'Ease Out' },
];

const deleteButtonStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: spacing.sm,
  fontSize: fontSize.md,
  color: colors.danger,
  background: 'transparent',
  border: 'none',
  padding: `${spacing.sm}px 0`,
  cursor: 'pointer',
  borderRadius: radius.sm,
  width: '100%',
} as const;

function PerformerEditor() {
  const isViewer = useIsViewer();
  const {
    selectedItem, performers, performerGroups,
    updatePerformer, deletePerformer, setSelectedItem, assignPerformerToGroup,
  } = useShowStore();

  if (selectedItem?.type !== 'performer') return null;
  const performer = performers.find(p => p.id === selectedItem.id);
  if (!performer) return null;

  return (
    <ViewOnly>
    <div style={{ borderBottom: `1px solid ${colors.border}` }}>
      <PanelHeader title="Performer" />
      <div style={{ padding: spacing.md, display: 'flex', flexDirection: 'column', gap: spacing.md }}>
        <div>
          <label className="panel-label">Name</label>
          <input
            className="panel-input"
            value={performer.name}
            onChange={e => updatePerformer(performer.id, { name: e.target.value })}
          />
        </div>
        <div>
          <label className="panel-label">Color</label>
          <ColorPicker color={performer.color} onChange={c => updatePerformer(performer.id, { color: c })} />
        </div>
        <div>
          <label className="panel-label">Shape</label>
          <select
            className="panel-input"
            value={performer.shape}
            onChange={e => updatePerformer(performer.id, { shape: e.target.value as Shape })}
          >
            {SHAPES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        {performerGroups.length > 0 && (
          <div>
            <label className="panel-label">Group</label>
            <select
              className="panel-input"
              value={performer.group_id || ''}
              onChange={e => assignPerformerToGroup(performer.id, e.target.value || null)}
            >
              <option value="">No group</option>
              {performerGroups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </div>
        )}
        {!isViewer && <button
          style={deleteButtonStyle}
          onMouseEnter={e => (e.currentTarget.style.background = colors.dangerBg)}
          onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          onClick={() => { deletePerformer(performer.id); setSelectedItem(null); }}
        >
          <Trash2 size={12} />
          Delete Performer
        </button>}
      </div>
    </div>
    </ViewOnly>
  );
}

function PropEditor() {
  const isViewer = useIsViewer();
  const { selectedItemIds, props, updateProp, deleteProp, setSelectedItemIds } = useShowStore();
  if (selectedItemIds.length !== 1 || !props.some(p => p.id === selectedItemIds[0])) return null;
  const prop = props.find(p => p.id === selectedItemIds[0]);
  if (!prop) return null;

  return (
    <ViewOnly>
    <div style={{ borderBottom: `1px solid ${colors.border}` }}>
      <PanelHeader title="Prop" />
      <div style={{ padding: spacing.md, display: 'flex', flexDirection: 'column', gap: spacing.md }}>
        <div>
          <label className="panel-label">Name</label>
          <input className="panel-input" value={prop.name} onChange={e => updateProp(prop.id, { name: e.target.value })} />
        </div>
        <div>
          <label className="panel-label">Color</label>
          <ColorPicker color={prop.color} onChange={c => updateProp(prop.id, { color: c })} />
        </div>
        <div>
          <label className="panel-label">Shape</label>
          <select className="panel-input" value={prop.shape} onChange={e => updateProp(prop.id, { shape: e.target.value as Shape })}>
            {SHAPES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        <div style={{ display: 'flex', gap: spacing.sm }}>
          <div style={{ flex: 1 }}>
            <label className="panel-label">Width</label>
            <NumericInput value={prop.width ?? prop.size ?? 2} min={0.5} step={0.5} onChange={v => updateProp(prop.id, { width: v })} />
          </div>
          <div style={{ flex: 1 }}>
            <label className="panel-label">Depth</label>
            <NumericInput value={prop.depth ?? prop.size ?? 2} min={0.5} step={0.5} onChange={v => updateProp(prop.id, { depth: v })} />
          </div>
        </div>
        {!isViewer && <button
          style={deleteButtonStyle}
          onMouseEnter={e => (e.currentTarget.style.background = colors.dangerBg)}
          onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          onClick={() => { deleteProp(prop.id); setSelectedItemIds([]); }}
        >
          <Trash2 size={12} />
          Delete Prop
        </button>}
      </div>
    </div>
    </ViewOnly>
  );
}

interface FormationPanelProps {
  onClose: () => void;
}

export function FormationPanel({ onClose }: FormationPanelProps) {
  const isViewer = useIsViewer();
  const {
    formations, activeFormationId, updateFormation, deleteFormation, duplicateFormation,
    setActiveFormation, selectedItem, optimizeFormationTransition,
    selectedFormationIds, deleteFormations,
  } = useShowStore();

  const formation = formations.find(f => f.id === activeFormationId);
  const easing: TransitionEasing = formation?.transition_easing ?? 'ease';
  const isMultiSelecting = selectedFormationIds.length > 1;

  const sortedFormations = [...formations].sort(compareFormations);
  const activeIdx = sortedFormations.findIndex(f => f.id === activeFormationId);
  const prevFormation = activeIdx > 0 ? sortedFormations[activeIdx - 1] : null;

  function handleOptimize() {
    if (!prevFormation || !activeFormationId) return;
    optimizeFormationTransition(prevFormation.id, activeFormationId);
  }

  function handleDelete() {
    if (isMultiSelecting) { deleteFormations(selectedFormationIds); return; }
    if (!formation) return;
    const idx = formations.findIndex(f => f.id === formation.id);
    deleteFormation(formation.id);
    const next = formations[idx + 1] ?? formations[idx - 1];
    if (next) setActiveFormation(next.id);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {selectedItem?.type === 'performer' && <PerformerEditor />}
      <PropEditor />

      <PanelHeader title="Formation" onClose={onClose} />

      {formation ? (
        <>
          {/* Formation metadata fields */}
          <ViewOnly>
          <div style={{ padding: spacing.md, display: 'flex', flexDirection: 'column', gap: spacing.md }}>
            <div>
              <label className="panel-label">Name</label>
              <input
                className="panel-input"
                value={formation.name}
                onChange={e => updateFormation(formation.id, { name: e.target.value })}
              />
            </div>
            <div>
              <label className="panel-label">Notes</label>
              <textarea
                className="panel-input"
                value={formation.notes || ''}
                onChange={e => updateFormation(formation.id, { notes: e.target.value })}
                placeholder="Add notes…"
                rows={3}
                style={{ resize: 'vertical', lineHeight: 1.5, fontFamily: 'inherit' }}
              />
            </div>
          </div>
          </ViewOnly>

          <CollapsibleSection title="Transition Easing" persistKey="formation-transition-easing">
            <div style={{ padding: `0 ${spacing.md}px` }}>
              <ViewOnly>
              <SegmentedControl
                options={EASING_OPTIONS}
                value={easing}
                onChange={v => updateFormation(formation.id, { transition_easing: v as TransitionEasing })}
              />
              </ViewOnly>
              <div style={{ fontSize: fontSize.sm, color: colors.textFaint, marginTop: spacing.xs, fontWeight: fontWeight.medium }}>
                {EASING_OPTIONS.find(o => o.value === easing)?.title}
              </div>
            </div>
          </CollapsibleSection>

          {!isViewer && <>
          <CollapsibleSection title="Shape / Transform" persistKey="formation-shape-transform">
            <ArrangeTools />
          </CollapsibleSection>

          <CollapsibleSection title="Swap Dancers" persistKey="formation-swap-dancers">
            <SwapTools />
          </CollapsibleSection>
          </>}

          <FormationMetrics />

          {/* Action buttons */}
          {!isViewer && <div style={{ padding: `${spacing.sm}px ${spacing.md}px ${spacing.md}px`, display: 'flex', flexDirection: 'column', gap: spacing.sm }}>
            <button
              disabled={!prevFormation}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: spacing.sm,
                fontSize: fontSize.md,
                color: prevFormation ? colors.textSecondary : colors.textGhost,
                background: 'transparent',
                border: 'none',
                padding: `${spacing.sm}px 0`,
                cursor: prevFormation ? 'pointer' : 'default',
                borderRadius: radius.sm,
                width: '100%',
                transition: 'color 0.15s, background 0.15s',
              }}
              onMouseEnter={e => {
                if (!prevFormation) return;
                e.currentTarget.style.color = colors.accentLight;
                e.currentTarget.style.background = colors.bgCard;
              }}
              onMouseLeave={e => {
                if (!prevFormation) return;
                e.currentTarget.style.color = colors.textSecondary;
                e.currentTarget.style.background = 'transparent';
              }}
              onClick={handleOptimize}
              title={prevFormation ? `Minimize travel distance from "${prevFormation.name}"` : 'No previous formation to transition from'}
            >
              <Shuffle size={12} />
              Optimize Transition
            </button>
            <button
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                gap: spacing.sm, fontSize: fontSize.md, color: colors.textSecondary,
                background: 'transparent', border: 'none',
                padding: `${spacing.sm}px 0`, cursor: 'pointer', borderRadius: radius.sm, width: '100%',
                transition: 'color 0.15s, background 0.15s',
              }}
              onMouseEnter={e => { e.currentTarget.style.color = colors.accentLight; e.currentTarget.style.background = colors.bgCard; }}
              onMouseLeave={e => { e.currentTarget.style.color = colors.textSecondary; e.currentTarget.style.background = 'transparent'; }}
              onClick={() => duplicateFormation(formation.id)}
            >
              <Copy size={12} />
              Duplicate Formation
            </button>
            <button
              style={deleteButtonStyle}
              onMouseEnter={e => (e.currentTarget.style.background = colors.dangerBg)}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              onClick={handleDelete}
            >
              <Trash2 size={12} />
              {isMultiSelecting ? `Delete ${selectedFormationIds.length} Selected Formations` : 'Delete Formation'}
            </button>
          </div>}
        </>
      ) : (
        <div style={{ padding: `${spacing.md}px ${spacing.md}px`, fontSize: fontSize.md, color: colors.textFaint }}>
          No formation selected
        </div>
      )}
    </div>
  );
}
