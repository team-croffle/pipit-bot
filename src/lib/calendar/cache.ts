import { container } from '@sapphire/framework';

import { isEnabled, onFeatureChange } from '../features.js';
import {
  CalendarReadError,
  readCalendarEvents,
  readCalendarInfo,
  type CalendarEvent,
  type CalendarProblem,
} from './google.js';
import {
  getCalendarSettings,
  onCalendarSettingsChange,
  type CalendarEntry,
  type CalendarKind,
} from './settings.js';

/**
 * The team's upcoming events, read from Google every few minutes and kept in memory.
 *
 * WHY a cache and not a request per question: the dashboard, `/calendar` and the
 * reminders built on this all ask often, and Google's answer changes rarely. Reading on a
 * timer keeps every answer instant and the request count flat however often people ask.
 *
 * WHY no table: Google holds the events; a copy in the database would only go stale.
 * After a restart the cache fills again within seconds.
 *
 * A calendar that fails keeps its last events and says why — a short outage at Google
 * should not empty the list — and one failing calendar never holds up the others.
 */

export type CalendarStatus = 'unknown' | 'ok' | CalendarProblem;

interface CalendarState {
  status: CalendarStatus;
  name: string | null;
  timeZone: string | null;
  checkedAt: number | null;
  error: string | null;
  events: CalendarEvent[];
}

export interface CalendarStatusView extends CalendarEntry {
  name: string | null;
  status: CalendarStatus;
  error: string | null;
  checkedAt: number | null;
}

export interface UpcomingEvent extends CalendarEvent {
  kind: CalendarKind;
  /** The entry's label, else the calendar's own name. */
  calendarName: string;
}

export const WINDOW_DAYS = 30;
const REFRESH_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const states = new Map<string, CalendarState>();
let timer: NodeJS.Timeout | undefined;
let running: Promise<void> | undefined;
let again = false;
let watching = false;

function blank(): CalendarState {
  return {
    status: 'unknown',
    name: null,
    timeZone: null,
    checkedAt: null,
    error: null,
    events: [],
  };
}

async function readOne(entry: CalendarEntry, from: Date, to: Date): Promise<void> {
  const before = states.get(entry.id) ?? blank();
  let next: CalendarState;
  try {
    const info = await readCalendarInfo(entry.id);
    const events = await readCalendarEvents(entry.id, from, to);
    next = { ...info, status: 'ok', checkedAt: Date.now(), error: null, events };
  } catch (error) {
    const problem = error instanceof CalendarReadError ? error.problem : 'unavailable';
    const message = error instanceof Error ? error.message : String(error);
    next = { ...before, status: problem, checkedAt: Date.now(), error: message };
  }

  if (next.status !== before.status) {
    const line = `[calendar] ${entry.id}: ${next.status}${next.error ? ` — ${next.error}` : ''}`;
    if (next.status === 'ok') {
      container.logger?.info(line);
    } else {
      container.logger?.warn(line);
    }
  }
  states.set(entry.id, next);
}

async function readAll(): Promise<void> {
  const { calendars } = getCalendarSettings();
  // Calendars no longer in the settings are forgotten.
  for (const id of states.keys()) {
    if (!calendars.some((entry) => entry.id === id)) {
      states.delete(id);
    }
  }
  if (!isEnabled('calendar')) {
    states.clear();
    return;
  }

  const from = new Date(Date.now() - DAY_MS);
  const to = new Date(Date.now() + WINDOW_DAYS * DAY_MS);
  await Promise.all(calendars.map((entry) => readOne(entry, from, to)));
}

/**
 * Reads every calendar now. A call while a read is running waits for it and then reads
 * once more, so a settings change is never answered with the calendars from before it.
 */
export function refreshCalendars(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }

  running = (async () => {
    try {
      do {
        again = false;
        await readAll();
      } while (again);
    } catch (error) {
      container.logger?.error('[calendar] refresh failed:', error);
    } finally {
      running = undefined;
      schedule();
    }
  })();
  return running;
}

function schedule(): void {
  if (!watching) {
    return;
  }
  clearTimeout(timer);
  timer = setTimeout(() => void refreshCalendars(), REFRESH_MS);
  timer.unref();
}

/** Starts the timer and reads at once; settings and switch changes read again. */
export function startCalendarWatch(): void {
  if (watching) {
    return;
  }
  watching = true;
  onCalendarSettingsChange(() => void refreshCalendars());
  onFeatureChange((feature) => {
    if (feature === 'calendar') {
      void refreshCalendars();
    }
  });
  void refreshCalendars();
}

export function stopCalendarWatch(): void {
  watching = false;
  clearTimeout(timer);
}

export function calendarStatuses(): CalendarStatusView[] {
  return getCalendarSettings().calendars.map((entry) => {
    const state = states.get(entry.id) ?? blank();
    return {
      ...entry,
      name: state.name,
      status: state.status,
      error: state.error,
      checkedAt: state.checkedAt,
    };
  });
}

/** `YYYY-MM-DD` of an instant in a time zone. */
export function dateIn(timeZone: string, at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

export interface UpcomingQuery {
  /** Whole days from today (in the settings' time zone), today included. */
  days: number;
  kinds?: CalendarKind[];
  now?: Date;
}

/**
 * Events from the start of today to the end of the last day asked for, in the settings'
 * time zone, earliest first; all-day events first within a day.
 */
export function upcomingEvents(query: UpcomingQuery): UpcomingEvent[] {
  const { calendars, timeZone } = getCalendarSettings();
  const now = query.now ?? new Date();
  const days = Math.max(1, Math.min(WINDOW_DAYS, Math.floor(query.days)));
  const firstDay = dateIn(timeZone, now);
  const afterLastDay = addDays(firstDay, days);

  const events: UpcomingEvent[] = [];
  for (const entry of calendars) {
    if (query.kinds && !query.kinds.includes(entry.kind)) {
      continue;
    }
    const state = states.get(entry.id);
    for (const event of state?.events ?? []) {
      const startDay = event.allDay ? event.start : dateIn(timeZone, new Date(event.start));
      const ended = event.allDay ? event.end <= firstDay : Date.parse(event.end) <= now.getTime();
      if (ended || startDay >= afterLastDay) {
        continue;
      }
      events.push({
        ...event,
        kind: entry.kind,
        calendarName: entry.label ?? state?.name ?? entry.id,
      });
    }
  }

  const key = (event: UpcomingEvent) =>
    event.allDay
      ? `${event.start}T00`
      : `${dateIn(timeZone, new Date(event.start))}T01${event.start}`;
  return events.toSorted((a, b) => key(a).localeCompare(key(b)));
}

/** Adds whole days to a `YYYY-MM-DD` date. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Empties the cache — for local checks only. */
export function resetCalendarCacheForChecks(): void {
  states.clear();
}
