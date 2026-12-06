import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { MessageFlags } from 'discord.js';

import { calendarStatuses, refreshCalendars, upcomingEvents } from '../lib/calendar/cache.js';
import { renderCalendar } from '../lib/calendar/render.js';
import { getCalendarSettings, isCalendarKind } from '../lib/calendar/settings.js';
import { guildOnly } from '../lib/discord/slash.js';
import { languageOfLocale } from '../lib/i18n/index.js';

/**
 * The team's upcoming events, shown only to whoever asked.
 *
 * WHY only to them: anyone may ask at any time, and a channel full of calendar lists
 * would bury the conversation. Posting events to a channel is the reminders' job.
 *
 * The answer comes from the cache (calendar/cache.ts), so it never waits for Google —
 * except right after a start, when the first read may still be under way.
 */

const FIRST_READ_WAIT_MS = 3000;

const RANGES = [
  { name: 'Today', value: 'today' },
  { name: 'The next 7 days', value: 'week' },
];

const KINDS = [
  { name: 'Birthdays', value: 'birthday' },
  { name: 'Meetings', value: 'meeting' },
  { name: 'Releases', value: 'release' },
  { name: 'Team events', value: 'team' },
];

@ApplyOptions<Command.Options>({
  description: "Show the team calendar's upcoming events (only you see it)",
})
export class UserCommand extends Command {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) =>
      guildOnly(
        builder
          .setName(this.name)
          .setDescription(this.description)
          .addStringOption((option) =>
            option
              .setName('range')
              .setDescription('How far ahead (the next 7 days by default)')
              .addChoices(...RANGES),
          )
          .addStringOption((option) =>
            option
              .setName('kind')
              .setDescription('Only one kind of event')
              .addChoices(...KINDS),
          ),
      ),
    );
  }

  public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const statuses = calendarStatuses();
    if (statuses.length > 0 && statuses.every((status) => status.status === 'unknown')) {
      await Promise.race([
        refreshCalendars(),
        new Promise((resolve) => setTimeout(resolve, FIRST_READ_WAIT_MS).unref()),
      ]);
    }

    const days = interaction.options.getString('range') === 'today' ? 1 : 7;
    const rawKind = interaction.options.getString('kind');
    const kind = isCalendarKind(rawKind) ? rawKind : null;
    const { timeZone } = getCalendarSettings();
    await interaction.editReply({
      embeds: [
        renderCalendar({
          events: upcomingEvents({ days, kinds: kind ? [kind] : undefined }),
          statuses: calendarStatuses(),
          days,
          kind,
          timeZone,
          language: languageOfLocale(interaction.locale),
        }),
      ],
    });
  }
}
