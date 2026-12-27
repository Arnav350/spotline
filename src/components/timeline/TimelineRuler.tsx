import type { ReactNode } from 'react';
import { colors, fontSize, fontWeight } from '../../lib/theme';
import type { BeatRegion, TimeScale } from '../../lib/songs';
import { RULER_HEIGHT, BEAT_ROW_HEIGHT } from './constants';

interface TimelineRulerProps {
  totalWidth: number;
  scale: TimeScale;
  // Beats are counted from the start of each region.
  regions: BeatRegion[];
  maxRulerT: number;
  tickInterval: number;
  effectiveRulerHeight: number;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  // GarageBand-style loop region — shift+drag the ruler to set it. loopRange is the
  // committed region; loopDraft is the live region while a shift-drag is in progress
  // (shown even when looping is off, so the drag itself has feedback).
  loopRange?: { start: number; end: number } | null;
  loopDraft?: { start: number; end: number } | null;
  loopEnabled?: boolean;
}

export function TimelineRuler({
  totalWidth,
  scale,
  regions,
  maxRulerT,
  tickInterval,
  effectiveRulerHeight,
  onPointerDown,
  loopRange,
  loopDraft,
  loopEnabled,
}: TimelineRulerProps) {
  const loop = loopDraft ?? loopRange;
  const secondTicks: ReactNode[] = [];
  for (let t = 0; t <= maxRulerT; t += tickInterval) {
    if (scale.isFolded(t)) continue;
    const isMajor = Math.abs(t - Math.round(t)) < 0.01;
    const left = scale.timeToX(t);
    secondTicks.push(
      <div
        key={`s-${t}`}
        style={{
          position: 'absolute',
          left,
          bottom: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          transform: 'translateX(-50%)',
        }}
      >
        {isMajor && (
          <span style={{ fontSize: fontSize.xs, color: colors.textFaint, marginBottom: 2, whiteSpace: 'nowrap' }}>
            {t}s
          </span>
        )}
        <div style={{ width: 1, height: isMajor ? 6 : 3, background: isMajor ? colors.textGhost : colors.bgCardHover }} />
      </div>
    );
  }

  const beatTicks: ReactNode[] = [];
  regions.forEach((region, i) => {
    if (!region.bpm || scale.isFolded(region.start)) return;
    const beatDur = 60 / region.bpm;
    const isLast = i === regions.length - 1;
    for (let b = 0; ; b++) {
      const t = region.start + b * beatDur;
      // The next region draws the beat it starts on.
      if (isLast ? t > maxRulerT : t > region.end - 0.01) break;
      const left = scale.timeToX(t);
      const isMeasure = b % 4 === 0;
      beatTicks.push(
        <div
          key={`beat-${i}-${b}`}
          style={{
            position: 'absolute',
            left,
            bottom: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            transform: 'translateX(-50%)',
            pointerEvents: 'none',
          }}
        >
          {isMeasure && (
            <span style={{ fontSize: fontSize.xs, color: colors.accentLight, marginBottom: 2, whiteSpace: 'nowrap', fontWeight: fontWeight.bold }}>
              {b / 4 + 1}
            </span>
          )}
          <div style={{ width: 1, height: isMeasure ? 8 : 4, background: isMeasure ? colors.accent : colors.accentDark }} />
        </div>
      );
    }
  });

  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: totalWidth,
        height: effectiveRulerHeight,
        cursor: 'pointer',
        userSelect: 'none',
        minWidth: '100%',
        touchAction: 'none',
      }}
      onPointerDown={onPointerDown}
    >
      {loop && (
        <div style={{
          position: 'absolute',
          left: scale.timeToX(loop.start),
          top: 0,
          width: Math.max(1, scale.timeToX(loop.end) - scale.timeToX(loop.start)),
          height: '100%',
          background: loopEnabled ? `${colors.accent}33` : `${colors.textGhost}26`,
          borderLeft: `2px solid ${loopEnabled ? colors.accent : colors.textGhost}`,
          borderRight: `2px solid ${loopEnabled ? colors.accent : colors.textGhost}`,
          pointerEvents: 'none',
          zIndex: 1,
        }} />
      )}
      <div style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: RULER_HEIGHT,
        borderBottom: `1px solid ${colors.border}`,
        background: colors.bgNav,
      }}>
        {secondTicks}
      </div>

      {regions.some(r => r.bpm) && (
        <div style={{
          position: 'absolute',
          top: RULER_HEIGHT,
          left: 0,
          width: '100%',
          height: BEAT_ROW_HEIGHT,
          borderBottom: `1px solid ${colors.borderMed}`,
          background: colors.bgNav,
        }}>
          {beatTicks}
        </div>
      )}
    </div>
  );
}
