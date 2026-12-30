import { container } from '@sapphire/framework';

import { getConfiguredGuild } from '../discord-guild.js';
import { isEnabled, onFeatureChange } from '../features.js';
import { calendarStatuses, upcomingEvents } from './cache.js';
import { dueReminders, type DueReminder } from './reminder-plan.js';
import {
  getReminderSettings,
  onReminderSettingsChange,
  REMINDER_LIMITS,
} from './reminder-settings.js';
import { claimReminder, finishReminder } from './sent-store.js';
import { getCalendarSettings } from './settings.js';

/**
 * Sends calendar reminders when they fall due: a tick at the top of every minute, one at
 * start (to catch up on what came due while the bot was down) and one whenever the
 * reminder settings change.
 *
 * WHY every minute and not a timer per reminder: events come and go with every read of
 * the calendars, and a minute's lateness on "10 minutes before" costs nothing. One tick
 * that asks "what is due now?" cannot fall out of step with the cache.
 *
 * Nothing is claimed while Discord is not connected (at start, or after a lost
 * connection): a claimed reminder that fails is not tried again, so it would be lost. The
 * next tick finds it still due.
 *
 * Nothing is sent before the calendars have been read once — an empty cache at start is
 * not "no events".
 */

export interface SendResult {
  outcome: 'sent' | 'failed';
  channelId: string | null;
  messageId?: string | null;
  detail?: string | null;
}

export type ReminderSender = (reminder: DueReminder) => Promise<SendResult>;

let sender: ReminderSender | null = null;
let timer: NodeJS.Timeout | undefined;
let running: Promise<number> | undefined;
let watching = false;

/** Sends what is due now; returns how many were sent or failed (not skipped). */
export async function runReminders(now = new Date()): Promise<number> {
  if (!sender || !isEnabled('calendar')) {
    return 0;
  }
  const statuses = calendarStatuses();
  // No calendar, or none read yet (every() is true for an empty list too).
  if (statuses.every((status) => status.status === 'unknown')) {
    return 0;
  }

  const due = dueReminders({
    // Today plus the furthest a rule looks ahead, and a day to spare.
    events: upcomingEvents({ days: REMINDER_LIMITS.daysBefore + 2, now }),
    settings: getReminderSettings(),
    timeZone: getCalendarSettings().timeZone,
    now,
  });

  let handled = 0;
  for (const reminder of due) {
    if (!getConfiguredGuild()) {
      break;
    }
    const id = await claimReminder({
      calendarId: reminder.event.calendarId,
      eventId: reminder.event.id,
      ruleKey: reminder.ruleKey,
      occurrence: reminder.event.start,
      kind: reminder.event.kind,
      title: reminder.event.title,
      dueAt: reminder.dueAt.toISOString(),
    });
    if (id === null) {
      continue;
    }

    let result: SendResult;
    try {
      result = await sender(reminder);
    } catch (error) {
      result = {
        outcome: 'failed',
        channelId: null,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
    await finishReminder(id, result);
    handled++;
    if (result.outcome === 'failed') {
      container.logger?.warn(
        `[calendar] reminder for ${reminder.event.calendarId}/${reminder.event.id} failed: ${result.detail ?? 'unknown'}`,
      );
    }
  }
  return handled;
}

function tick(): void {
  running ??= runReminders()
    .catch((error: unknown) => {
      container.logger?.warn('[calendar] reminders could not run:', error);
      return 0;
    })
    .finally(() => {
      running = undefined;
    });
}

function arm(): void {
  if (!watching) {
    return;
  }
  clearTimeout(timer);
  // A second past the top of the next minute, so "09:00" goes out at 09:00.
  const delay = 60_000 - (Date.now() % 60_000) + 1000;
  timer = setTimeout(() => {
    tick();
    arm();
  }, delay);
  timer.unref();
}

/** Starts the minute tick with the function that posts a reminder. */
export function startReminderSchedule(send: ReminderSender): void {
  sender = send;
  if (watching) {
    return;
  }
  watching = true;
  onReminderSettingsChange(() => tick());
  onFeatureChange((feature, on) => {
    if (feature === 'calendar' && on) {
      tick();
    }
  });
  tick();
  arm();
}

export function stopReminderSchedule(): void {
  watching = false;
  clearTimeout(timer);
}

/** Sets the sender without starting the tick — for local checks only. */
export function setReminderSenderForChecks(send: ReminderSender | null): void {
  sender = send;
}
