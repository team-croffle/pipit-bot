import { container } from '@sapphire/framework';
import { desc, eq, lt } from 'drizzle-orm';

import { getDb } from '../db/client.js';
import { calendarRemindersSent } from '../db/schema.js';
import type { CalendarKind } from './settings.js';

/**
 * Which calendar reminders went out (`calendar_reminders_sent`).
 *
 * WHY a reminder is claimed before it is sent: the row's unique key (calendar, event,
 * rule, occurrence) is taken first, and only the caller that took it sends. A restart,
 * a second tick or a settings change that runs the planner again finds the row and
 * stays quiet — the same reminder is never posted twice.
 *
 * WHY a failed send is not tried again: a channel the bot cannot post in would fail
 * every minute until someone fixed it. The failure is recorded with its reason, and the
 * dashboard's recent list is where an operator sees it.
 */

export const SENT_RETENTION_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReminderClaim {
  calendarId: string;
  eventId: string;
  ruleKey: string;
  occurrence: string;
  kind: CalendarKind;
  title: string | null;
  dueAt: string;
}

export type SentOutcome = 'pending' | 'sent' | 'failed';

export interface SentReminder extends ReminderClaim {
  id: number;
  claimedAt: string;
  channelId: string | null;
  messageId: string | null;
  outcome: SentOutcome;
  detail: string | null;
}

/** Takes the reminder; returns its row id, or null when it was already taken. */
export async function claimReminder(claim: ReminderClaim): Promise<number | null> {
  const rows = await getDb()
    .insert(calendarRemindersSent)
    .values({ ...claim, outcome: 'pending' })
    .onConflictDoNothing()
    .returning({ id: calendarRemindersSent.id });
  return rows[0]?.id ?? null;
}

export async function finishReminder(
  id: number,
  result: {
    outcome: Exclude<SentOutcome, 'pending'>;
    channelId: string | null;
    messageId?: string | null;
    detail?: string | null;
  },
): Promise<void> {
  await getDb()
    .update(calendarRemindersSent)
    .set({
      outcome: result.outcome,
      channelId: result.channelId,
      messageId: result.messageId ?? null,
      detail: result.detail ?? null,
    })
    .where(eq(calendarRemindersSent.id, id));
}

/** The most recent first. */
export async function recentReminders(limit = 50): Promise<SentReminder[]> {
  const rows = await getDb()
    .select()
    .from(calendarRemindersSent)
    .orderBy(desc(calendarRemindersSent.claimedAt), desc(calendarRemindersSent.id))
    .limit(Math.max(1, Math.min(200, limit)));
  return rows.map((row) => ({
    id: row.id,
    calendarId: row.calendarId,
    eventId: row.eventId,
    ruleKey: row.ruleKey,
    occurrence: row.occurrence,
    kind: row.kind as CalendarKind,
    title: row.title,
    dueAt: row.dueAt,
    claimedAt: row.claimedAt,
    channelId: row.channelId,
    messageId: row.messageId,
    outcome: row.outcome as SentOutcome,
    detail: row.detail,
  }));
}

/** Removes rows older than the retention period and says how many went. */
export async function sweepSentReminders(now = Date.now()): Promise<number> {
  const oldest = new Date(now - SENT_RETENTION_DAYS * DAY_MS).toISOString();
  const removed = await getDb()
    .delete(calendarRemindersSent)
    .where(lt(calendarRemindersSent.claimedAt, oldest))
    .returning({ id: calendarRemindersSent.id });
  return removed.length;
}

/** Sweeps now and once a day. */
export function startSentReminderRetention(): void {
  const run = () => {
    void sweepSentReminders()
      .then((removed) => {
        if (removed > 0) {
          container.logger.info(`[calendar] removed ${removed} reminder records`);
        }
      })
      .catch((error: unknown) =>
        container.logger.warn('[calendar] could not sweep reminder records:', error),
      );
  };
  run();
  setInterval(run, DAY_MS).unref();
}
