'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TimelineTask, TasksResponse } from '@agenttimeline/core';
import { Timeline } from '@agenttimeline/react';

const POLL_MS = 5_000;
const HOUR = 3_600_000;
const INITIAL_HOURS = 6;
const HISTORY_CHUNK_HOURS = 6;
const MAX_HISTORY_DAYS = 30;

async function fetchTasks(params: Record<string, number>): Promise<TasksResponse> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(Math.round(v))]));
  const res = await fetch(`/api/tasks?${qs}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as TasksResponse;
}

/** Loads the last hours, then polls every 5 s for changes and merges them in. */
export function LiveTimeline() {
  const [tasks, setTasks] = useState<TimelineTask[]>([]);
  const [now, setNow] = useState<number | null>(null);
  const [from, setFrom] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const store = useRef(new Map<string, TimelineTask>());
  const since = useRef<number | null>(null);
  const loadingHistory = useRef(false);
  const fromRef = useRef<number | null>(null);

  const merge = useCallback((list: TimelineTask[]) => {
    let changed = false;
    for (const t of list) {
      const prev = store.current.get(t.id);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(t)) {
        store.current.set(t.id, t);
        changed = true;
      }
    }
    if (changed) setTasks(Array.from(store.current.values()));
  }, []);

  // First load.
  useEffect(() => {
    const start = Date.now();
    const f = start - INITIAL_HOURS * HOUR;
    setNow(start);
    setFrom(f);
    fromRef.current = f;
    fetchTasks({ from: f })
      .then((r) => {
        since.current = r.serverTime;
        merge(r.tasks);
        setError(null);
      })
      .catch(() => setError('Could not load tasks. Retrying…'))
      .finally(() => setLoading(false));
  }, [merge]);

  // Clock and live poll, paused while the tab is hidden.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (!document.hidden) {
        setNow(Date.now());
        try {
          const r =
            since.current == null ? await fetchTasks({ from: fromRef.current ?? Date.now() - INITIAL_HOURS * HOUR }) : await fetchTasks({ since: since.current });
          since.current = r.serverTime;
          merge(r.tasks);
          setError(null);
        } catch {
          setError('Lost connection to the API. Retrying…');
        }
      }
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    const onVisible = () => {
      if (!document.hidden) {
        clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [merge]);

  // Older history, when the view is scrolled to the left edge.
  const onNeedHistory = useCallback(() => {
    const f = fromRef.current;
    if (f == null || loadingHistory.current || Date.now() - f > MAX_HISTORY_DAYS * 24 * HOUR) return;
    loadingHistory.current = true;
    const next = f - HISTORY_CHUNK_HOURS * HOUR;
    fetchTasks({ from: next, to: f })
      .then((r) => {
        merge(r.tasks);
        fromRef.current = next;
        setFrom(next);
      })
      .catch(() => setError('Could not load older tasks.'))
      .finally(() => {
        // Give the layout a moment to settle before another load can trigger.
        setTimeout(() => (loadingHistory.current = false), 500);
      });
  }, [merge]);

  if (now == null || from == null) return null;
  return <Timeline tasks={tasks} now={now} from={from} loading={loading} error={error} onNeedHistory={onNeedHistory} />;
}
