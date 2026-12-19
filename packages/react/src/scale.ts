import { timeMinute } from 'd3-time';

/** Eight zoom levels, in px per minute. */
export const ZOOMS = [3, 6, 10, 16, 22, 34, 52, 80] as const;
export const DEFAULT_ZOOM = 4;
export const MIN_MS = 60_000;

/** Tick spacing in minutes: the smallest step that leaves room for a label. */
export function tickStep(pxPerMin: number): number {
  return [5, 10, 15, 30, 60].find((m) => m * pxPerMin >= 110) ?? 60;
}

export interface Tick {
  t: number;
  label: string;
  major: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const hhmm = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dayLabel = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();

/** Ticks on wall-clock minute boundaries in local time; midnight shows the date. */
export function ticks(from: number, to: number, stepMin: number): Tick[] {
  const interval = timeMinute.every(stepMin);
  if (!interval) return [];
  return interval.range(new Date(from), new Date(to + 1)).map((d) => {
    const t = d.getTime();
    const midnight = d.getHours() === 0 && d.getMinutes() === 0;
    return { t, label: midnight ? dayLabel(t) : hhmm(t), major: midnight };
  });
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${pad(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
}

export function formatClock(t: number): string {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
