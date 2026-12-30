import type { MessageCreateOptions } from 'discord.js';

import { getConfiguredGuild } from '../discord-guild.js';

/** Posts to one of the server's channels; returns the message id, or says why it could not. */
export async function postToChannel(
  channelId: string,
  options: MessageCreateOptions,
): Promise<string> {
  const channel = getConfiguredGuild()?.channels.cache.get(channelId);
  if (!channel) {
    throw new Error('The channel no longer exists.');
  }
  if (!channel.isSendable()) {
    throw new Error('The bot cannot post in the channel.');
  }
  const message = await channel.send(options);
  return message.id;
}
