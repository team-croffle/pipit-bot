import { EmbedBuilder, escapeMarkdown } from 'discord.js';

import { translator, type Language } from '../i18n/index.js';
import { addDays, dateIn, type CalendarStatusView, type UpcomingEvent } from './cache.js';
import type { CalendarKind } from './settings.js';

/**
 * The `/calendar` answer: the upcoming events grouped by day.
 *
 * Days follow the calendar's time zone, which is the team's; a timed event's hour is a
 * Discord timestamp, so each person reads it in their own clock. An all-day event that
 * runs over several days is listed on the first day it is still on, with its last day.
 */

const ACCENT = 0x5865f2;
const MAX_LINES = 25;
/**
 * Discord allows 4096 characters in a description. An event link alone can be over a
 * hundred, so the lines stop at this budget too, leaving room for the "and N more" line.
 */
const MAX_LENGTH = 3900;
const TITLE_MAX = 100;

export interface CalendarView {
  events: UpcomingEvent[];
  statuses: CalendarStatusView[];
  days: number;
  kind: CalendarKind | null;
  timeZone: string;
  language: Language;
  now?: Date;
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

function shortDay(date: string, language: Language): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(language === 'ko' ? 'ko-KR' : 'en-US', {
    timeZone: 'UTC',
    month: 'numeric',
    day: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function clip(text: string): string {
  return text.length > TITLE_MAX ? `${text.slice(0, TITLE_MAX - 1)}…` : text;
}

export function renderCalendar(view: CalendarView): EmbedBuilder {
  const t = translator(view.language, 'calendar');
  const now = view.now ?? new Date();
  const today = dateIn(view.timeZone, now);
  const range = view.days === 1 ? t('titleToday') : t('titleWeek');
  const embed = new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle(view.kind ? t('titleKind', { range, kind: t(`kind.${view.kind}`) }) : range);

  const unread = view.statuses.filter(
    (status) => status.status !== 'ok' && status.status !== 'unknown',
  );
  const footer = [t('footer', { zone: view.timeZone })];
  if (unread.length > 0) {
    footer.unshift(t('someUnreadable', { count: unread.length }));
  }
  embed.setFooter({ text: footer.join(' · ') });

  if (view.statuses.length === 0) {
    return embed.setDescription(t('noCalendars'));
  }
  if (view.events.length === 0) {
    const readable = view.statuses.some((status) => status.status === 'ok');
    return embed.setDescription(readable ? t('empty') : t('unreadable'));
  }

  const lines: string[] = [];
  let length = 0;
  let currentDay = '';
  let shown = 0;
  for (const event of view.events) {
    const startDay = event.allDay ? event.start : dateIn(view.timeZone, new Date(event.start));
    const day = startDay < today ? today : startDay;
    const block: string[] = [];
    if (day !== currentDay) {
      const label = dayLabel(day, view.language);
      block.push(
        `${lines.length > 0 ? '\n' : ''}**${day === today ? `${t('today')} · ` : ''}${label}**`,
      );
    }

    const title = escapeMarkdown(clip(event.title ?? t('untitled')));
    const linked = event.link ? `[${title}](${event.link})` : title;
    let when = t('allDay');
    if (!event.allDay) {
      when = `<t:${Math.floor(Date.parse(event.start) / 1000)}:t>`;
    } else if (addDays(event.start, 1) < event.end) {
      when = `${t('allDay')} (${t('untilDay', { date: shortDay(addDays(event.end, -1), view.language) })})`;
    }
    const kind = view.kind ? '' : ` · ${t(`kind.${event.kind}`)}`;
    block.push(`${when}${kind} — ${linked}`);

    const added = block.reduce((sum, line) => sum + line.length + 1, 0);
    if (shown >= MAX_LINES || length + added > MAX_LENGTH) {
      break;
    }
    lines.push(...block);
    length += added;
    currentDay = day;
    shown++;
  }

  if (view.events.length > shown) {
    lines.push(`\n${t('more', { count: view.events.length - shown })}`);
  }
  return embed.setDescription(lines.join('\n'));
}
