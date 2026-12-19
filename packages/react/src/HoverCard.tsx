import type { TimelineTask } from '@agenttimeline/core';
import { colorFor } from './colors';
import { formatClock, formatDuration } from './scale';

export interface HoverState {
  id: string;
  rect: DOMRect;
  source: 'mouse' | 'focus';
}

const CARD_W = 320;
const MAX_JSON = 600;

/** Pretty JSON, trimmed so a large output never floods the card. */
export function trimJson(v: unknown, max = MAX_JSON): string {
  let s: string;
  try {
    s = typeof v === 'string' ? v : JSON.stringify(v, null, 2) ?? String(v);
  } catch {
    s = String(v);
  }
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function fmtValue(v: unknown): string {
  if (v == null) return '—';
  if (typeof v === 'object') return trimJson(v, 120);
  return String(v);
}

export function HoverCard({ task, rect, now }: { task: TimelineTask; rect: DOMRect; now: number }) {
  const vw = typeof window === 'undefined' ? 1200 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const left = Math.min(Math.max(8, rect.left + Math.min(rect.width, 40) - 20), vw - CARD_W - 8);
  const below = rect.top < vh / 2;
  const pos = below ? { top: rect.bottom + 10 } : { bottom: vh - rect.top + 10 };
  const orphan = task.end == null && task.status !== 'running';
  const dur = task.end != null ? formatDuration(task.end - task.start) : task.status === 'running' ? `${formatDuration(now - task.start)} so far` : '—';
  const attrs = Object.entries(task.attributes ?? {}).filter(([, v]) => v !== undefined && v !== '');
  const c = colorFor(task.name);

  return (
    <div className="at-card" role="tooltip" style={{ left, width: CARD_W, ...pos }}>
      <div className="at-card-head">
        <span className="at-swatch" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />
        <span className="at-card-name">{task.name}</span>
        <span className={`at-pill at-pill--${task.status}`}>{orphan ? 'orphaned' : task.status}</span>
      </div>
      <dl className="at-card-grid">
        {task.actor && (
          <>
            <dt>actor</dt>
            <dd>{task.actor}</dd>
          </>
        )}
        <dt>started</dt>
        <dd>{formatClock(task.start)}</dd>
        <dt>duration</dt>
        <dd>{dur}</dd>
        {task.kind && (
          <>
            <dt>kind</dt>
            <dd>{task.kind}</dd>
          </>
        )}
        {task.statusReason && !orphan && (
          <>
            <dt>reason</dt>
            <dd>{task.statusReason}</dd>
          </>
        )}
        {attrs.map(([k, v]) => (
          <span key={k} style={{ display: 'contents' }}>
            <dt>{k}</dt>
            <dd>{fmtValue(v)}</dd>
          </span>
        ))}
      </dl>
      {task.error != null && (
        <>
          <p className="at-card-label at-card-label--error">error</p>
          <pre className="at-card-pre">{trimJson(task.error)}</pre>
        </>
      )}
      {task.output != null && task.error == null && (
        <>
          <p className="at-card-label">output</p>
          <pre className="at-card-pre">{trimJson(task.output)}</pre>
        </>
      )}
    </div>
  );
}
