import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { container } from '@sapphire/framework';

import { dataDir } from '../constants.js';
import type { EmbedTemplate } from '../embed/template.js';
import { isEmptyEmbed, parseVariableEmbed } from '../embed/variable-embed.js';
import { loadSettingsFile } from '../settings-file.js';
import { CALENDAR_KINDS, type CalendarKind } from './settings.js';

/**
 * The calendar reminders (`data/calendar-reminders.json`): where each kind of event is
 * announced, who is mentioned, when, and in what words.
 *
 * WHY a file of its own rather than a key of calendar-settings.json: the calendar list
 * and the reminders are saved from different cards, and one card's save must never
 * write the other's stale copy back.
 *
 * WHY rules come in two shapes: a timed event is announced some minutes before it
 * starts ("10 minutes before the meeting"); an all-day event has no start time, so it is
 * announced at a time of day some days before ("09:00 on the day of a birthday").
 *
 * Every kind starts switched off: switched on, it needs a channel, and a reminder
 * landing in a channel nobody chose would be worse than none.
 */

export type ReminderRule =
  | { type: 'before'; minutesBefore: number }
  | { type: 'day'; daysBefore: number; at: string };

export interface KindReminders {
  enabled: boolean;
  /** Overrides the default channel; null uses it. */
  channelId: string | null;
  roleIds: string[];
  rules: ReminderRule[];
  /** null sends the built-in wording in the calendar's message language. */
  template: EmbedTemplate | null;
}

export interface ReminderSettings {
  /** Where every kind posts unless it names its own channel. */
  channelId: string | null;
  kinds: Record<CalendarKind, KindReminders>;
}

/** What a reminder template can say. */
export const REMINDER_VARIABLES = [
  'title',
  'calendar',
  'kind',
  'date',
  'time',
  'when',
  'location',
  'link',
  'mentions',
] as const;
export type ReminderVariable = (typeof REMINDER_VARIABLES)[number];

export const REMINDER_LIMITS = {
  rules: 4,
  roles: 5,
  daysBefore: 7,
  minutesBefore: 1440,
} as const;

const SNOWFLAKE = /^\d{17,20}$/;
const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

const day = (daysBefore: number, at = '09:00'): ReminderRule => ({ type: 'day', daysBefore, at });
const before = (minutesBefore: number): ReminderRule => ({ type: 'before', minutesBefore });

const DEFAULT_RULES: Record<CalendarKind, ReminderRule[]> = {
  birthday: [day(0)],
  meeting: [before(10), day(0)],
  release: [day(1), day(0), before(60)],
  team: [day(1), before(60)],
};

function defaultKind(kind: CalendarKind): KindReminders {
  return {
    enabled: false,
    channelId: null,
    roleIds: [],
    rules: DEFAULT_RULES[kind].map((rule) => ({ ...rule })),
    template: null,
  };
}

export function defaultReminderSettings(): ReminderSettings {
  return {
    channelId: null,
    kinds: Object.fromEntries(CALENDAR_KINDS.map((kind) => [kind, defaultKind(kind)])) as Record<
      CalendarKind,
      KindReminders
    >,
  };
}

/** A stable name for a rule — what the sent-reminder record is keyed by. */
export function ruleKey(rule: ReminderRule): string {
  return rule.type === 'before'
    ? `before:${rule.minutesBefore}`
    : `day:${rule.daysBefore}@${rule.at}`;
}

function parseChannel(value: unknown, label: string): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !SNOWFLAKE.test(value)) {
    throw new Error(`${label} must be a channel id or null`);
  }
  return value;
}

function parseRule(value: unknown, label: string): ReminderRule {
  const row = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  if (row.type === 'before') {
    const minutes = row.minutesBefore;
    if (
      typeof minutes !== 'number' ||
      !Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > REMINDER_LIMITS.minutesBefore
    ) {
      throw new Error(`${label}: minutes before must be 1 to ${REMINDER_LIMITS.minutesBefore}`);
    }
    return before(minutes);
  }
  if (row.type === 'day') {
    const days = row.daysBefore;
    if (
      typeof days !== 'number' ||
      !Number.isInteger(days) ||
      days < 0 ||
      days > REMINDER_LIMITS.daysBefore
    ) {
      throw new Error(`${label}: days before must be 0 to ${REMINDER_LIMITS.daysBefore}`);
    }
    if (typeof row.at !== 'string' || !TIME_OF_DAY.test(row.at)) {
      throw new Error(`${label}: the time must be HH:MM`);
    }
    return day(days, row.at);
  }
  throw new Error(`${label}: a rule is "before" (minutes) or "day" (days and a time)`);
}

