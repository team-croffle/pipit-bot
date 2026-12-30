import { setTimeout as sleep } from 'node:timers/promises';

import type { Hono } from 'hono';

import { DEFAULT_COLOR, sendTestPosts } from '../../lib/blog/message.js';
import { checkFeeds, feedStatuses } from '../../lib/blog/poller.js';
import { recentPosts } from '../../lib/blog/seen-store.js';
import {
  BLOG_INTERVALS,
  BLOG_LIMITS,
  getBlogSettings,
  getBlogSettingsLoadError,
  parseBlogSettings,
  saveBlogSettings,
  type BlogSettings,
} from '../../lib/blog/settings.js';
import { getConfiguredGuild } from '../../lib/discord-guild.js';
import { isEnabled } from '../../lib/features.js';
import { LANGUAGES, translator } from '../../lib/i18n/index.js';
import { dashboardViewer, dashboardWrite } from '../auth/dashboard.js';
import type { ApiVariables } from '../context.js';

/**
 * The blog feeds: their settings and state, what was announced, a check on demand and a
 * test message. The built-in title and colour travel along, so the dashboard's preview
 * never drifts from what the bot sends.
 */

const CHECK_EVERY_MS = 60_000;
/** A slow feed must not hold the answer; the check itself goes on. */
const ANSWER_WITHIN_MS = 15_000;
let checkedAt = 0;

function answer() {
  return {
    enabled: isEnabled('blog'),
    settings: getBlogSettings(),
    loadError: getBlogSettingsLoadError(),
    feeds: feedStatuses(),
    defaults: {
      title: Object.fromEntries(
        LANGUAGES.map((language) => [language, translator(language, 'blog')('title')]),
      ),
      color: DEFAULT_COLOR,
    },
    intervals: BLOG_INTERVALS,
    limits: BLOG_LIMITS,
  };
}

/** What changed, for the audit line. */
function describeChange(before: BlogSettings, after: BlogSettings): string {
  const parts: string[] = [];
  if (before.channelId !== after.channelId) {
    parts.push(`channel ${after.channelId ?? 'none'}`);
  }
  if (before.intervalMinutes !== after.intervalMinutes) {
    parts.push(`every ${after.intervalMinutes} minutes`);
  }
  if (before.title !== after.title || before.color !== after.color) {
    parts.push('message look');
  }
  const labels = new Map(before.feeds.map((feed) => [feed.url, feed.label]));
  const kept = new Set(after.feeds.map((feed) => feed.url));
  const added = after.feeds.filter((feed) => !labels.has(feed.url)).length;
  const removed = before.feeds.filter((feed) => !kept.has(feed.url)).length;
  const renamed = after.feeds.filter(
    (feed) => labels.has(feed.url) && labels.get(feed.url) !== feed.label,
  ).length;
  for (const [count, what] of [
    [added, 'added'],
    [removed, 'removed'],
    [renamed, 'renamed'],
  ] as const) {
    if (count > 0) {
      parts.push(`${count} ${count === 1 ? 'feed' : 'feeds'} ${what}`);
    }
  }
  return parts.join(' · ') || 'unchanged';
}

function parseOrError(raw: unknown): BlogSettings | string {
  try {
    return parseBlogSettings(raw);
  } catch (error) {
    return error instanceof Error ? error.message : 'The blog settings are not valid';
  }
}

export function mountBlogRoutes(app: Hono<{ Variables: ApiVariables }>): void {
  app.get('/api/blog', dashboardViewer, (c) => c.json(answer()));

  app.put(
    '/api/blog',
    dashboardViewer,
    async (c, next) => {
      const checked = parseOrError(await c.req.json<unknown>().catch(() => null));
      if (typeof checked !== 'string') {
        c.set('auditNote', { target: 'blog', detail: describeChange(getBlogSettings(), checked) });
      }
      await next();
    },
    dashboardWrite,
    async (c) => {
      const checked = parseOrError(await c.req.json<unknown>().catch(() => null));
      if (typeof checked === 'string') {
        return c.json({ error: checked }, 400);
      }
      await saveBlogSettings(checked);
      return c.json(answer());
    },
  );

  app.get('/api/blog/posts', dashboardViewer, async (c) => {
    const limit = Number(c.req.query('limit') ?? 30);
    return c.json({
      posts: await recentPosts(Number.isFinite(limit) ? limit : 30),
      guildId: getConfiguredGuild()?.id ?? null,
    });
  });

  app.post('/api/blog/check', dashboardViewer, dashboardWrite, async (c) => {
    if (!isEnabled('blog')) {
      return c.json({ error: 'Blog feeds are switched off.' }, 409);
    }
    if (!getConfiguredGuild()) {
      return c.json({ error: 'Discord guild is not ready.' }, 503);
    }
    // The button is there for impatience, not for knocking on other people's servers.
    const wait = checkedAt + CHECK_EVERY_MS - Date.now();
    if (wait > 0) {
      const seconds = Math.ceil(wait / 1000);
      c.header('Retry-After', String(seconds));
      return c.json(
        { error: `The feeds were just checked. Try again in ${seconds} seconds.` },
        429,
      );
    }
    checkedAt = Date.now();
    const found = await Promise.race([checkFeeds(), sleep(ANSWER_WITHIN_MS, null, { ref: false })]);
    return c.json({ ...answer(), found });
  });

  app.post('/api/blog/test', dashboardViewer, dashboardWrite, async (c) => {
    const result = await sendTestPosts();
    if (!result.ok) {
      return c.json({ error: result.error }, 409);
    }
    const guildId = getConfiguredGuild()?.id;
    return c.json({
      ...result,
      url: guildId
        ? `https://discord.com/channels/${guildId}/${result.channelId}/${result.messageId}`
        : null,
    });
  });
}
