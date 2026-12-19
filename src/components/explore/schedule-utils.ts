import type { ScheduleDay, ScheduleItem } from '@/types';

export interface ScheduleTimeSlot {
  key: string;
  timeLabel: string;
  minutes: number | null;
  items: ScheduleItem[];
  allDone: boolean;
  allPaused: boolean;
  isNext: boolean;
}

export interface DayTabParts {
  abbr: string;
  dateNum: string;
  shortLabel: string;
}

export function parseTimeMinutes(time?: string): number | null {
  if (!time) return null;
  const match = time.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(mins)) return null;
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

export function normalizeTimeLabel(time?: string): string {
  const minutes = parseTimeMinutes(time);
  if (minutes === null) return '--:--';
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function sortScheduleItems(items: ScheduleItem[]): ScheduleItem[] {
  return [...items].sort((a, b) => {
    const minA = parseTimeMinutes(a.time);
    const minB = parseTimeMinutes(b.time);

    if (minA !== null && minB !== null && minA !== minB) {
      return minA - minB;
    }
    if (minA !== null && minB === null) return -1;
    if (minA === null && minB !== null) return 1;

    const tsA = typeof a.timestamp === 'number' && Number.isFinite(a.timestamp) ? a.timestamp : null;
    const tsB = typeof b.timestamp === 'number' && Number.isFinite(b.timestamp) ? b.timestamp : null;
    if (tsA !== null && tsB !== null && tsA !== tsB) {
      return tsA - tsB;
    }
    if (tsA !== null && tsB === null) return -1;
    if (tsA === null && tsB !== null) return 1;

    return (a.title || '').localeCompare(b.title || '', 'it', { sensitivity: 'base' });
  });
}

export function groupScheduleItemsByTime(
  items: ScheduleItem[],
  isToday = false
): ScheduleTimeSlot[] {
  const sorted = sortScheduleItems(items);
  const slotMap = new Map<string, ScheduleTimeSlot>();

  for (const item of sorted) {
    const minutes = parseTimeMinutes(item.time);
    const timeLabel = normalizeTimeLabel(item.time);
    const key = minutes !== null ? timeLabel : 'tbd';

    let slot = slotMap.get(key);
    if (!slot) {
      slot = {
        key,
        timeLabel,
        minutes,
        items: [],
        allDone: true,
        allPaused: true,
        isNext: false,
      };
      slotMap.set(key, slot);
    }
    slot.items.push(item);
    if (!item.isDone) slot.allDone = false;
    if (!item.isPause) slot.allPaused = false;
  }

  const slots = Array.from(slotMap.values());

  if (isToday) {
    const nextSlot = slots.find(
      (slot) => slot.minutes !== null && !slot.allDone && !slot.allPaused
    );
    if (nextSlot) {
      nextSlot.isNext = true;
    }
  }

  return slots;
}

export function formatDayTabParts(day: ScheduleDay): DayTabParts {
  const rawName = (day.dayName || day.dayId || '').trim();
  const abbr = rawName.slice(0, 3).toUpperCase();
  const dateNum = (day.dayLabel || '').trim().split(/\s+/)[0] || '';
  return {
    abbr,
    dateNum,
    shortLabel: dateNum ? `${abbr} ${dateNum}` : abbr,
  };
}

export function formatCountdown(targetTimestamp?: number, nowMs = Date.now()): string | null {
  if (!targetTimestamp || !Number.isFinite(targetTimestamp)) return null;
  const targetMs =
    targetTimestamp < 1_000_000_000_000 ? targetTimestamp * 1000 : targetTimestamp;
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (diffSec === 0) return 'IN USCITA ORA';

  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const hms = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return days > 0 ? `${days}G ${hms}` : hms;
}

export function getScheduleItemStatusLabel(
  item: ScheduleItem,
  isNextSlot = false
): string {
  if (item.isDone) return 'USCITO';
  if (item.isPause) return 'IN PAUSA';

  const rawStatus = (item.status || '').trim().toUpperCase();
  const isRedundantTimeLabel = /^ALLE\s+\d{1,2}:\d{2}$/i.test(rawStatus);
  if (rawStatus && !isRedundantTimeLabel) {
    return rawStatus;
  }
  return isNextSlot ? 'PROSSIMO' : 'IN ARRIVO';
}

export function getDaySummaryCounts(items: ScheduleItem[]): {
  done: number;
  upcoming: number;
  paused: number;
} {
  let done = 0;
  let upcoming = 0;
  let paused = 0;
  for (const item of items) {
    if (item.isDone) done += 1;
    else if (item.isPause) paused += 1;
    else upcoming += 1;
  }
  return { done, upcoming, paused };
}
