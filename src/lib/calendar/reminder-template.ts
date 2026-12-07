import { escapeMarkdown, type APIEmbed } from 'discord.js';

import type { EmbedTemplate } from '../embed/template.js';
import { renderVariableEmbed } from '../embed/variable-embed.js';
import { translator, type Language } from '../i18n/index.js';
import { addDays, dateIn, type UpcomingEvent } from './cache.js';
import { REMINDER_VARIABLES, type ReminderVariable } from './reminder-settings.js';
import type { CalendarKind } from './settings.js';

/**
 * What a calendar reminder says: the operator's template, or the built-in wording for
 * the kind in the calendar's message language, filled with the event.
 *
 * WHY event text is escaped: anyone who can add an event to a shared calendar picks
 * its title and location. Escaping markdown and breaking `@` keeps a title from
 * forging a mention, `@everyone` or a masked link. The template itself is the
 * operator's and keeps its markdown; mentions come only from the roles they chose.
 */

const KNOWN = new Set<string>(REMINDER_VARIABLES);
const ZERO_WIDTH_SPACE = '​';
const TEXT_MAX = 200;
const ESCAPE_OPTIONS = {
  heading: true,
  bulletedList: true,
  numberedList: true,
  maskedLink: true,
} as const;

export function sanitizeEventText(value: string | null): string {
  if (!value) {
    return '';
  }
  const collapsed = value.replaceAll(/\s+/g, ' ').trim();
  const clipped = collapsed.length > TEXT_MAX ? `${collapsed.slice(0, TEXT_MAX)}…` : collapsed;
  return escapeMarkdown(clipped, ESCAPE_OPTIONS).replaceAll('@', `@${ZERO_WIDTH_SPACE}`);
}

const COLORS: Record<CalendarKind, string> = {
  birthday: '#e9a23b',
  meeting: '#5865f2',
  release: '#3ba55d',
  team: '#9b59b6',
};

const SYMBOL: Record<CalendarKind, string> = {
  birthday: '🎂',
  meeting: '📅',
  release: '🚀',
  team: '👥',
};

/** The built-in wording, used while a kind has no template of its own. */
export function defaultReminderTemplate(kind: CalendarKind, language: Language): EmbedTemplate {
  const ko = language === 'ko';
  const timed = kind === 'meeting' || kind === 'team';
  const description =
    kind === 'meeting'
      ? ko
        ? '{when} 시작 · {date}{time| {}}'
        : 'Starts {when} · {date}{time| {}}'
      : '{when} · {date}{time| {}}';
  return {
    content: '{mentions}',
    title: `${SYMBOL[kind]} {title}`,
    description,
    fields: timed ? [{ name: ko ? '장소' : 'Where', value: '{location}', inline: true }] : [],
    footer: '{calendar}',
    color: COLORS[kind],
    showTimestamp: false,
  };
}

function dayLabel(date: string, language: Language): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(language === 'ko' ? 'ko-KR' : 'en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export interface ReminderValuesInput {
  event: UpcomingEvent;
  timeZone: string;
  language: Language;
  /** The mention line: real role mentions, or plain `@name` text for a test. */
  mentions: string;
  now: Date;
}

export function reminderValues(input: ReminderValuesInput): Record<ReminderVariable, string> {
  const { event, timeZone, language, now } = input;
  const t = translator(language, 'calendar');
  const startDay = event.allDay ? event.start : dateIn(timeZone, new Date(event.start));
  let when: string;
  if (event.allDay) {
    const days = daysBetween(dateIn(timeZone, now), startDay);
    when =
      days <= 0
        ? t('whenToday')
        : days === 1
          ? t('whenTomorrow')
          : t('whenInDays', { count: days });
  } else {
    when = `<t:${Math.floor(Date.parse(event.start) / 1000)}:R>`;
  }
  const lastDay = event.allDay ? addDays(event.end, -1) : startDay;
  const date =
    lastDay > startDay
      ? `${dayLabel(startDay, language)} – ${dayLabel(lastDay, language)}`
      : dayLabel(startDay, language);

  return {
    title: sanitizeEventText(event.title) || t('untitled'),
    calendar: sanitizeEventText(event.calendarName),
    kind: t(`kind.${event.kind}`),
    date,
    time: event.allDay ? '' : `<t:${Math.floor(Date.parse(event.start) / 1000)}:t>`,
    when,
    location: sanitizeEventText(event.location),
    link: event.link ?? '',
    mentions: input.mentions,
  };
}

export function renderReminder(
  template: EmbedTemplate,
  values: Record<ReminderVariable, string>,
): { content: string; embed: APIEmbed | undefined } {
  return renderVariableEmbed(template, values, KNOWN, { url: values.link || undefined });
}
