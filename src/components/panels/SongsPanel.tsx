import { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Play, Plus, X } from 'lucide-react';
import { useShowStore } from '../../store/showStore';
import { formatSongTime, parseSongTime, songRanges, MAX_BPM, MIN_BPM } from '../../lib/songs';
import type { SongRange } from '../../lib/songs';
import { timelineBridge } from '../../lib/timelineBridge';
import { colors, fontSize, radius, spacing } from '../../lib/theme';
import { PanelHeader } from '../ui/PanelHeader';
import { ColorPicker } from '../ui/ColorPicker';

interface TextFieldProps {
  value: string;
  onCommit: (text: string) => void;
  label: string;
  placeholder?: string;
  disabled: boolean;
}

// Saves on Enter or when clicking away, so each edit is one undo step.
function TextField({ value, onCommit, label, placeholder, disabled }: TextFieldProps) {
  const [draft, setDraft] = useState<string | null>(null); // null when not typing
  const cancelled = useRef(false);
  return (
    <input
      className="panel-input"
      aria-label={label}
      title={label}
      value={draft ?? value}
      placeholder={placeholder}
      disabled={disabled}
      onChange={e => setDraft(e.target.value)}
      onFocus={() => { cancelled.current = false; }}
      onBlur={() => {
        if (draft !== null && draft !== value && !cancelled.current) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') cancelled.current = true;
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
      style={{ minWidth: 0, padding: `${spacing.xs}px 6px` }}
    />
  );
}

function SongRow({ range, isViewer }: { range: SongRange; isViewer: boolean }) {
  const { show, currentSongId, foldedSongIds, updateSong, deleteSong, toggleSongFolded, addToast } = useShowStore();
  const { song } = range;
  const isCurrent = song.id === currentSongId;
  const isFolded = foldedSongIds.includes(song.id);
  const Chevron = isFolded ? ChevronRight : ChevronDown;

  function commitBpm(text: string) {
    const bpm = text.trim() === '' ? null : Number(text);
    if (bpm === null || (bpm >= MIN_BPM && bpm <= MAX_BPM)) updateSong(song.id, { bpm });
    else addToast(`BPM must be between ${MIN_BPM} and ${MAX_BPM}, or blank to use the show's`, 'warning');
  }

  function commitStart(text: string) {
    const start = parseSongTime(text);
    if (start !== null) updateSong(song.id, { start_time: start });
    else addToast('Type a time like 1:23.5, or a number of seconds', 'warning');
  }

  return (
    <div
      aria-current={isCurrent}
      style={{
        display: 'flex', flexDirection: 'column', gap: spacing.xs,
        padding: spacing.sm, borderRadius: radius.sm,
        background: isCurrent ? colors.bgCardHover : colors.bgCard,
        border: `1px solid ${isCurrent ? song.color : colors.border}`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs }}>
        <button className="btn-icon" title={isFolded ? 'Unfold song' : 'Fold song'} aria-expanded={!isFolded} onClick={() => toggleSongFolded(song.id)} style={{ padding: spacing.xxs, flexShrink: 0 }}>
          <Chevron size={12} />
        </button>
        <ColorPicker compact disabled={isViewer} color={song.color} onChange={color => updateSong(song.id, { color })} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <TextField label="Song name" value={song.name} disabled={isViewer} onCommit={name => { if (name.trim()) updateSong(song.id, { name: name.trim() }); }} />
        </div>
        {!isViewer && (
          <button className="btn-icon" title="Delete song (keeps its formations)" onClick={() => deleteSong(song.id)} style={{ padding: spacing.xxs, flexShrink: 0 }}>
            <X size={12} />
          </button>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '24px 1fr 1.2fr', columnGap: spacing.xs, alignItems: 'end' }}>
        <button className="btn-icon" title="Go to this song" onClick={() => timelineBridge.seek(range.start)} style={{ padding: spacing.xs, marginBottom: spacing.xxs }}>
          <Play size={12} />
        </button>
        <div>
          <label className="panel-label">BPM</label>
          <TextField label="BPM (blank uses the show's)" value={song.bpm === null ? '' : String(song.bpm)} placeholder={show?.bpm ? String(show.bpm) : 'None'} disabled={isViewer} onCommit={commitBpm} />
        </div>
        <div>
          <label className="panel-label">Start</label>
          <TextField label="Start time" value={formatSongTime(song.start_time)} disabled={isViewer} onCommit={commitStart} />
        </div>
      </div>
      <div style={{ fontSize: fontSize.sm, color: colors.textFaint, paddingLeft: 28 }}>
        {formatSongTime(range.end - range.start)} long
      </div>
    </div>
  );
}

export function SongsPanel({ onClose }: { onClose: () => void }) {
  const { songs, songsAvailable, trackLength, currentUserRole, addSongAt, foldAllSongs, unfoldAllSongs } = useShowStore();
  const isViewer = currentUserRole === 'viewer';
  const link = { fontSize: fontSize.sm, padding: `${spacing.xs}px ${spacing.sm}px`, flex: 1, border: `1px solid ${colors.borderSubtle}` };

  return (
    <div>
      <PanelHeader title="Songs" onClose={onClose} />
      <div style={{ padding: spacing.md, display: 'flex', flexDirection: 'column', gap: spacing.sm }}>
        {!songsAvailable && (
          <div style={{ fontSize: fontSize.md, color: colors.dangerLight, lineHeight: 1.5 }}>
            Songs aren't available right now. The rest of the show works as usual.
          </div>
        )}
        {songsAvailable && !isViewer && (
          <button
            className="btn-ghost"
            onClick={() => addSongAt(timelineBridge.getTime())}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, width: '100%', fontSize: fontSize.md, border: `1px solid ${colors.bgCardHover}`, color: colors.accentLight }}
          >
            <Plus size={12} /> Add song at playhead
          </button>
        )}
        {songs.length === 0 ? songsAvailable && (
          <div style={{ fontSize: fontSize.md, color: colors.textGhost, lineHeight: 1.5 }}>
            No songs yet.{!isViewer && ' Move the playhead to where a song starts, then add it. Each song can have its own BPM, and its formations can be folded away.'}
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: spacing.xs }}>
              <button className="btn-ghost" style={link} onClick={foldAllSongs}>Fold all</button>
              <button className="btn-ghost" style={link} onClick={unfoldAllSongs}>Unfold all</button>
            </div>
            {songRanges(songs, trackLength).map(range => <SongRow key={range.song.id} range={range} isViewer={isViewer} />)}
          </>
        )}
      </div>
    </div>
  );
}
