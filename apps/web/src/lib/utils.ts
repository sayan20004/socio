import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDateInTz(
  iso: string | Date | null | undefined,
  timezone = 'UTC',
  options?: Intl.DateTimeFormatOptions
): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      ...options,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatNullableMetric(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'Not available';
  return new Intl.NumberFormat('en-US').format(value);
}

export const COMMON_TIMEZONES = [
  'UTC',
  'Asia/Kolkata',
  'Asia/Dhaka',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Australia/Sydney',
];

export type StatusTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

export function getStatusMeta(status: string): { label: string; tone: StatusTone } {
  const map: Record<string, { label: string; tone: StatusTone }> = {
    draft: { label: 'Draft', tone: 'neutral' },
    pending_approval: { label: 'Pending Approval', tone: 'warning' },
    pending: { label: 'Pending', tone: 'warning' },
    approved: { label: 'Approved', tone: 'success' },
    revision_requested: { label: 'Needs Revision', tone: 'warning' },
    rejected: { label: 'Rejected', tone: 'danger' },
    scheduled: { label: 'Scheduled', tone: 'brand' },
    publishing: { label: 'Publishing', tone: 'brand' },
    published: { label: 'Published', tone: 'success' },
    partial_success: { label: 'Partial Success', tone: 'warning' },
    failed: { label: 'Failed', tone: 'danger' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
    needs_reconciliation: { label: 'Needs Review', tone: 'warning' },
    connected: { label: 'Connected', tone: 'success' },
    expiring_soon: { label: 'Expiring Soon', tone: 'warning' },
    expired: { label: 'Expired', tone: 'danger' },
    revoked: { label: 'Revoked', tone: 'danger' },
    disconnected: { label: 'Disconnected', tone: 'neutral' },
    error: { label: 'Error', tone: 'danger' },
    active: { label: 'Active', tone: 'success' },
    invited: { label: 'Invited', tone: 'warning' },
  };
  return map[status] ?? { label: status.replace(/_/g, ' '), tone: 'neutral' };
}

export function toLocalDateTimeInput(date = new Date(Date.now() + 60 * 60_000)): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function getTimeZoneParts(date: Date, timezone: string): Record<string, number> {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  if (map.hour === 24) map.hour = 0;
  return map;
}

function getTimeZoneOffsetMs(utcMs: number, timezone: string): number {
  const roundedMs = Math.floor(utcMs / 1000) * 1000;
  const parts = getTimeZoneParts(new Date(roundedMs), timezone);
  const asUtc = Date.UTC(
    parts.year ?? 0,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    parts.hour ?? 0,
    parts.minute ?? 0,
    parts.second ?? 0
  );
  return asUtc - roundedMs;
}

export function toZonedDateTimeInput(
  date = new Date(Date.now() + 60 * 60_000),
  timezone = 'UTC'
): string {
  try {
    const parts = getTimeZoneParts(date, timezone);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${parts.year}-${pad(parts.month ?? 1)}-${pad(parts.day ?? 1)}T${pad(
      parts.hour ?? 0
    )}:${pad(parts.minute ?? 0)}`;
  } catch {
    return toLocalDateTimeInput(date);
  }
}

export function zonedDateTimeToIso(localDateTime: string, timezone = 'UTC'): string {
  const trimmed = localDateTime.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) {
    const fallback = new Date(trimmed);
    return Number.isNaN(fallback.getTime()) ? '' : fallback.toISOString();
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? '0');

  try {
    const naiveUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    const firstOffset = getTimeZoneOffsetMs(naiveUtc, timezone);
    const candidate = naiveUtc - firstOffset;
    const secondOffset = getTimeZoneOffsetMs(candidate, timezone);
    return new Date(naiveUtc - secondOffset).toISOString();
  } catch {
    const fallback = new Date(trimmed);
    return Number.isNaN(fallback.getTime()) ? '' : fallback.toISOString();
  }
}
