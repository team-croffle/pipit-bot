import { JWT } from 'google-auth-library';

import type { GoogleServiceAccountConfig } from '../env-google.js';

/**
 * Reads Google calendars through the Calendar REST API as the service account.
 *
 * WHY two plain requests instead of the generated Google client: the bot needs a
 * calendar's name and its events, nothing else, and the full client is a very large
 * dependency for that. `google-auth-library` signs the service account in; `fetch` does
 * the rest.
 *
 * Only the fields the bot shows are requested — never an event's description or its
 * attendees, which can hold personal details nobody asked the bot to copy.
 */

const API = 'https://www.googleapis.com/calendar/v3';
const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const EVENT_FIELDS = 'items(id,status,summary,start,end,location,htmlLink),nextPageToken';
const PAGE_SIZE = 250;
/** 1000 events in the window is far past any team calendar; the rest is left out. */
const MAX_PAGES = 4;
const TIMEOUT_MS = 15_000;

/** Why a calendar could not be read — what the dashboard tells the operator to fix. */
export type CalendarProblem = 'not-shared' | 'invalid-key' | 'unavailable';

export class CalendarReadError extends Error {
  public constructor(
    public readonly problem: CalendarProblem,
    message: string,
  ) {
    super(message);
  }
}

export interface CalendarInfo {
  name: string;
  timeZone: string | null;
}

/**
 * One event as the bot keeps it. A timed event's `start`/`end` are ISO instants; an
 * all-day event's are dates (`YYYY-MM-DD`, `end` exclusive, as Google gives them) —
 * turning those into instants would move them a day in some time zones.
 */
export interface CalendarEvent {
  id: string;
  calendarId: string;
  title: string | null;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  link: string | null;
}

export interface CalendarTransport {
  token(): Promise<string>;
  fetch: typeof fetch;
}

let account: GoogleServiceAccountConfig | null = null;
let client: JWT | null = null;
let override: CalendarTransport | null = null;

export function setCalendarAccount(next: GoogleServiceAccountConfig | null): void {
  account = next;
  client = null;
}

export function hasCalendarAccount(): boolean {
  return account !== null || override !== null;
}

/** Replaces Google with a stand-in — for local checks only. */
export function setCalendarTransportForChecks(transport: CalendarTransport | null): void {
  override = transport;
}

async function token(): Promise<string> {
  if (override) {
    return override.token();
  }
  if (!account) {
    throw new CalendarReadError('invalid-key', 'No service account is configured');
  }

  client ??= new JWT({ email: account.clientEmail, key: account.privateKey, scopes: [SCOPE] });
  try {
    const { token: value } = await client.getAccessToken();
    if (!value) {
      throw new Error('Google returned no access token');
    }
    return value;
  } catch (error) {
    // A refused key answers 400/401 from the token endpoint; anything else is the network.
    const status = (error as { response?: { status?: number } }).response?.status;
    const detail = error instanceof Error ? error.message : String(error);
    throw new CalendarReadError(
      status === 400 || status === 401 ? 'invalid-key' : 'unavailable',
      `Could not sign in as the service account: ${detail}`,
    );
  }
}

async function get(path: string, params: Record<string, string> = {}): Promise<unknown> {
  const url = new URL(`${API}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const bearer = await token();
  let response: Response;
  try {
    response = await (override?.fetch ?? fetch)(url, {
      headers: { authorization: `Bearer ${bearer}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CalendarReadError('unavailable', `Google Calendar could not be reached: ${detail}`);
  }

  if (response.ok) {
    return response.json();
  }

  // Google answers 404 for a calendar the account cannot see, as well as for a wrong id.
  const problem: CalendarProblem =
    response.status === 403 || response.status === 404
      ? 'not-shared'
      : response.status === 401
        ? 'invalid-key'
        : 'unavailable';
  throw new CalendarReadError(problem, `Google Calendar answered ${response.status}`);
}

const calendarPath = (id: string) => `/calendars/${encodeURIComponent(id)}`;

export async function readCalendarInfo(id: string): Promise<CalendarInfo> {
  const body = (await get(calendarPath(id), { fields: 'summary,timeZone' })) as {
    summary?: unknown;
    timeZone?: unknown;
  };
  return {
    name: typeof body.summary === 'string' ? body.summary : id,
    timeZone: typeof body.timeZone === 'string' ? body.timeZone : null,
  };
}

interface RawTime {
  date?: unknown;
  dateTime?: unknown;
}

interface RawEvent {
  id?: unknown;
  status?: unknown;
  summary?: unknown;
  start?: RawTime;
  end?: RawTime;
  location?: unknown;
  htmlLink?: unknown;
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

export function normalizeEvent(calendarId: string, raw: RawEvent): CalendarEvent | null {
  const id = text(raw.id);
  if (!id || raw.status === 'cancelled') {
    return null;
  }

  const startDate = text(raw.start?.date);
  const endDate = text(raw.end?.date);
  if (startDate) {
    return {
      id,
      calendarId,
      title: text(raw.summary),
      start: startDate,
      end: endDate ?? startDate,
      allDay: true,
      location: text(raw.location),
      link: text(raw.htmlLink),
    };
  }

  const start = Date.parse(String(raw.start?.dateTime));
  const end = Date.parse(String(raw.end?.dateTime));
  if (Number.isNaN(start)) {
    return null;
  }

  return {
    id,
    calendarId,
    title: text(raw.summary),
    start: new Date(start).toISOString(),
    end: new Date(Number.isNaN(end) ? start : end).toISOString(),
    allDay: false,
    location: text(raw.location),
    link: text(raw.htmlLink),
  };
}

/**
 * Events touching [from, to). `singleEvents` has Google expand repeating events, so a
 * yearly birthday arrives as this year's occurrence.
 */
export async function readCalendarEvents(
  id: string,
  from: Date,
  to: Date,
): Promise<CalendarEvent[]> {
  const events: CalendarEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = (await get(`${calendarPath(id)}/events`, {
      singleEvents: 'true',
      orderBy: 'startTime',
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      maxResults: String(PAGE_SIZE),
      fields: EVENT_FIELDS,
      ...(pageToken ? { pageToken } : {}),
    })) as { items?: unknown; nextPageToken?: unknown };

    for (const item of Array.isArray(body.items) ? (body.items as RawEvent[]) : []) {
      const event = normalizeEvent(id, item);
      if (event) {
        events.push(event);
      }
    }

    pageToken = text(body.nextPageToken) ?? undefined;
    if (!pageToken) {
      break;
    }
  }
  return events;
}
