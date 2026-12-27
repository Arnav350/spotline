import type { Song } from './types';

// Songs store only where they start. Everything else (where they end, which formations are in
// them) is worked out here, so every screen agrees without having to be told.

// A formation this close to a song's start counts as starting with it.
const START_TOLERANCE = 0.05;
export const MIN_SONG_LENGTH = 1;
export const MIN_BPM = 30;
export const MAX_BPM = 300;
const FOLDED_WIDTH = 120;
// How close a dragged edge must be to a song's start to stick to it when there are no beats.
const START_MAGNET = 0.15;

// Ties on start time are broken by id, so every screen agrees on the order.
export function compareSongs(a: Song, b: Song): number {
  return a.start_time - b.start_time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export interface SongRange { song: Song; start: number; end: number }

// A song runs until the next one starts, and the last to the end of the show. Songs that start
// at the same moment have no length.
export function songRanges(songs: Song[], showEnd: number): SongRange[] {
  const sorted = [...songs].sort(compareSongs);
  return sorted.map((song, i) => ({
    song,
    start: song.start_time,
    end: Math.max(song.start_time, sorted[i + 1]?.start_time ?? showEnd),
  }));
}

export function songAt(songs: Song[], t: number, tolerance = START_TOLERANCE): Song | undefined {
  let found: Song | undefined;
  for (const s of songs) {
    if (s.start_time <= t + tolerance && (!found || compareSongs(s, found) > 0)) found = s;
  }
  return found;
}

export function bpmAt(songs: Song[], showBpm: number | null | undefined, t: number, tolerance?: number): number | undefined {
  const bpm = songAt(songs, t, tolerance)?.bpm ?? showBpm;
  return bpm && bpm > 0 ? bpm : undefined;
}

export interface BeatRegion { start: number; end: number; bpm: number | undefined }

// Stretches of the show with one steady beat, counted from each stretch's start.
export function beatRegions(songs: Song[], showBpm: number | null | undefined, showEnd: number): BeatRegion[] {
  const ranges = songRanges(songs, showEnd).filter((r, i) => r.end > r.start || i === songs.length - 1);
  const before = ranges.length > 0 ? ranges[0].start : showEnd;
  return [
    ...(before > 0 || ranges.length === 0 ? [{ start: 0, end: before, bpm: bpmAt([], showBpm, 0) }] : []),
    ...ranges.map(r => ({ start: r.start, end: r.end, bpm: bpmAt([r.song], showBpm, r.start) })),
  ];
}

// Where an edge dragged to `t` should land in a show with songs: the nearest beat of the song
// there, or a song's start if that's closer. Never earlier than `min`.
export function snapTime(t: number, songs: Song[], showBpm: number | null | undefined, snapToBeat: boolean, min: number): number {
  const target = Math.max(t, min);
  const region = beatRegions(songs, showBpm, Infinity).findLast(r => r.start <= target)!;
  const nearest = (times: number[]) => times
    .filter(x => x >= min - 1e-6)
    .reduce((best, x) => Math.abs(x - target) < Math.abs(best - target) ? x : best, Infinity);

  if (snapToBeat && region.bpm) {
    const beat = 60 / region.bpm;
    const n = Math.floor((target - region.start) / beat);
    return nearest([region.start + n * beat, Math.min(region.start + (n + 1) * beat, region.end)]);
  }
  const start = nearest(songs.map(s => s.start_time));
  if (Math.abs(start - target) <= START_MAGNET) return start;
  return Math.max(min, Math.round(target * 10) / 10);
}

export interface TimeScale {
  atZoom: (pps: number) => TimeScale;
  timeToX: (t: number) => number;
  xToTime: (x: number) => number;
  // The parts of a stretch of time that aren't folded away.
  visible: (start: number, end: number) => { start: number; end: number }[];
  isFolded: (t: number) => boolean;
  // An edge of the fold that `t` is in, or `t` itself.
  outsideFold: (t: number, edge: 'start' | 'end') => number;
  // When the first fold after `t` begins.
  nextFold: (t: number) => number;
}

// Converts between time and pixels. A folded song takes up one narrow block; with nothing folded
// it's simply leftPad + t * pps.
export function makeTimeScale(ranges: SongRange[], foldedIds: string[], pps: number, leftPad: number): TimeScale {
  const folds = ranges
    .filter(r => r.end > r.start && foldedIds.includes(r.song.id))
    .map(r => ({ start: r.start, end: r.end, width: Math.min(FOLDED_WIDTH, (r.end - r.start) * pps) }));

  function timeToX(t: number) {
    let saved = 0;
    for (const f of folds) {
      if (t <= f.start) break;
      const hidden = Math.min(t, f.end) - f.start;
      saved += hidden * pps - hidden / (f.end - f.start) * f.width;
    }
    return leftPad + t * pps - saved;
  }

  function xToTime(x: number) {
    let saved = 0;
    for (const f of folds) {
      const left = leftPad + f.start * pps - saved;
      if (x <= left) break;
      if (x < left + f.width) return f.start + (x - left) / f.width * (f.end - f.start);
      saved += (f.end - f.start) * pps - f.width;
    }
    return (x - leftPad + saved) / pps;
  }

  function visible(start: number, end: number) {
    const parts: { start: number; end: number }[] = [];
    let from = start;
    for (const f of folds) {
      if (f.end <= from || f.start >= end) continue;
      parts.push({ start: from, end: f.start });
      from = f.end;
    }
    parts.push({ start: from, end });
    // Slivers are just formations that don't line up exactly with the song.
    return folds.length === 0 ? parts : parts.filter(p => p.end - p.start > START_TOLERANCE);
  }

  // Something starting a moment before a song belongs to it.
  const foldAt = (t: number) => folds.find(f => t >= f.start - START_TOLERANCE && t < f.end - START_TOLERANCE);
  return {
    timeToX, xToTime, visible,
    atZoom: newPps => makeTimeScale(ranges, foldedIds, newPps, leftPad),
    isFolded: t => foldAt(t) !== undefined,
    outsideFold: (t, edge) => foldAt(t)?.[edge] ?? t,
    nextFold: t => folds.find(f => f.start > t + START_TOLERANCE)?.start ?? Infinity,
  };
}

// "1:23.50"
export function formatSongTime(t: number): string {
  const hundredths = Math.round(Math.max(0, t) * 100);
  return `${Math.floor(hundredths / 6000)}:${(hundredths % 6000 / 100).toFixed(2).padStart(5, '0')}`;
}

// Reads "1:23.5" or plain seconds.
export function parseSongTime(text: string): number | null {
  const m = text.trim().match(/^(?:(\d+):)?(\d+(?:\.\d*)?|\.\d+)$/);
  if (!m || (m[1] !== undefined && Number(m[2]) >= 60)) return null;
  return Math.round((Number(m[1] ?? 0) * 60 + Number(m[2])) * 100) / 100;
}
