import { describe, expect, it } from 'vitest';
import { toZonedDateTimeInput, zonedDateTimeToIso } from '../../apps/web/src/lib/utils';

describe('Scheduling Timezone Conversions', () => {
  it('converts Asia/Kolkata local datetime accurately to UTC ISO', () => {
    expect(zonedDateTimeToIso('2026-12-18T14:30', 'Asia/Kolkata')).toBe('2026-12-18T09:00:00.000Z');
  });

  it('converts UTC datetime without offset shift', () => {
    expect(zonedDateTimeToIso('2026-12-18T14:30', 'UTC')).toBe('2026-12-18T14:30:00.000Z');
  });

  it('handles DST summer vs winter offsets for America/New_York', () => {
    expect(zonedDateTimeToIso('2026-01-15T10:00', 'America/New_York')).toBe('2026-01-15T15:00:00.000Z');
    expect(zonedDateTimeToIso('2026-07-15T10:00', 'America/New_York')).toBe('2026-07-15T14:00:00.000Z');
  });

  it('round-trips UTC Date into zoned datetime-local input and back', () => {
    const original = new Date('2026-12-18T18:45:00.000Z');
    const localInput = toZonedDateTimeInput(original, 'Asia/Kolkata');
    expect(localInput).toBe('2026-12-19T00:15');
    expect(zonedDateTimeToIso(localInput, 'Asia/Kolkata')).toBe(original.toISOString());
  });

  it('returns empty string for invalid datetime input', () => {
    expect(zonedDateTimeToIso('not-a-date', 'Asia/Kolkata')).toBe('');
  });
});
