'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import { Alert, Button, Card, LoadingBlock, PageHeader, Select } from '@/components/ui/primitives';
import { getStatusMeta } from '@/lib/utils';

interface CalendarEvent {
  id: string;
  postId: string;
  title: string;
  provider: 'facebook' | 'instagram';
  accountName: string;
  status: string;
  scheduledAt: string | null;
  timezone: string;
}

function getDateKeyInTz(iso: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export default function ContentCalendarPage() {
  const { activeWorkspace } = useWorkspace();
  const tz = activeWorkspace?.timezone ?? 'UTC';

  const [view, setView] = useState<'month' | 'week'>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [providerFilter, setProviderFilter] = useState('all');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const start = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1).toISOString();
      const end = new Date(cursor.getFullYear(), cursor.getMonth() + 2, 0).toISOString();
      const params = new URLSearchParams({ start, end });
      if (providerFilter !== 'all') params.set('provider', providerFilter);
      const res = await fetch(`/api/calendar?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setEvents(json.events ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [cursor, providerFilter]);

  useEffect(() => {
    if (activeWorkspace?.id) void loadEvents();
  }, [activeWorkspace?.id, loadEvents]);

  const cells = useMemo(() => {
    if (view === 'week') {
      const start = new Date(cursor);
      start.setDate(start.getDate() - start.getDay());
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return d;
      });
    }
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const startOffset = first.getDay();
    const startDate = new Date(first);
    startDate.setDate(first.getDate() - startOffset);
    return Array.from({ length: 35 }, (_, i) => {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
      return d;
    });
  }, [cursor, view]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      if (!ev.scheduledAt) continue;
      const key = getDateKeyInTz(ev.scheduledAt, tz);
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return map;
  }, [events, tz]);

  const handleDropOnDay = async (targetDay: Date) => {
    if (!draggingId) return;
    const ev = events.find((e) => e.id === draggingId);
    setDraggingId(null);
    if (!ev || !ev.scheduledAt) return;

    const old = new Date(ev.scheduledAt);
    const next = new Date(
      targetDay.getFullYear(),
      targetDay.getMonth(),
      targetDay.getDate(),
      old.getHours(),
      old.getMinutes()
    );

    const res = await fetch(`/api/targets/${ev.id}/reschedule`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduledAt: next.toISOString(), timezone: tz }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice({ tone: 'danger', text: data.error?.message ?? 'Reschedule failed.' });
      return;
    }
    setNotice({ tone: 'success', text: `Rescheduled "${ev.title}" and updated durable publish job.` });
    void loadEvents();
  };

  const shift = (dir: -1 | 1) => {
    setCursor((prev) => {
      const next = new Date(prev);
      if (view === 'week') next.setDate(next.getDate() + dir * 7);
      else next.setMonth(next.getMonth() + dir);
      return next;
    });
  };

  return (
    <div>
      <PageHeader
        title="Content Calendar"
        description={`Displayed in ${tz}. Drag and drop scheduled items to reschedule atomically.`}
        actions={
          <>
            <Select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="w-36"
            >
              <option value="all">All platforms</option>
              <option value="facebook">Facebook</option>
              <option value="instagram">Instagram</option>
            </Select>
            <div className="inline-flex rounded-lg border border-line bg-white p-0.5 text-xs">
              <button
                onClick={() => setView('month')}
                className={`rounded-md px-2.5 py-1.5 font-medium ${view === 'month' ? 'bg-brand-50 text-brand-700' : 'text-muted'}`}
              >
                Month
              </button>
              <button
                onClick={() => setView('week')}
                className={`rounded-md px-2.5 py-1.5 font-medium ${view === 'week' ? 'bg-brand-50 text-brand-700' : 'text-muted'}`}
              >
                Week
              </button>
            </div>
            <Link href="/posts/new">
              <Button size="sm">
                <Plus className="h-3.5 w-3.5" /> New Post
              </Button>
            </Link>
          </>
        }
      />

      {notice && (
        <Alert tone={notice.tone} className="mb-4">
          {notice.text}
        </Alert>
      )}

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3 bg-white">
          <button
            onClick={() => shift(-1)}
            className="rounded-lg border border-line p-1.5 hover:bg-slate-50"
            aria-label="Previous period"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-semibold text-ink">
            {cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </span>
          <button
            onClick={() => shift(1)}
            className="rounded-lg border border-line p-1.5 hover:bg-slate-50"
            aria-label="Next period"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 border-b border-line bg-slate-50 text-center text-[11px] font-semibold uppercase tracking-wide text-muted">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
            <div key={d} className="py-2">
              {d}
            </div>
          ))}
        </div>

        {loading ? (
          <LoadingBlock label="Loading calendar..." />
        ) : (
          <div className="grid grid-cols-7 divide-x divide-y divide-line">
            {cells.map((day) => {
              const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(
                day.getDate()
              ).padStart(2, '0')}`;
              const dayEvents = eventsByDay.get(key) ?? [];
              const inMonth = view === 'week' || day.getMonth() === cursor.getMonth();
              return (
                <div
                  key={key}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => void handleDropOnDay(day)}
                  className={`min-h-[120px] p-2 transition-colors ${
                    inMonth ? 'bg-white' : 'bg-slate-50/70'
                  } hover:bg-brand-50/20`}
                >
                  <div className={`text-[11px] font-semibold mb-1.5 ${inMonth ? 'text-ink' : 'text-slate-400'}`}>
                    {day.getDate()}
                  </div>
                  <div className="space-y-1">
                    {dayEvents.map((ev) => {
                      const meta = getStatusMeta(ev.status);
                      return (
                        <div
                          key={ev.id}
                          draggable={ev.status === 'scheduled'}
                          onDragStart={() => setDraggingId(ev.id)}
                          className={`rounded-md border px-1.5 py-1 text-[10px] cursor-grab active:cursor-grabbing ${
                            ev.provider === 'facebook'
                              ? 'border-blue-200 bg-blue-50 text-blue-900'
                              : 'border-pink-200 bg-pink-50 text-pink-900'
                          }`}
                        >
                          <Link href={`/posts/${ev.postId}`} className="block truncate font-semibold hover:underline">
                            {ev.title}
                          </Link>
                          <div className="flex items-center justify-between text-[9px] opacity-80 mt-0.5">
                            <span>{ev.provider === 'facebook' ? 'FB' : 'IG'}</span>
                            <span>{meta.label}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
