import type { Hono } from 'hono';

import { sendTestReminder } from '../../lib/calendar/reminder-send.js';
import {
  getReminderSettings,
  getReminderSettingsLoadError,
  parseReminderSettings,
  REMINDER_LIMITS,
  REMINDER_VARIABLES,
  ruleKey,
  saveReminderSettings,
  type ReminderSettings,
} from '../../lib/calendar/reminder-settings.js';
import { defaultReminderTemplate } from '../../lib/calendar/reminder-template.js';
import { recentReminders } from '../../lib/calendar/sent-store.js';
import { CALENDAR_KINDS, isCalendarKind, type CalendarKind } from '../../lib/calendar/settings.js';
import { getConfiguredGuild } from '../../lib/discord-guild.js';
import { describeUnmentionableRoles } from '../../lib/github/role-mentions.js';
import { LANGUAGES } from '../../lib/i18n/index.js';
import { dashboardViewer, dashboardWrite } from '../auth/dashboard.js';
import type { ApiVariables } from '../context.js';

/**
 * The calendar reminders: their settings, what was sent, and a test send.
 *
 * WHY the built-in wording travels with the settings: the template editor shows it as
 * the starting point and the preview, in both languages, so the dashboard never keeps a
 * copy of its own that could drift from what the bot sends.
 */

/** Per kind, why its roles would not be pinged in its channel. */
function mentionWarnings(settings: ReminderSettings): Partial<Record<CalendarKind, string>> {
  const guild = getConfiguredGuild();
  const warnings: Partial<Record<CalendarKind, string>> = {};
  if (!guild) {
    return warnings;
  }
  for (const kind of CALENDAR_KINDS) {
    const entry = settings.kinds[kind];
    const channelId = entry.channelId ?? settings.channelId;
    const channel = channelId ? guild.channels.cache.get(channelId) : undefined;
    if (channel && entry.roleIds.length > 0) {
      const problem = describeUnmentionableRoles(guild, channel, entry.roleIds);
      if (problem) {
        warnings[kind] = problem;
      }
    }
  }
  return warnings;
}

function answer() {
  const settings = getReminderSettings();
  return {
    settings,
    loadError: getReminderSettingsLoadError(),
    warnings: mentionWarnings(settings),
    defaults: Object.fromEntries(
      CALENDAR_KINDS.map((kind) => [
        kind,
        Object.fromEntries(
          LANGUAGES.map((language) => [language, defaultReminderTemplate(kind, language)]),
        ),
      ]),
    ),
    variables: REMINDER_VARIABLES,
    limits: REMINDER_LIMITS,
  };
}

/** What changed, for the audit line — kinds, switches, channels and rules, never wording. */
function describeChange(before: ReminderSettings, after: ReminderSettings): string {
  const parts: string[] = [];
  if (before.channelId !== after.channelId) {
    parts.push(`channel ${after.channelId ?? 'none'}`);
  }
  for (const kind of CALENDAR_KINDS) {
    const was = before.kinds[kind];
    const now = after.kinds[kind];
    const changes: string[] = [];
    if (was.enabled !== now.enabled) {
      changes.push(now.enabled ? 'on' : 'off');
    }
    if (was.channelId !== now.channelId) {
      changes.push(`channel ${now.channelId ?? 'default'}`);
    }
    if (was.roleIds.join() !== now.roleIds.join()) {
      changes.push(`${now.roleIds.length} roles`);
    }
    const rules = now.rules.map(ruleKey).join(',');
    if (was.rules.map(ruleKey).join(',') !== rules) {
      changes.push(`rules ${rules || 'none'}`);
    }
    if (JSON.stringify(was.template) !== JSON.stringify(now.template)) {
      changes.push(now.template ? 'template' : 'built-in wording');
    }
    if (changes.length > 0) {
      parts.push(`${kind}: ${changes.join(' ')}`);
    }
  }
  return parts.join(' · ') || 'unchanged';
}

function parseOrError(raw: unknown): ReminderSettings | string {
  try {
    return parseReminderSettings(raw);
  } catch (error) {
    return error instanceof Error ? error.message : 'The reminder settings are not valid';
  }
}

export function mountCalendarReminderRoutes(app: Hono<{ Variables: ApiVariables }>): void {
  app.get('/api/calendar/reminders', dashboardViewer, (c) => c.json(answer()));

  app.put(
    '/api/calendar/reminders',
    dashboardViewer,
    async (c, next) => {
      const checked = parseOrError(await c.req.json<unknown>().catch(() => null));
      if (typeof checked !== 'string') {
        c.set('auditNote', {
          target: 'calendar',
          detail: describeChange(getReminderSettings(), checked),
        });
      }
      await next();
    },
    dashboardWrite,
    async (c) => {
      const checked = parseOrError(await c.req.json<unknown>().catch(() => null));
      if (typeof checked === 'string') {
        return c.json({ error: checked }, 400);
      }
      await saveReminderSettings(checked);
      return c.json(answer());
    },
  );

  app.get('/api/calendar/reminders/sent', dashboardViewer, async (c) => {
    const limit = Number(c.req.query('limit') ?? 30);
    return c.json({
      sent: await recentReminders(Number.isFinite(limit) ? limit : 30),
      guildId: getConfiguredGuild()?.id ?? null,
    });
  });

  app.post(
    '/api/calendar/reminders/test',
    dashboardViewer,
    async (c, next) => {
      const body = await c.req.json<{ kind?: unknown }>().catch(() => ({}) as { kind?: unknown });
      if (isCalendarKind(body.kind)) {
        c.set('auditNote', { target: body.kind, detail: 'sample event, no mentions' });
      }
      await next();
    },
    dashboardWrite,
    async (c) => {
      const body = await c.req.json<{ kind?: unknown }>().catch(() => ({}) as { kind?: unknown });
      if (!isCalendarKind(body.kind)) {
        return c.json({ error: `kind must be one of ${CALENDAR_KINDS.join(', ')}` }, 400);
      }
      const result = await sendTestReminder(body.kind);
      if (!result.ok) {
        return c.json({ error: result.error }, 409);
      }
      const guildId = getConfiguredGuild()?.id;
      return c.json({
        ...result,
        url: guildId
          ? `https://discord.com/channels/${guildId}/${result.channelId}/${result.messageId}`
          : null,
      });
    },
  );
}
