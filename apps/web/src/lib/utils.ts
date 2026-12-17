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
