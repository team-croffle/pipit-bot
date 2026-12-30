import type { APIEmbed, MessageCreateOptions } from 'discord.js';

import { postToChannel } from '../discord/post.js';
import { sanitizeExternalText, sanitizeLinkText } from '../embed/external-text.js';
import { EMBED_LIMIT } from '../embed/template.js';
import { translator } from '../i18n/index.js';
import { messageLanguage } from '../i18n/settings.js';
import { getBlogSettings, type BlogSettings } from './settings.js';

/**
 * The one message that gathers new posts: a line per post, whichever blogs they are from.
 *
 * WHY nobody can be pinged: the titles are other people's words, and the message has no
 * mention of its own — `allowedMentions` is empty.
 */

export interface PostLine {
  blogName: string;
  title: string;
  link: string | null;
}

export type SendPostsResult =
  | { ok: true; channelId: string; messageId: string }
  | { ok: false; channelId: string | null; error: string };

export const DEFAULT_COLOR = '#e8833a';
export const MAX_LINES = 10;
const LINK_MAX = 1000;
/** Leaves room for the "…and N more" line. */
const LINES_MAX = EMBED_LIMIT.description - 100;

let post: typeof postToChannel = postToChannel;

function line(item: PostLine, untitled: string): string {
  // A bracket in the address would end the link early.
  const link = item.link?.replaceAll('(', '%28').replaceAll(')', '%29');
  const linked =
    link && link.length <= LINK_MAX
      ? `[${sanitizeLinkText(item.title) || untitled}](${link})`
      : sanitizeExternalText(item.title) || untitled;
  return `**${sanitizeExternalText(item.blogName)}** — ${linked}`;
}

export function renderPosts(items: PostLine[], settings: BlogSettings, note?: string): APIEmbed {
  const t = translator(messageLanguage('blog'), 'blog');
  const lines: string[] = [];
  let length = 0;
  for (const item of items.slice(0, MAX_LINES)) {
    const text = line(item, t('untitled'));
    if (length + text.length + 1 > LINES_MAX) {
      break;
    }
    lines.push(text);
    length += text.length + 1;
  }
  if (items.length > lines.length) {
    lines.push(t('more', { count: items.length - lines.length }));
  }
  return {
    title: settings.title ?? t('title'),
    description: lines.join('\n'),
    color: Number.parseInt((settings.color ?? DEFAULT_COLOR).slice(1), 16),
    ...(note ? { footer: { text: note } } : {}),
  };
}

export async function sendPosts(
  items: PostLine[],
  settings: BlogSettings = getBlogSettings(),
  note?: string,
): Promise<SendPostsResult> {
  const { channelId } = settings;
  if (!channelId) {
    return { ok: false, channelId: null, error: 'Choose a channel for new posts first.' };
  }
  const options: MessageCreateOptions = {
    embeds: [renderPosts(items, settings, note)],
    allowedMentions: { parse: [] },
  };
  try {
    return { ok: true, channelId, messageId: await post(channelId, options) };
  } catch (error) {
    return {
      ok: false,
      channelId,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Sends two made-up posts, to see where and how messages arrive. Nothing is recorded. */
export function sendTestPosts(): Promise<SendPostsResult> {
  const t = translator(messageLanguage('blog'), 'blog');
  const samples = [1, 2].map((n) => ({
    blogName: t('sampleBlog'),
    title: t('samplePost', { n }),
    link: `https://example.com/posts/${n}`,
  }));
  return sendPosts(samples, getBlogSettings(), t('sampleNote'));
}

/** Replaces the Discord send — for local checks only. */
export function setBlogPostForChecks(next: typeof postToChannel): void {
  post = next;
}
