import { ref } from 'vue';

import { fetchJson, postJson, putJson } from '@/api';
import { t } from '@/i18n';

export type CalendarKind = 'birthday' | 'meeting' | 'release' | 'team';
export type CalendarStatus = 'unknown' | 'ok' | 'not-shared' | 'invalid-key' | 'unavailable';

export interface CalendarEntry {
  id: string;
  kind: CalendarKind;
  label: string | null;
}

export interface CalendarSettings {
  calendars: CalendarEntry[];
  timeZone: string;
}

export interface CalendarStatusView extends CalendarEntry {
  name: string | null;
  status: CalendarStatus;
  error: string | null;
  checkedAt: number | null;
}

export interface CalendarOverview {
  configured: boolean;
  serviceAccountEmail: string | null;
  enabled: boolean;
  settings: CalendarSettings;
  loadError: string | null;
  calendars: CalendarStatusView[];
  kinds: CalendarKind[];
  windowDays: number;
}

export interface CalendarEvent {
  id: string;
  calendarId: string;
  kind: CalendarKind;
  calendarName: string;
  title: string | null;
  /** An ISO instant, or a `YYYY-MM-DD` date for an all-day event (`end` exclusive). */
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  link: string | null;
}

export const MAX_CALENDARS = 20;

function messageOf(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/**
 * The calendar page's data: the connection and the registered calendars (one answer),
 * and the upcoming events (another, so switching the period does not reload the rest).
 */
export function useCalendar() {
  const overview = ref<CalendarOverview | null>(null);
  const loadError = ref('');
  const busy = ref(false);
  const error = ref('');
  const notice = ref('');

  const events = ref<CalendarEvent[]>([]);
  const eventsZone = ref('');
  const eventsLoading = ref(true);
  const eventsError = ref('');

  async function load(): Promise<void> {
    try {
      overview.value = await fetchJson<CalendarOverview>('/api/calendar');
      loadError.value = '';
    } catch (cause) {
      loadError.value = messageOf(cause, t('calendar.loadFailed'));
    }
  }

  async function loadEvents(days: number, kind: CalendarKind | null): Promise<void> {
    eventsLoading.value = true;
    try {
      const query = new URLSearchParams({ days: String(days) });
      if (kind) {
        query.set('kind', kind);
      }
      const body = await fetchJson<{ timeZone: string; events: CalendarEvent[] }>(
        `/api/calendar/events?${query.toString()}`,
      );
      events.value = body.events;
      eventsZone.value = body.timeZone;
      eventsError.value = '';
    } catch (cause) {
      eventsError.value = messageOf(cause, t('calendar.events.loadFailed'));
    } finally {
      eventsLoading.value = false;
    }
  }

  async function act(run: () => Promise<CalendarOverview>, done: string): Promise<boolean> {
    busy.value = true;
    error.value = '';
    notice.value = '';
    try {
      overview.value = await run();
      notice.value = done;
      return true;
    } catch (cause) {
      error.value = messageOf(cause, t('features.setFailed'));
      return false;
    } finally {
      busy.value = false;
    }
  }

  function save(settings: CalendarSettings): Promise<boolean> {
    return act(
      () => putJson<CalendarOverview>('/api/calendar/settings', settings),
      t('calendar.calendars.saved'),
    );
  }

  function refresh(): Promise<boolean> {
    return act(
      () => postJson<CalendarOverview>('/api/calendar/refresh'),
      t('calendar.calendars.refreshed'),
    );
  }

  return {
    overview,
    loadError,
    busy,
    error,
    notice,
    events,
    eventsZone,
    eventsLoading,
    eventsError,
    load,
    loadEvents,
    save,
    refresh,
  };
}
