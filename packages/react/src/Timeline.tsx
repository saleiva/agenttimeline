'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { TimelineTask } from '@agenttimeline/core';
import { layoutLanes, type Lane, type PlacedBar } from './layout';
import { colorFor } from './colors';
import { DEFAULT_ZOOM, hhmm, MIN_MS, tickStep, ticks, ZOOMS } from './scale';
import { HoverCard, type HoverState } from './HoverCard';

export interface TimelineProps {
  tasks: TimelineTask[];
  /** The clock, epoch ms. Update it every few seconds; the view glides between updates. */
  now: number;
  /** Left edge of the loaded history, epoch ms. */
  from: number;
  loading?: boolean;
  /** Shown as a small banner; the last good data stays on screen. */
  error?: string | null;
  /** Called when the view is scrolled near the left edge, to load older tasks. */
  onNeedHistory?: () => void;
  className?: string;
  style?: CSSProperties;
}

const PAD = 16; // px at each end of the track
const AHEAD_MS = 8 * MIN_MS; // room drawn right of the now line
const LANE_TOP = 38; // first bar's top inside a lane
const ROW_H = 22;
const LANE_EXTRA = 48;
const PIN_SLACK = 30; // px from the right edge that still counts as "at the edge"

export function Timeline({ tasks, now, from, loading, error, onNeedHistory, className, style }: TimelineProps) {
  const [zi, setZi] = useState(DEFAULT_ZOOM);
  const [snap, setSnap] = useState(true);
  const [hover, setHover] = useState<HoverState | null>(null);
  const [win, setWin] = useState({ left: 0, width: 1600 });
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastSet = useRef<number | null>(null);
  const pendingScroll = useRef<number | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const prevFrom = useRef(from);
  const seen = useRef<Set<string> | null>(null);

  const pxPerMin = ZOOMS[zi] ?? ZOOMS[DEFAULT_ZOOM];
  const pxPerMs = pxPerMin / MIN_MS;
  const x = useCallback((t: number) => PAD + (t - from) * pxPerMs, [from, pxPerMs]);
  const trackW = Math.max(0, (now + AHEAD_MS - from) * pxPerMs) + PAD * 2;
  const step = tickStep(pxPerMin);

  const lanes = useMemo(() => layoutLanes(tasks, now), [tasks, now]);

  // Fade in only tasks that arrive after the first render.
  if (seen.current === null && (tasks.length > 0 || !loading)) seen.current = new Set(tasks.map((t) => t.id));
  const isNew = (id: string) => seen.current !== null && !seen.current.has(id);
  useEffect(() => {
    if (seen.current) for (const t of tasks) seen.current.add(t.id);
  }, [tasks]);

  // Snap (no transitions) for one painted frame after a zoom or a history load.
  useEffect(() => {
    if (!snap) return;
    let r2 = 0;
    const r1 = requestAnimationFrame(() => (r2 = requestAnimationFrame(() => setSnap(false))));
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
    };
  }, [snap]);

  // Older history was prepended: keep the same moment under the viewer's eye.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && from < prevFrom.current) {
      el.scrollLeft += (prevFrom.current - from) * pxPerMs;
      lastSet.current = el.scrollLeft;
      setSnap(true);
    }
    prevFrom.current = from;
  }, [from, pxPerMs]);

  // Apply a scroll position decided before a re-render (zoom, keyboard).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && pendingScroll.current != null) {
      el.scrollLeft = pendingScroll.current;
      lastSet.current = el.scrollLeft;
      pendingScroll.current = null;
    }
    if (pendingFocus.current) {
      const b = el?.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(pendingFocus.current)}"]`);
      pendingFocus.current = null;
      b?.focus({ preventScroll: true });
    }
  });

  // Live follow: while the view sits at the right edge it moves with the clock.
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const el = scrollRef.current;
      if (el) {
        const max = el.scrollWidth - el.clientWidth;
        const sx = el.scrollLeft;
        if (pinned.current) {
          if (lastSet.current != null && Math.abs(sx - lastSet.current) > 2 && sx < max - PIN_SLACK) pinned.current = false;
          else if (Math.abs(sx - max) > 0.5) {
            el.scrollLeft = max;
            lastSet.current = el.scrollLeft;
          } else lastSet.current = sx;
        } else if (sx >= max - PIN_SLACK) {
          pinned.current = true;
          lastSet.current = sx;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Track the visible window (coarsely) for virtualization, and ask for history near the left edge.
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const quantum = Math.max(200, el.clientWidth / 4);
    const left = Math.floor(el.scrollLeft / quantum) * quantum;
    setWin((w) => (w.left === left && w.width === el.clientWidth ? w : { left, width: el.clientWidth }));
    if (el.scrollLeft < 400 && el.scrollWidth > el.clientWidth) onNeedHistory?.();
    // Close a mouse card when the person scrolls, not when live follow moves the view.
    if (lastSet.current == null || Math.abs(el.scrollLeft - lastSet.current) > 2) {
      setHover((h) => (h && h.source === 'mouse' ? null : h));
    }
  }, [onNeedHistory]);
  useEffect(() => {
    onScroll();
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(onScroll);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onScroll]);

  const visFrom = from + (win.left - win.width - PAD) / pxPerMs;
  const visTo = from + (win.left + win.width * 2) / pxPerMs;

  const zoomTo = (next: number) => {
    const z = Math.max(0, Math.min(ZOOMS.length - 1, next));
    if (z === zi) return;
    const el = scrollRef.current;
    if (el && !pinned.current) {
      const center = from + (el.scrollLeft + el.clientWidth / 2 - PAD) / pxPerMs;
      const nextPx = (ZOOMS[z] ?? pxPerMin) / MIN_MS;
      pendingScroll.current = PAD + (center - from) * nextPx - el.clientWidth / 2;
    }
    setHover(null);
    setSnap(true);
    setZi(z);
  };

  // Keyboard: arrows move between bars, +/- zoom, Escape closes the card.
  const ordered = useMemo(() => lanes.map((l) => [...l.bars].sort((a, b) => a.task.start - b.task.start)), [lanes]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === '+' || e.key === '=') return zoomTo(zi + 1);
    if (e.key === '-' || e.key === '_') return zoomTo(zi - 1);
    if (e.key === 'Escape') return setHover(null);
    const id = (e.target as HTMLElement).dataset?.taskId;
    if (!id || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const li = ordered.findIndex((bars) => bars.some((b) => b.task.id === id));
    if (li < 0) return;
    const cur = ordered[li]!.find((b) => b.task.id === id)!;
    let target: PlacedBar | undefined;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const i = ordered[li]!.indexOf(cur);
      target = ordered[li]![e.key === 'ArrowLeft' ? i - 1 : i + 1];
    } else {
      const other = ordered[e.key === 'ArrowUp' ? li - 1 : li + 1];
      target = other?.reduce<PlacedBar | undefined>(
        (best, b) => (!best || Math.abs(b.task.start - cur.task.start) < Math.abs(best.task.start - cur.task.start) ? b : best),
        undefined,
      );
    }
    if (!target) return;
    e.preventDefault();
    const el = scrollRef.current;
    if (el) {
      const bx = x(target.task.start);
      if (bx < el.scrollLeft + 40 || bx > el.scrollLeft + el.clientWidth - 40) {
        pinned.current = false;
        pendingScroll.current = bx - el.clientWidth / 2;
        el.scrollLeft = pendingScroll.current;
        onScroll();
      }
    }
    pendingFocus.current = target.task.id;
    setWin((w) => ({ ...w })); // re-render so the target is mounted, then focus it
  };

  const showCard = (bar: PlacedBar, el: HTMLElement, source: HoverState['source']) =>
    setHover({ id: bar.task.id, rect: el.getBoundingClientRect(), source });
  const hovered = hover ? tasks.find((t) => t.id === hover.id) : undefined;

  const tickList = ticks(Math.max(from, visFrom), Math.min(now + AHEAD_MS, visTo), step);
  const nowX = x(now);
  const empty = !loading && tasks.length === 0;

  return (
    <div
      className={`at-root${snap ? ' at-snap' : ''}${className ? ` ${className}` : ''}`}
      style={style}
      onKeyDown={onKeyDown}
    >
      <div className="at-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="at-track" style={{ width: trackW }}>
          <Axis ticks={tickList} x={x} edge="top" nowX={nowX} nowLabel={hhmm(now)} />
          <div className="at-lanes">
            <div className="at-grid" aria-hidden="true">
              {tickList.map((t) => (
                <span key={t.t} className={`at-grid-line${t.major ? ' at-grid-line--major' : ''}`} style={{ left: x(t.t) }} />
              ))}
            </div>
            <div className="at-spacer" />
            {lanes.map((lane) => (
              <LaneRow
                key={lane.name}
                lane={lane}
                x={x}
                visFrom={visFrom}
                visTo={visTo}
                isNew={isNew}
                onShow={showCard}
                onHide={(source) => setHover((h) => (h && h.source === source ? null : h))}
              />
            ))}
            <div className="at-spacer" />
            <div className="at-now-line" style={{ left: nowX }} aria-hidden="true" />
          </div>
          <Axis ticks={tickList} x={x} edge="bottom" />
        </div>
      </div>

      {empty && (
        <div className="at-state">
          <p className="at-state-title">No tasks yet</p>
          <p className="at-state-body">Skill runs show up here as they start.</p>
        </div>
      )}
      {loading && tasks.length === 0 && (
        <div className="at-state" role="status">
          <p className="at-state-body">Loading tasks…</p>
        </div>
      )}
      {error && (
        <div className="at-banner" role="alert">
          {error}
        </div>
      )}

      <div className="at-zoom" role="group" aria-label="Zoom">
        <button type="button" className="at-zoom-btn" onClick={() => zoomTo(zi - 1)} disabled={zi <= 0} aria-label="Zoom out" title="Zoom out (−)">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M5 12h14" />
          </svg>
        </button>
        <span className="at-zoom-label">{step} MIN</span>
        <button
          type="button"
          className="at-zoom-btn"
          onClick={() => zoomTo(zi + 1)}
          disabled={zi >= ZOOMS.length - 1}
          aria-label="Zoom in"
          title="Zoom in (+)"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M5 12h14M12 5v14" />
          </svg>
        </button>
      </div>

      {hover && hovered && <HoverCard task={hovered} rect={hover.rect} now={now} />}
    </div>
  );
}

