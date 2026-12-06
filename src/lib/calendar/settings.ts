import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { container } from '@sapphire/framework';

import { dataDir } from '../constants.js';
import { loadSettingsFile } from '../settings-file.js';
import { isTimeZone } from '../time-zone.js';

/**
 * The calendar settings (`data/calendar-settings.json`): which Google calendars the bot
 * reads, and what kind of events each one holds.
 *
 * WHY the kind belongs to a calendar, not to each event: the reminders built on this
 * (birthdays, meetings, release dates, team events) need to tell events apart, and a
 * calendar per kind is something the team already sees and controls in Google. Rules on
 * titles or colours would misfile events without anyone noticing.
 *
 * `timeZone` decides what "today" is for all-day events and how times are shown.
 */

export const CALENDAR_KINDS = ['birthday', 'meeting', 'release', 'team'] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

export interface CalendarEntry {
  /** The Google calendar id, e.g. `…@group.calendar.google.com`. */
  id: string;
  kind: CalendarKind;
  /** Shown instead of the calendar's own name when set. */
  label: string | null;
}

export interface CalendarSettings {
  calendars: CalendarEntry[];
  timeZone: string;
}

export const MAX_CALENDARS = 20;
const MAX_LABEL = 80;
const MAX_ID = 256;

const DEFAULTS: CalendarSettings = { calendars: [], timeZone: 'Asia/Seoul' };

let filePath = join(dataDir, 'calendar-settings.json');
let current: CalendarSettings = empty();
let loadError: string | null = null;
const listeners = new Set<(settings: CalendarSettings) => void>();

function empty(): CalendarSettings {
  return { calendars: [], timeZone: DEFAULTS.timeZone };
}

export function isCalendarKind(value: unknown): value is CalendarKind {
  return typeof value === 'string' && (CALENDAR_KINDS as readonly string[]).includes(value);
}

/**
 * A Google calendar id looks like an address. `primary` and the like are refused: for a
 * service account they would name its own empty calendar, never the team's.
 */
function isCalendarId(value: string): boolean {
  return value.length <= MAX_ID && /^[^\s@]+@[^\s@]+$/.test(value);
}

/** Checks a whole settings object; returns what is wrong, or the settings. */
export function validateCalendarSettings(raw: unknown): CalendarSettings | string {
  if (typeof raw !== 'object' || raw === null) {
    return 'Expected an object';
  }

  const value = raw as { calendars?: unknown; timeZone?: unknown };
  if (!Array.isArray(value.calendars)) {
    return 'calendars must be a list';
  }
  if (value.calendars.length > MAX_CALENDARS) {
    return `At most ${MAX_CALENDARS} calendars`;
  }
  if (!isTimeZone(value.timeZone)) {
    return 'timeZone must be an IANA time zone such as Asia/Seoul';
  }

  const calendars: CalendarEntry[] = [];
  const seen = new Set<string>();
  for (const item of value.calendars as unknown[]) {
    const entry = (typeof item === 'object' && item !== null ? item : {}) as Record<
      string,
      unknown
    >;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!isCalendarId(id)) {
      return `"${id}" is not a calendar id — it looks like name@group.calendar.google.com`;
    }
    if (!isCalendarKind(entry.kind)) {
      return `kind must be one of ${CALENDAR_KINDS.join(', ')}`;
    }
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    if (label.length > MAX_LABEL) {
      return `A label is at most ${MAX_LABEL} characters`;
    }
    // The same calendar twice would post every event twice; the first one wins.
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    calendars.push({ id, kind: entry.kind, label: label || null });
  }

  return { calendars, timeZone: value.timeZone };
}

function parse(raw: unknown): CalendarSettings {
  // A hand-edited file may leave keys out; what is there must still be right.
  const merged = { ...DEFAULTS, ...(typeof raw === 'object' && raw !== null ? raw : {}) };
  const checked = validateCalendarSettings(merged);
  if (typeof checked === 'string') {
    throw new Error(checked);
  }
  return checked;
}

export async function loadCalendarSettings(): Promise<CalendarSettings> {
  const loaded = await loadSettingsFile({
    path: filePath,
    label: 'Calendar settings',
    parse,
    empty,
  });
  current = loaded.value;
  loadError = loaded.error;
  return getCalendarSettings();
}

export function getCalendarSettings(): CalendarSettings {
  return {
    calendars: current.calendars.map((entry) => ({ ...entry })),
    timeZone: current.timeZone,
  };
}

export function getCalendarSettingsLoadError(): string | null {
  return loadError;
}

export async function saveCalendarSettings(next: CalendarSettings): Promise<CalendarSettings> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  current = { calendars: next.calendars.map((entry) => ({ ...entry })), timeZone: next.timeZone };
  loadError = null;

  const settings = getCalendarSettings();
  for (const listener of listeners) {
    try {
      listener(settings);
    } catch (error) {
      container.logger?.warn('[calendar] a settings listener failed:', error);
    }
  }
  return settings;
}

/** Told after every save — the event cache reads the calendars again. */
export function onCalendarSettingsChange(
  listener: (settings: CalendarSettings) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Points the settings at another file — for local checks only. */
export function setCalendarSettingsPathForChecks(path: string): void {
  filePath = path;
  current = empty();
  loadError = null;
}
