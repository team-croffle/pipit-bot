import { addDays, type UpcomingEvent } from './cache.js';
import { ruleKey, type ReminderRule, type ReminderSettings } from './reminder-settings.js';

/**
 * Which reminders are due now — a pure function of the events, the settings, the time
 * zone and the clock, so every edge (midnight, catching up, multi-day events) is
 * checked without waiting for the clock.
 *
 * A reminder is due from its moment until the event begins: a timed event until it
 * starts, an all-day event until its first day is over. So a bot that was down at
 * 09:00 still announces today's birthday when it comes back at 11:00, and never
 * announces a meeting that is already under way (the user's choice, 2026-12-08).
 * Whether it already went out is the sent record's question, not this one's.
 */

export interface DueReminder {
  event: UpcomingEvent;
  rule: ReminderRule;
  ruleKey: string;
  /** When it was meant to go out. */
  dueAt: Date;
}

/** The offset of a time zone from UTC at an instant, in milliseconds. */
function zoneOffset(timeZone: string, at: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(at))
      .map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - (at - (at % 1000));
}

/** The instant a wall-clock `YYYY-MM-DD` `HH:MM` names in a time zone. */
export function zonedInstant(date: string, time: string, timeZone: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // Twice: the offset at the guess may differ from the offset at the answer across a
  // daylight-saving change.
  let guess = wall - zoneOffset(timeZone, wall);
  guess = wall - zoneOffset(timeZone, guess);
  return new Date(guess);
}

function dueFor(
  event: UpcomingEvent,
  rule: ReminderRule,
  timeZone: string,
): { dueAt: Date; until: Date } | null {
  if (rule.type === 'before') {
    if (event.allDay) {
      return null;
    }
    const start = Date.parse(event.start);
    return { dueAt: new Date(start - rule.minutesBefore * 60_000), until: new Date(start) };
  }

  if (!event.allDay) {
    return null;
  }
  return {
    dueAt: zonedInstant(addDays(event.start, -rule.daysBefore), rule.at, timeZone),
    until: zonedInstant(addDays(event.start, 1), '00:00', timeZone),
  };
}

export function dueReminders(input: {
  events: UpcomingEvent[];
  settings: ReminderSettings;
  timeZone: string;
  now: Date;
}): DueReminder[] {
  const now = input.now.getTime();
  const due: DueReminder[] = [];
  for (const event of input.events) {
    const kind = input.settings.kinds[event.kind];
    if (!kind?.enabled || !(kind.channelId ?? input.settings.channelId)) {
      continue;
    }
    for (const rule of kind.rules) {
      const window = dueFor(event, rule, input.timeZone);
      if (window && window.dueAt.getTime() <= now && now < window.until.getTime()) {
        due.push({ event, rule, ruleKey: ruleKey(rule), dueAt: window.dueAt });
      }
    }
  }
  return due.toSorted((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
}