function Axis({
  ticks: list,
  x,
  edge,
  nowX,
  nowLabel,
}: {
  ticks: { t: number; label: string; major: boolean }[];
  x: (t: number) => number;
  edge: 'top' | 'bottom';
  nowX?: number;
  nowLabel?: string;
}) {
  return (
    <div className={`at-axis at-axis--${edge}`} aria-hidden="true">
      {list.map((t) => {
        const px = x(t.t);
        const nearNow = nowX != null && Math.abs(px - nowX) < 48;
        return (
          <span key={t.t} className={`at-tick${t.major ? ' at-tick--major' : ''}`} style={{ left: px, opacity: nearNow ? 0 : 1 }}>
            {t.label}
          </span>
        );
      })}
      {nowX != null && (
        <span className="at-now-tag" style={{ left: nowX }}>
          NOW {nowLabel}
        </span>
      )}
    </div>
  );
}

function LaneRow({
  lane,
  x,
  visFrom,
  visTo,
  isNew,
  onShow,
  onHide,
}: {
  lane: Lane;
  x: (t: number) => number;
  visFrom: number;
  visTo: number;
  isNew: (id: string) => boolean;
  onShow: (bar: PlacedBar, el: HTMLElement, source: HoverState['source']) => void;
  onHide: (source: HoverState['source']) => void;
}) {
  return (
    <div className="at-lane" style={{ height: LANE_EXTRA + lane.rows * ROW_H }}>
      <div className="at-lane-label">
        <span className="at-swatch" style={{ background: lane.color, boxShadow: `0 0 8px ${lane.color}` }} />
        <span className="at-lane-name">{lane.name}</span>
      </div>
      {lane.bars.map((bar) => {
        if (bar.drawEnd < visFrom || bar.task.start > visTo) return null;
        const t = bar.task;
        const c = colorFor(t.name);
        const left = x(t.start);
        const width = Math.max(0, x(bar.drawEnd) - left);
        const cls = [
          'at-bar',
          `at-bar--${t.status}`,
          bar.orphan ? 'at-bar--orphan' : '',
          bar.depth > 0 ? 'at-bar--child' : '',
          isNew(t.id) ? 'at-bar--new' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return (
          <button
            key={t.id}
            type="button"
            data-task-id={t.id}
            className={cls}
            style={{ left, width, top: LANE_TOP + bar.row * ROW_H, ['--c' as string]: c }}
            aria-label={`${t.name}, ${t.status}${bar.orphan ? ', orphaned' : ''}, started ${hhmm(t.start)}`}
            onMouseEnter={(e) => onShow(bar, e.currentTarget, 'mouse')}
            onMouseLeave={() => onHide('mouse')}
            onFocus={(e) => onShow(bar, e.currentTarget, 'focus')}
            onBlur={() => onHide('focus')}
          />
        );
      })}
    </div>
  );
}
