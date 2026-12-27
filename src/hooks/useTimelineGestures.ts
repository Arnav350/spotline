import { useState, useRef, useEffect, useCallback } from 'react';
import type React from 'react';
import { useShowStore } from '../store/showStore';
import type { DragState } from '../components/timeline/FormationBar';
import { MIN_SONG_LENGTH, snapTime } from '../lib/songs';
import type { TimeScale } from '../lib/songs';
import { BASE_PPS, MIN_DURATION } from '../components/timeline/constants';

interface ReorderDrag {
  formationId: string;
  origIndex: number;
}

interface SegReorderDrag {
  segmentId: string;
  origIndex: number;
}

export function useTimelineGestures(
  scrollRef: React.RefObject<HTMLDivElement | null>,
  seekToTime: (t: number) => void,
  onLoopChange: (range: { start: number; end: number } | null) => void,
  // Every pixel<->time conversion below goes through this, so it always agrees with wherever
  // things are actually rendered.
  scaleFor: (pps: number) => TimeScale,
  onSongDraft: (draft: { id: string; start: number } | null) => void,
) {
  const { updateFormation, reorderFormations, updateAudioSegment, reorderAudioSegments, updateSong, beginHistoryGroup, endHistoryGroup } = useShowStore();

  const ZOOM_KEY = 'spotline-timeline-zoom';

  const [timelineZoom, setTimelineZoomRaw] = useState(1);

  function setTimelineZoom(zoom: number) {
    setTimelineZoomRaw(zoom);
    localStorage.setItem(ZOOM_KEY, String(zoom));
  }
  const [dropIndicatorIdx, setDropIndicatorIdx] = useState<number | null>(null);
  const [segDropIndicatorIdx, setSegDropIndicatorIdx] = useState<number | null>(null);

  const effectivePPSRef = useRef(BASE_PPS * timelineZoom);
  const timelineZoomRef = useRef(timelineZoom);
  effectivePPSRef.current = BASE_PPS * timelineZoom;
  const scale = scaleFor(BASE_PPS * timelineZoom);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  timelineZoomRef.current = timelineZoom;

  const dragRef = useRef<DragState | null>(null);
  const segDragRef = useRef<{ segmentId: string; startX: number; startDur: number } | null>(null);
  const isSeekingRef = useRef(false);
  const reorderDragRef = useRef<ReorderDrag | null>(null);
  const dropIndicatorIdxRef = useRef<number | null>(null);
  const segReorderDragRef = useRef<SegReorderDrag | null>(null);
  const segDropIndicatorIdxRef = useRef<number | null>(null);
  // Shift+drag on the ruler draws a loop region instead of seeking.
  const loopDragRef = useRef<{ anchorT: number } | null>(null);
  const [loopDraft, setLoopDraftRaw] = useState<{ start: number; end: number } | null>(null);
  const loopDraftRef = useRef<{ start: number; end: number } | null>(null);
  function setLoopDraft(draft: { start: number; end: number } | null) {
    loopDraftRef.current = draft;
    setLoopDraftRaw(draft);
  }
  // Moving where a song starts. Only a preview until it's let go.
  const songDragRef = useRef<{ id: string; startX: number; start: number } | null>(null);
  const songDraftRef = useRef<{ id: string; start: number } | null>(null);
  const setSongDraft = useCallback((draft: { id: string; start: number } | null) => {
    songDraftRef.current = draft;
    onSongDraft(draft);
  }, [onSongDraft]);
  // Drives the reorder-drag drop-index math below, which must line up with the indices
  // reorderFormations expects — those are relative to the real, time-ordered formations
  // only, so the starting formation (order_index -1, see addStartFormation) is excluded
  // here too; it has no drag handle to begin a reorder from in the first place.
  const formationsRef = useRef(useShowStore.getState().formations.filter(f => f.order_index !== -1));
  const audioSegmentsRef = useRef(useShowStore.getState().audioSegments);

  // Keep formationsRef / audioSegmentsRef current on each render
  formationsRef.current = useShowStore.getState().formations.filter(f => f.order_index !== -1);
  audioSegmentsRef.current = [...useShowStore.getState().audioSegments].sort((a, b) => a.order_index - b.order_index);

  // On mount: restore saved zoom, or auto-fit if no saved value
  useEffect(() => {
    const saved = localStorage.getItem(ZOOM_KEY);
    if (saved !== null) {
      setTimelineZoomRaw(parseFloat(saved));
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    const containerWidth = el.clientWidth;
    if (containerWidth === 0) return;
    const formations = useShowStore.getState().formations;
    const totalDuration = formations.reduce((a, f) => a + f.duration, 0);
    if (totalDuration === 0) return;
    const contentSeconds = Math.max(totalDuration + 4, 12);
    const zoom = (containerWidth - scaleRef.current.timeToX(0) * 2) / (contentSeconds * BASE_PPS);
    setTimelineZoom(Math.max(0.15, Math.min(5, zoom)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pinch-to-zoom on timeline
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left + el.scrollLeft;
      const timeAtCursor = scaleRef.current.xToTime(mouseX);
      const factor = 1.04;
      const newZoom = Math.max(0.15, Math.min(5,
        e.deltaY < 0 ? timelineZoomRef.current * factor : timelineZoomRef.current / factor
      ));
      setTimelineZoom(newZoom);
      requestAnimationFrame(() => {
        el.scrollLeft = scaleRef.current.atZoom(BASE_PPS * newZoom).timeToX(timeAtCursor) - (e.clientX - rect.left);
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scrollRef]);

  // Global mouse handlers for resize, seek, reorder
  useEffect(() => {
    function snapDuration(raw: number): number {
      const s = useShowStore.getState();
      const currentBpm = s.show?.bpm;
      const snapToBeat = s.show?.stage_config?.snapToBeat ?? true;
      if (!snapToBeat || !currentBpm || currentBpm <= 0) return Math.round(raw * 10) / 10;
      const beatDur = 60 / currentBpm;
      return Math.max(beatDur, Math.round(raw / beatDur) * beatDur);
    }

    // In a show with songs, the end being dragged snaps to the beats of the song it's in. Worked
    // out from where the item starts now, since a collaborator may be moving it along.
    function snapInSong(items: { id: string; duration: number }[], id: string, length: number, min: number): number {
      const s = useShowStore.getState();
      const start = items.slice(0, items.findIndex(x => x.id === id)).reduce((t, x) => t + x.duration, 0);
      const end = Math.min(start + length, Math.max(start + min, scaleRef.current.nextFold(start)));
      return snapTime(end, s.songs, s.show?.bpm, s.show?.stage_config?.snapToBeat ?? true, start + min) - start;
    }
    const hasSongs = () => useShowStore.getState().songs.length > 0;

    // Which gap between items the mouse is nearest. Those in a folded song act as one, so nothing
    // is dropped into it.
    function dropIndexAt(x: number, items: { duration: number }[]): number {
      const scale = scaleRef.current;
      let start = 0, idx = 0;
      items.forEach((item, i) => {
        const from = scale.outsideFold(start, 'start'), fold = scale.isFolded(start);
        const mid = fold
          ? (scale.timeToX(from) + scale.timeToX(scale.outsideFold(start, 'end'))) / 2
          : scale.timeToX(start + item.duration / 2);
        if (x > mid) idx = i + 1;
        start += item.duration;
      });
      return idx;
    }

    function onPointerMove(e: PointerEvent) {
      const song = songDragRef.current;
      if (song) {
        const { songs, formations } = useShowStore.getState();
        const others = songs.filter(s => s.id !== song.id).map(s => s.start_time);
        const min = Math.max(0, ...others.filter(t => t <= song.start).map(t => t + MIN_SONG_LENGTH));
        const max = Math.min(...others.filter(t => t > song.start).map(t => t - MIN_SONG_LENGTH));
        const moved = song.start + (e.clientX - song.startX) / effectivePPSRef.current;
        // Sticks to formation edges.
        let edge = 0, target = Math.round(moved * 100) / 100, closest = 8 / effectivePPSRef.current;
        for (const d of [0, ...formations.map(f => f.duration)]) {
          edge += d;
          if (Math.abs(edge - moved) < closest) { closest = Math.abs(edge - moved); target = edge; }
        }
        if (min <= max) setSongDraft({ id: song.id, start: Math.max(min, Math.min(max, target)) });
      }

      const sd = segDragRef.current;
      if (sd) {
        const ds = (e.clientX - sd.startX) / effectivePPSRef.current;
        updateAudioSegment(sd.segmentId, {
          duration: hasSongs()
            ? snapInSong(audioSegmentsRef.current, sd.segmentId, sd.startDur + ds, MIN_DURATION)
            : Math.max(snapDuration(0.1), snapDuration(sd.startDur + ds)),
        });
      }

      const drag = dragRef.current;
      if (drag) {
        const ds = (e.clientX - drag.startX) / effectivePPSRef.current;
        if (hasSongs()) {
          if (drag.type === 'trans-right') {
            const cap = formationsRef.current.find(f => f.id === drag.formationId)?.duration ?? drag.startDur;
            const raw = drag.startTrans + ds;
            const snapped = snapInSong(formationsRef.current, drag.formationId, raw, 0);
            // No transition at all is always an option, even if the formation starts off the beat.
            updateFormation(drag.formationId, { transition_duration: raw < snapped / 2 ? 0 : Math.min(cap, snapped) });
          } else {
            updateFormation(drag.formationId, { duration: snapInSong(formationsRef.current, drag.formationId, drag.startDur + (drag.type === 'dur-right' ? ds : -ds), MIN_DURATION) });
          }
        } else if (drag.type === 'dur-right') {
          updateFormation(drag.formationId, { duration: Math.max(MIN_DURATION, snapDuration(drag.startDur + ds)) });
        } else if (drag.type === 'dur-left') {
          updateFormation(drag.formationId, { duration: Math.max(MIN_DURATION, snapDuration(drag.startDur - ds)) });
        } else if (drag.type === 'trans-right') {
          const f = useShowStore.getState().formations.find(x => x.id === drag.formationId);
          const cap = f?.duration ?? drag.startDur;
          const raw = drag.startTrans + ds;
          const s = useShowStore.getState();
          const currentBpm = s.show?.bpm;
          const snapToBeat = s.show?.stage_config?.snapToBeat ?? true;
          const snapped = snapToBeat && currentBpm && currentBpm > 0
            ? Math.max(0, Math.round(raw / (60 / currentBpm)) * (60 / currentBpm))
            : Math.max(0, Math.round(raw * 10) / 10);
          updateFormation(drag.formationId, {
            transition_duration: Math.min(cap, snapped),
          });
        }
      }

      if (isSeekingRef.current) {
        const rect = scrollRef.current?.getBoundingClientRect();
        if (!rect) return;
        const x = e.clientX - rect.left + (scrollRef.current?.scrollLeft || 0);
        seekToTime(scaleRef.current.xToTime(x));
      }

      if (loopDragRef.current) {
        const rect = scrollRef.current?.getBoundingClientRect();
        if (rect) {
          const scrollLeft = scrollRef.current?.scrollLeft || 0;
          const mouseX = e.clientX - rect.left + scrollLeft;
          const t = Math.max(0, scaleRef.current.xToTime(mouseX));
          const anchor = loopDragRef.current.anchorT;
          setLoopDraft({ start: Math.min(anchor, t), end: Math.max(anchor, t) });
        }
      }

      if (reorderDragRef.current) {
        const fs = formationsRef.current;
        const rect = scrollRef.current?.getBoundingClientRect();
        const scrollLeft = scrollRef.current?.scrollLeft || 0;
        const idx = dropIndexAt(e.clientX - (rect?.left || 0) + scrollLeft, fs);
        dropIndicatorIdxRef.current = idx;
        setDropIndicatorIdx(idx);
      }

      if (segReorderDragRef.current) {
        const segs = audioSegmentsRef.current;
        const rect = scrollRef.current?.getBoundingClientRect();
        const scrollLeft = scrollRef.current?.scrollLeft || 0;
        const idx = dropIndexAt(e.clientX - (rect?.left || 0) + scrollLeft, segs);
        segDropIndicatorIdxRef.current = idx;
        setSegDropIndicatorIdx(idx);
      }
    }

    function onPointerUp() {
      segDragRef.current = null;
      dragRef.current = null;
      endHistoryGroup();
      isSeekingRef.current = false;
      if (songDragRef.current) {
        const draft = songDraftRef.current;
        songDragRef.current = null;
        setSongDraft(null);
        if (draft) updateSong(draft.id, { start_time: draft.start });
      }
      if (loopDragRef.current) {
        loopDragRef.current = null;
        const draft = loopDraftRef.current;
        // A near-zero-width drag (a shift+click) clears the loop instead of setting a
        // sliver region nobody could have intended.
        onLoopChange(draft && draft.end - draft.start > 0.05 ? draft : null);
        setLoopDraft(null);
      }
      if (reorderDragRef.current) {
        const rd = reorderDragRef.current;
        const dropIdx = dropIndicatorIdxRef.current;
        if (dropIdx !== null && dropIdx !== rd.origIndex && dropIdx !== rd.origIndex + 1) {
          const destIndex = dropIdx > rd.origIndex ? dropIdx - 1 : dropIdx;
          reorderFormations(rd.origIndex, destIndex);
        }
        reorderDragRef.current = null;
        dropIndicatorIdxRef.current = null;
        setDropIndicatorIdx(null);
      }
      if (segReorderDragRef.current) {
        const rd = segReorderDragRef.current;
        const dropIdx = segDropIndicatorIdxRef.current;
        if (dropIdx !== null && dropIdx !== rd.origIndex && dropIdx !== rd.origIndex + 1) {
          const destIndex = dropIdx > rd.origIndex ? dropIdx - 1 : dropIdx;
          reorderAudioSegments(rd.origIndex, destIndex);
        }
        segReorderDragRef.current = null;
        segDropIndicatorIdxRef.current = null;
        setSegDropIndicatorIdx(null);
      }
    }

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [updateFormation, updateSong, reorderFormations, updateAudioSegment, reorderAudioSegments, seekToTime, scrollRef, onLoopChange, setSongDraft, endHistoryGroup]);

  // --- Bar drag callbacks ---
  function handleDurResizeStart(e: React.MouseEvent, state: DragState) {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = { ...state, startX: e.clientX };
    beginHistoryGroup(); // the whole drag is one undo step
  }

  function handleTransResizeStart(e: React.MouseEvent, state: DragState) {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = { ...state, startX: e.clientX };
    beginHistoryGroup(); // the whole drag is one undo step
  }

  function handleReorderStart(_e: React.MouseEvent, formationId: string, origIndex: number) {
    reorderDragRef.current = { formationId, origIndex };
    dropIndicatorIdxRef.current = origIndex;
    setDropIndicatorIdx(origIndex);
  }

  function handleSongMoveStart(e: React.MouseEvent, id: string, start: number) {
    e.preventDefault();
    e.stopPropagation();
    songDragRef.current = { id, startX: e.clientX, start };
  }

  function handleSegReorderStart(_e: React.MouseEvent, segmentId: string, origIndex: number) {
    segReorderDragRef.current = { segmentId, origIndex };
    segDropIndicatorIdxRef.current = origIndex;
    setSegDropIndicatorIdx(origIndex);
  }

  function handleRulerPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const rect = scrollRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left + (scrollRef.current?.scrollLeft || 0);
    const t = Math.max(0, scaleRef.current.xToTime(x));
    if (e.shiftKey) {
      loopDragRef.current = { anchorT: t };
      setLoopDraft({ start: t, end: t });
      return;
    }
    isSeekingRef.current = true;
    seekToTime(t);
  }

  return {
    timelineZoom, setTimelineZoom, scale,
    effectivePPSRef, timelineZoomRef,
    dragRef, segDragRef, isSeekingRef, reorderDragRef,
    dropIndicatorIdx, dropIndicatorIdxRef,
    segReorderDragRef, segDropIndicatorIdx, segDropIndicatorIdxRef,
    loopDraft,
    handleDurResizeStart,
    handleTransResizeStart,
    handleReorderStart,
    handleSegReorderStart,
    handleSongMoveStart,
    handleRulerPointerDown,
  };
}
