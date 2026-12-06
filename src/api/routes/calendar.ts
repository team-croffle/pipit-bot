import type { Hono } from 'hono';

import {
  WINDOW_DAYS,
  calendarStatuses,
  refreshCalendars,
  upcomingEvents,
} from '../../lib/calendar/cache.js';
import {
  CALENDAR_KINDS,
  getCalendarSettings,
  getCalendarSettingsLoadError,
  isCalendarKind,
  saveCalendarSettings,
  validateCalendarSettings,
  type CalendarSettings,
} from '../../lib/calendar/settings.js';
import { featureAvailability, isEnabled } from '../../lib/features.js';
import { dashboardViewer, dashboardWrite } from '../auth/dashboard.js';
import type { ApiVariables } from '../context.js';

/**
 * The calendar page: whether the service account is there, the registered calendars with
 * how each one reads, the settings, and the upcoming events.
 *
 * WHY the service account's address goes to every viewer: it is what a calendar is
 * shared with, so whoever sets up a calendar needs to copy it. It is not a secret; the
 * key never leaves the environment.
 *
 * Reading works while the calendar is switched off (the page shows what is set up);
 * reading Google again does not.
 */

interface Deps {
  /** The service account address, or null when none is configured. */
  serviceAccountEmail: string | null;
}

function overview(deps: Deps) {
  return {
    configured: featureAvailability().calendar === undefined,
    serviceAccountEmail: deps.serviceAccountEmail,
    enabled: isEnabled('calendar'),
    settings: getCalendarSettings(),
    loadError: getCalendarSettingsLoadError(),
    calendars: calendarStatuses(),
    kinds: CALENDAR_KINDS,
    windowDays: WINDOW_DAYS,
  };
}

/** What changed, for the audit line — ids and kinds only, never event content. */
function describeChange(before: CalendarSettings, after: CalendarSettings): string {
  const was = new Map(before.calendars.map((entry) => [entry.id, entry.kind]));
  const now = new Map(after.calendars.map((entry) => [entry.id, entry.kind]));
  const parts: string[] = [];
  for (const [id, kind] of now) {
    if (!was.has(id)) {
      parts.push(`+${id} (${kind})`);
    } else if (was.get(id) !== kind) {
      parts.push(`${id} ${was.get(id)}→${kind}`);
    }
  }
  for (const id of was.keys()) {
    if (!now.has(id)) {
      parts.push(`-${id}`);
    }
  }
  if (before.timeZone !== after.timeZone) {
    parts.push(after.timeZone);
  }
  return parts.join(' · ') || 'labels';
}

export function mountCalendarRoutes(app: Hono<{ Variables: ApiVariables }>, deps: Deps): void {
  app.get('/api/calendar', dashboardViewer, (c) => c.json(overview(deps)));

  app.get('/api/calendar/events', dashboardViewer, (c) => {
    const days = Number(c.req.query('days') ?? 7);
    if (!Number.isInteger(days) || days < 1 || days > WINDOW_DAYS) {
      return c.json({ error: `days must be a whole number from 1 to ${WINDOW_DAYS}` }, 400);
    }
    const kind = c.req.query('kind');
    if (kind !== undefined && !isCalendarKind(kind)) {
      return c.json({ error: `kind must be one of ${CALENDAR_KINDS.join(', ')}` }, 400);
    }

    const { timeZone } = getCalendarSettings();
    return c.json({
      timeZone,
      events: isEnabled('calendar')
        ? upcomingEvents({ days, kinds: kind ? [kind] : undefined })
        : [],
    });
  });

  // What changed goes on the audit line (the middleware never reads bodies itself).
  app.put(
    '/api/calendar/settings',
    dashboardViewer,
    async (c, next) => {
      const checked = validateCalendarSettings(await c.req.json<unknown>().catch(() => null));
      if (typeof checked !== 'string') {
        c.set('auditNote', {
          target: 'calendar',
          detail: describeChange(getCalendarSettings(), checked),
        });
      }
      await next();
    },
    dashboardWrite,
    async (c) => {
      const checked = validateCalendarSettings(await c.req.json<unknown>().catch(() => null));
      if (typeof checked === 'string') {
        return c.json({ error: checked }, 400);
      }

      await saveCalendarSettings(checked);
      // Wait for the read, so the answer already says whether each calendar is shared.
      await refreshCalendars();
      return c.json(overview(deps));
    },
  );

  app.post('/api/calendar/refresh', dashboardViewer, dashboardWrite, async (c) => {
    if (!isEnabled('calendar')) {
      return c.json({ error: 'The calendar is switched off.' }, 409);
    }
    await refreshCalendars();
    return c.json(overview(deps));
  });
}
