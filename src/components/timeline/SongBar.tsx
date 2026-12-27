import { ChevronDown, ChevronRight } from 'lucide-react';
import type { SongRange } from '../../lib/songs';
import { colors, fontSize, fontWeight, radius, spacing } from '../../lib/theme';
import type { CollaboratorState } from '../../store/showStore';
import { BAR_GAP, BAR_HEIGHT, HANDLE_WIDTH, SONG_ROW_HEIGHT } from './constants';

interface SongBarProps {
  range: SongRange;
  left: number;
  width: number;
  isFolded: boolean;
  isCurrent: boolean;
  bpm: number | undefined;
  // Seconds from the song's start to the nearest formation's, if none starts with it.
  offset: number | null;
  onToggleFold: () => void;
  onSeek: () => void;
  onMoveStart?: (e: React.MouseEvent) => void;
}

export function SongBar({ range, left, width, isFolded, isCurrent, bpm, offset, onToggleFold, onSeek, onMoveStart }: SongBarProps) {
  const { song } = range;
  const Chevron = isFolded ? ChevronRight : ChevronDown;
  return (
    <div
      data-song={song.id}
      onClick={onSeek}
      title={song.name}
      style={{
        position: 'absolute',
        left: left + BAR_GAP / 2,
        top: 3,
        width: Math.max(HANDLE_WIDTH, width - BAR_GAP),
        height: SONG_ROW_HEIGHT - 6,
        background: `${song.color}${isCurrent ? '66' : '33'}`,
        borderLeft: `3px solid ${song.color}`,
        borderRadius: radius.xs,
        boxSizing: 'border-box',
        overflow: 'clip', // unlike hidden, this lets the label below stick
        cursor: 'pointer',
        userSelect: 'none',
      }}
    >
      {/* Stays in view while scrolling through a long song */}
      <div style={{ position: 'sticky', left: spacing.xs, width: 'fit-content', maxWidth: '100%', height: '100%', display: 'flex', alignItems: 'center', gap: spacing.xs, paddingRight: spacing.xs, boxSizing: 'border-box' }}>
        <button
          onClick={e => { e.stopPropagation(); onToggleFold(); }}
          title={isFolded ? 'Unfold song' : 'Fold song'}
          aria-expanded={!isFolded}
          style={{ display: 'flex', padding: spacing.xxs, background: 'none', border: 'none', cursor: 'pointer', color: colors.text, flexShrink: 0 }}
        >
          <Chevron size={12} />
        </button>
        <span style={{ fontSize: fontSize.sm, fontWeight: fontWeight.bold, color: colors.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {song.name}
        </span>
        {bpm && !isFolded && (
          <span style={{ fontSize: fontSize.sm, color: 'rgba(255,255,255,0.7)', whiteSpace: 'nowrap', overflow: 'hidden', flexShrink: 1000 }}>
            {Math.round(bpm * 100) / 100} BPM
          </span>
        )}
        {offset !== null && (
          <span
            title={`No formation starts with this song. The nearest one starts ${Math.abs(offset).toFixed(2)}s ${offset > 0 ? 'after' : 'before'} it.`}
            style={{ fontSize: fontSize.sm, fontWeight: fontWeight.bold, color: colors.dangerLight, whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            {offset > 0 ? '+' : '−'}{Math.abs(offset).toFixed(Math.abs(offset) < 1 ? 2 : 1)}s
          </span>
        )}
      </div>
      {onMoveStart && (
        <div
          onMouseDown={onMoveStart}
          onClick={e => e.stopPropagation()}
          title="Drag to move where this song starts"
          style={{ position: 'absolute', left: -3, top: 0, width: HANDLE_WIDTH + 2, height: '100%', cursor: 'ew-resize' }}
        />
      )}
    </div>
  );
}

interface FoldedSongProps {
  range: SongRange;
  left: number;
  width: number;
  formationCount: number;
  selectedCount: number;
  activeName: string | null;
  collaborators: CollaboratorState[];
  onSeek: () => void;
}

// Stands in for a folded song's formations.
export function FoldedSong({ range, left, width, formationCount, selectedCount, activeName, collaborators, onSeek }: FoldedSongProps) {
  const { song } = range;
  const line = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: fontSize.sm } as const;
  return (
    <div
      onClick={onSeek}
      title={`${song.name} (folded)`}
      style={{
        position: 'absolute',
        left: left + BAR_GAP / 2,
        top: 0,
        width: Math.max(HANDLE_WIDTH, width - BAR_GAP),
        height: BAR_HEIGHT,
        padding: `${spacing.xs}px ${spacing.sm}px`,
        boxSizing: 'border-box',
        background: `${song.color}26`,
        border: `2px solid ${activeName !== null ? colors.textSecondary : selectedCount > 0 ? colors.accent : song.color}`,
        borderRadius: radius.sm,
        cursor: 'pointer',
        userSelect: 'none',
        overflow: 'hidden',
      }}
    >
      <div style={{ ...line, color: colors.text, fontWeight: fontWeight.bold }}>{song.name}</div>
      <div style={{ ...line, color: colors.textSecondary }}>
        {selectedCount > 0 ? `${selectedCount} of ${formationCount} selected` : `${formationCount} formation${formationCount === 1 ? '' : 's'}`}
      </div>
      {activeName !== null && <div style={{ ...line, color: colors.accentLight }}>{activeName}</div>}
      {collaborators.length > 0 && (
        <div style={{ position: 'absolute', top: 5, right: spacing.xs, display: 'flex', gap: spacing.xxs }}>
          {collaborators.slice(0, 3).map(c => (
            <div key={c.user_id} title={c.name} style={{ width: spacing.sm, height: spacing.sm, borderRadius: '50%', background: c.color, boxShadow: `0 0 0 1.5px ${colors.bgCard}` }} />
          ))}
        </div>
      )}
    </div>
  );
}
