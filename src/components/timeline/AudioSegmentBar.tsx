import { useState } from 'react';
import type { AudioSegment } from '../../lib/types';
import { useShowStore } from '../../store/showStore';
import { colors, fontSize, fontWeight, radius, spacing } from '../../lib/theme';
import { HANDLE_WIDTH, SEGMENT_ROW_HEIGHT, BAR_GAP } from './constants';
import { GripVertical } from 'lucide-react';

interface AudioSegmentBarProps {
  segment: AudioSegment;
  index: number;
  // Where the visible part begins and ends, in pixels.
  left: number;
  right: number;
  isSelected: boolean;
  isEditable: boolean;
  isBeingDragged?: boolean;
  bpm?: number;
  // Left out when a folded song hides part of the segment.
  onResizeStart?: (e: React.MouseEvent, segmentId: string, startX: number, startDur: number) => void;
  onReorderStart?: (e: React.MouseEvent, segmentId: string, origIndex: number) => void;
}

export function AudioSegmentBar({ segment, index, left: barLeft, right, isSelected, isEditable, isBeingDragged, bpm, onResizeStart, onReorderStart }: AudioSegmentBarProps) {
  const { setSelectedAudioSegment } = useShowStore();
  const [hovered, setHovered] = useState(false);

  const gap = index === 0 ? 0 : BAR_GAP;
  const left = barLeft + gap;
  const width = Math.max(HANDLE_WIDTH + 20, right - left);

  const durationLabel = bpm && bpm > 0
    ? `${Math.round(segment.duration * bpm / 60)}ct`
    : `${segment.duration.toFixed(1)}s`;

  return (
    <div
      style={{
        position: 'absolute',
        left,
        top: 3,
        width,
        height: SEGMENT_ROW_HEIGHT - 16,
        background: segment.color,
        border: isSelected ? `2px solid ${colors.text}` : '2px solid transparent',
        borderRadius: radius.sm,
        boxSizing: 'border-box',
        userSelect: 'none',
        display: 'flex',
        alignItems: 'center',
        overflow: 'hidden',
        cursor: isEditable ? 'pointer' : 'default',
        opacity: isBeingDragged ? 0.4 : 1,
      }}
      onMouseDown={e => e.stopPropagation()}
      onClick={() => isEditable && setSelectedAudioSegment(segment.id)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Grip handle — reorder */}
      {isEditable && onReorderStart && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: 14,
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'grab',
            zIndex: 1,
            color: hovered ? 'rgba(255,255,255,0.7)' : 'transparent',
          }}
          onMouseDown={e => {
            e.preventDefault();
            e.stopPropagation();
            onReorderStart(e, segment.id, index);
          }}
        >
          <GripVertical size={10} />
        </div>
      )}

      {/* Name + duration */}
      <div style={{ flex: 1, minWidth: 0, paddingLeft: isEditable && onReorderStart ? 14 : spacing.sm, paddingRight: isEditable ? HANDLE_WIDTH + spacing.xs : spacing.xs, display: 'flex', alignItems: 'center', gap: spacing.xs }}>
        <span style={{
          fontSize: fontSize.sm,
          color: colors.text,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontWeight: fontWeight.medium,
        }}>
          {segment.name}
        </span>
        <span style={{ fontSize: fontSize.sm, color: 'rgba(255,255,255,0.7)', whiteSpace: 'nowrap', flexShrink: 0 }}>
          {durationLabel}
        </span>
      </div>

      {/* Right resize handle — only in editable mode */}
      {isEditable && onResizeStart && (
        <div
          style={{
            position: 'absolute',
            right: 0,
            top: 0,
            width: HANDLE_WIDTH + 4,
            height: '100%',
            cursor: 'ew-resize',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onMouseDown={e => {
            e.preventDefault();
            e.stopPropagation();
            onResizeStart(e, segment.id, e.clientX, segment.duration);
          }}
        >
          <div style={{
            width: 2,
            height: 12,
            background: hovered ? colors.text : 'rgba(255,255,255,0.5)',
            borderRadius: radius.xs,
          }} />
        </div>
      )}
    </div>
  );
}
