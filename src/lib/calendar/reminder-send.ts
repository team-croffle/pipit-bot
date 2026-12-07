import type { MessageCreateOptions } from 'discord.js';

import { getConfiguredGuild } from '../discord-guild.js';
import { describeUnmentionableRoles } from '../github/role-mentions.js';
import { translator } from '../i18n/index.js';
import { messageLanguage } from '../i18n/settings.js';
import { addDays, dateIn, type UpcomingEvent } from './cache.js';
import type { DueReminder } from './reminder-plan.js';
import type { SendResult } from './reminder-scheduler.js';
import { getReminderSettings, type ReminderSettings } from './reminder-settings.js';
import { defaultReminderTemplate, reminderValues, renderReminder } from './reminder-template.js';
import { getCalendarSettings, type CalendarKind } from './settings.js';

/**
 * Posts a calendar reminder to its kind's channel (or the default one).
 *
 * WHY mentions go in the plain line with an explicit allow list: Discord raises no
 * notification for a mention inside an embed, and `allowedMentions` limited to the
 * chosen roles means nothing else in the message — an operator's template included —
 * can ping anyone. A role that cannot be mentioned still gets the message; the reason
 * is kept with the record.
 *
 * A test send (the dashboard's button) uses a made-up event and writes the roles as
 * plain `@name` text with no mentions allowed, so trying the wording never pings anyone.
 */

type Post = (channelId: string, options: MessageCreateOptions) => Promise<string>;

let post: Post = async (channelId, options) => {
  const channel = getConfiguredGuild()?.channels.cache.get(channelId);
  if (!channel) {
    throw new Error('The reminder channel no longer exists.');
  }
  if (!channel.isSendable()) {
    throw new Error('The bot cannot post in the reminder channel.');
  }
  const message = await channel.send(options);
  return message.id;
};

function channelFor(settings: ReminderSettings, kind: CalendarKind): string | null {
  return settings.kinds[kind].channelId ?? settings.channelId;
}

function compose(
  event: UpcomingEvent,
  settings: ReminderSettings,
  mentions: string,
  now: Date,
): MessageCreateOptions {
  const language = messageLanguage('calendar');
  const template =
    settings.kinds[event.kind].template ?? defaultReminderTemplate(event.kind, language);
  const values = reminderValues({
    event,
    timeZone: getCalendarSettings().timeZone,
    language,
    mentions,
    now,
  });
  const { content, embed } = renderReminder(template, values);
  if (!content && !embed) {
    throw new Error('The reminder template renders nothing.');
  }
  return {
    ...(content ? { content } : {}),
    ...(embed ? { embeds: [embed] } : {}),
  };
}

export async function sendReminder(reminder: DueReminder, now = new Date()): Promise<SendResult> {
  const settings = getReminderSettings();
  const channelId = channelFor(settings, reminder.event.kind);
  if (!channelId) {
    return { outcome: 'failed', channelId: null, detail: 'No reminder channel is set.' };
  }

  const roleIds = settings.kinds[reminder.event.kind].roleIds;
  const options = compose(
    reminder.event,
    settings,
    roleIds.map((id) => `<@&${id}>`).join(' '),
    now,
  );
  options.allowedMentions = { parse: [], roles: roleIds };

  const guild = getConfiguredGuild();
  const channel = guild?.channels.cache.get(channelId);
  const unmentionable =
    guild && channel && roleIds.length > 0
      ? describeUnmentionableRoles(guild, channel, roleIds)
      : undefined;

  try {
    const messageId = await post(channelId, options);
    return { outcome: 'sent', channelId, messageId, detail: unmentionable ?? null };
  } catch (error) {
    return {
      outcome: 'failed',
      channelId,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/** A made-up event of a kind, an hour from now (all-day: today), for a test send. */
export function sampleEvent(kind: CalendarKind, now = new Date()): UpcomingEvent {
  const t = translator(messageLanguage('calendar'), 'calendar');
  const allDay = kind === 'birthday';
  const today = dateIn(getCalendarSettings().timeZone, now);
  const start = new Date(now.getTime() + 60 * 60_000);
  return {
    id: 'sample',
    calendarId: 'sample',
    kind,
    calendarName: t('sampleNote'),
    title: t('sampleTitle'),
    start: allDay ? today : start.toISOString(),
    end: allDay ? addDays(today, 1) : new Date(start.getTime() + 60 * 60_000).toISOString(),
    allDay,
    location: allDay ? null : t('sampleLocation'),
    link: null,
  };
}

/**
 * Sends the kind's wording with a sample event and fake mentions; returns where it went
 * or why it could not.
 */
export async function sendTestReminder(
  kind: CalendarKind,
  settings: ReminderSettings = getReminderSettings(),
): Promise<{ ok: true; channelId: string; messageId: string } | { ok: false; error: string }> {
  const channelId = channelFor(settings, kind);
  if (!channelId) {
    return { ok: false, error: 'Choose a channel for this kind, or a default channel, first.' };
  }
  const guild = getConfiguredGuild();
  const names = settings.kinds[kind].roleIds.map(
    (id) => `@${guild?.roles.cache.get(id)?.name ?? 'role'}`,
  );
  try {
    const options = compose(sampleEvent(kind), settings, names.join(' '), new Date());
    options.allowedMentions = { parse: [] };
    const messageId = await post(channelId, options);
    return { ok: true, channelId, messageId };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Replaces the Discord send — for local checks only. */
export function setReminderPostForChecks(next: Post): void {
  post = next;
}