function parseKind(
  value: unknown,
  kind: CalendarKind,
  defaultChannel: string | null,
): KindReminders {
  const label = `Reminders for ${kind}`;
  if (value === undefined || value === null) {
    return defaultKind(kind);
  }
  if (typeof value !== 'object') {
    throw new Error(`${label} must be an object`);
  }

  const row = value as Record<string, unknown>;
  const channelId = parseChannel(row.channelId, `${label}: channel`);
  const roleIds = Array.isArray(row.roleIds) ? row.roleIds : [];
  if (roleIds.length > REMINDER_LIMITS.roles) {
    throw new Error(`${label}: at most ${REMINDER_LIMITS.roles} roles`);
  }
  for (const id of roleIds) {
    if (typeof id !== 'string' || !SNOWFLAKE.test(id)) {
      throw new Error(`${label}: roles must be role ids`);
    }
  }

  const rawRules = Array.isArray(row.rules) ? row.rules : DEFAULT_RULES[kind];
  if (rawRules.length > REMINDER_LIMITS.rules) {
    throw new Error(`${label}: at most ${REMINDER_LIMITS.rules} rules`);
  }
  const rules: ReminderRule[] = [];
  for (const [index, raw] of rawRules.entries()) {
    const rule = parseRule(raw, `${label} rule ${index + 1}`);
    // The same moment twice would announce the event twice.
    if (!rules.some((existing) => ruleKey(existing) === ruleKey(rule))) {
      rules.push(rule);
    }
  }

  const parsed =
    row.template === null || row.template === undefined
      ? null
      : parseVariableEmbed(row.template, `${label} template`, REMINDER_VARIABLES);
  const template = parsed && !isEmptyEmbed(parsed) ? parsed : null;

  const enabled = row.enabled === true;
  if (enabled && !channelId && !defaultChannel) {
    throw new Error(`${label}: choose a channel before switching it on`);
  }
  if (enabled && rules.length === 0) {
    throw new Error(`${label}: add at least one rule before switching it on`);
  }

  return { enabled, channelId, roleIds: [...new Set(roleIds as string[])], rules, template };
}

/** Checks a whole settings object; throws what is wrong. Kinds left out keep their defaults. */
export function parseReminderSettings(raw: unknown): ReminderSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Expected an object');
  }
  const value = raw as Record<string, unknown>;
  const channelId = parseChannel(value.channelId, 'The default channel');
  const kinds = (
    typeof value.kinds === 'object' && value.kinds !== null ? value.kinds : {}
  ) as Record<string, unknown>;

  return {
    channelId,
    kinds: Object.fromEntries(
      CALENDAR_KINDS.map((kind) => [kind, parseKind(kinds[kind], kind, channelId)]),
    ) as Record<CalendarKind, KindReminders>,
  };
}

let filePath = join(dataDir, 'calendar-reminders.json');
let current: ReminderSettings = defaultReminderSettings();
let loadError: string | null = null;
const listeners = new Set<(settings: ReminderSettings) => void>();

const copy = (settings: ReminderSettings): ReminderSettings =>
  JSON.parse(JSON.stringify(settings)) as ReminderSettings;

export async function loadReminderSettings(): Promise<ReminderSettings> {
  const loaded = await loadSettingsFile({
    path: filePath,
    label: 'Calendar reminder settings',
    parse: parseReminderSettings,
    empty: defaultReminderSettings,
  });
  current = loaded.value;
  loadError = loaded.error;
  return copy(current);
}

export function getReminderSettings(): ReminderSettings {
  return copy(current);
}

export function getReminderSettingsLoadError(): string | null {
  return loadError;
}

export async function saveReminderSettings(next: ReminderSettings): Promise<ReminderSettings> {
  await mkdir(dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp`;
  await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  await rename(temporary, filePath);
  current = copy(next);
  loadError = null;
  for (const listener of listeners) {
    try {
      listener(copy(current));
    } catch (error) {
      container.logger?.warn('[calendar] a reminder settings listener failed:', error);
    }
  }
  return copy(current);
}

export function onReminderSettingsChange(
  listener: (settings: ReminderSettings) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Points the settings at another file — for local checks only. */
export function setReminderSettingsPathForChecks(path: string): void {
  filePath = path;
  current = defaultReminderSettings();
  loadError = null;
}
