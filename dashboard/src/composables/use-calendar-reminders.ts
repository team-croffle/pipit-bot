import { ref } from 'vue';

import { fetchJson, postJson, putJson } from '@/api';
import type { CalendarKind } from '@/composables/use-calendar';
import { t } from '@/i18n';
import type { EmbedTemplate } from '@/types';

export type ReminderRule =
  | { type: 'before'; minutesBefore: number }
  | { type: 'day'; daysBefore: number; at: string };

export interface KindReminders {
  enabled: boolean;
  channelId: string | null;
  roleIds: string[];
  rules: ReminderRule[];
  template: EmbedTemplate | null;
}

export interface ReminderSettings {
  channelId: string | null;
  kinds: Record<CalendarKind, KindReminders>;
}

export interface RemindersAnswer {
  settings: ReminderSettings;
  loadError: string | null;
  warnings: Partial<Record<CalendarKind, string>>;
  defaults: Record<CalendarKind, Record<'en' | 'ko', EmbedTemplate>>;
  variables: string[];
  limits: { rules: number; roles: number; daysBefore: number; minutesBefore: number };
}

export interface SentReminder {
  id: number;
  calendarId: string;
  eventId: string;
  ruleKey: string;
  kind: CalendarKind;
  title: string | null;
  dueAt: string;
  claimedAt: string;
  channelId: string | null;
  messageId: string | null;
  outcome: 'pending' | 'sent' | 'failed';
  detail: string | null;
}

export function ruleKey(rule: ReminderRule): string {
  return rule.type === 'before'
    ? `before:${rule.minutesBefore}`
    : `day:${rule.daysBefore}@${rule.at}`;
}

function messageOf(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** The reminder settings, the recent reminders and a test send. */
export function useCalendarReminders() {
  const answer = ref<RemindersAnswer | null>(null);
  const loadError = ref('');
  const busy = ref(false);
  const error = ref('');
  const notice = ref('');
  const testLink = ref<string | null>(null);

  const sent = ref<SentReminder[]>([]);
  const guildId = ref<string | null>(null);
  const sentLoading = ref(true);
  const sentError = ref('');

  async function load(): Promise<void> {
    try {
      answer.value = await fetchJson<RemindersAnswer>('/api/calendar/reminders');
      loadError.value = '';
    } catch (cause) {
      loadError.value = messageOf(cause, t('calendar.reminders.loadFailed'));
    }
  }

  async function loadSent(): Promise<void> {
    sentLoading.value = true;
    try {
      const body = await fetchJson<{ sent: SentReminder[]; guildId: string | null }>(
        '/api/calendar/reminders/sent?limit=30',
      );
      sent.value = body.sent;
      guildId.value = body.guildId;
      sentError.value = '';
    } catch (cause) {
      sentError.value = messageOf(cause, t('calendar.sent.loadFailed'));
    } finally {
      sentLoading.value = false;
    }
  }

  async function save(settings: ReminderSettings): Promise<boolean> {
    busy.value = true;
    error.value = '';
    notice.value = '';
    testLink.value = null;
    try {
      answer.value = await putJson<RemindersAnswer>('/api/calendar/reminders', settings);
      notice.value = t('calendar.reminders.saved');
      return true;
    } catch (cause) {
      error.value = messageOf(cause, t('features.setFailed'));
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function test(kind: CalendarKind): Promise<void> {
    busy.value = true;
    error.value = '';
    notice.value = '';
    testLink.value = null;
    try {
      const result = await postJson<{ url: string | null }>('/api/calendar/reminders/test', {
        kind,
      });
      notice.value = t('calendar.reminders.testSent');
      testLink.value = result.url;
    } catch (cause) {
      error.value = messageOf(cause, t('features.setFailed'));
    } finally {
      busy.value = false;
    }
  }

  return {
    answer,
    loadError,
    busy,
    error,
    notice,
    testLink,
    sent,
    guildId,
    sentLoading,
    sentError,
    load,
    loadSent,
    save,
    test,
  };
}
