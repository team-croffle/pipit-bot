import { container } from '@sapphire/framework';

import { getConfiguredGuild } from '../discord-guild.js';
import { isEnabled, onFeatureChange } from '../features.js';
import { FeedReadError, fetchFeed, type FeedProblem, type FeedValidators } from './fetch.js';
import { sendPosts, type PostLine } from './message.js';
import { parseFeed } from './parse.js';
import { finishPosts, forgetFeedsExcept, recordRead, recordUnchanged } from './seen-store.js';
import { feedId, getBlogSettings, onBlogSettingsChange, type BlogFeed } from './settings.js';

/**
 * Reads the blog feeds every so often and announces what is new, all in one message.
 *
 * WHY some reads are quiet — recorded, not announced: with no channel, and on the first
 * read after the feature was switched on, whatever piled up meanwhile would come out at
 * once. A restart is not one of these; posts from while the bot was down are announced.
 */

export type FeedStatus = 'unknown' | 'ok' | 'error';

export interface FeedStatusView extends BlogFeed {
  id: string;
  /** The label, else the feed's own title, else its host. */
  name: string;
  status: FeedStatus;
  problem: FeedProblem | 'internal' | null;
  error: string | null;
  checkedAt: number | null;
  readAt: number | null;
}

interface FeedState {
  title: string | null;
  status: FeedStatus;
  problem: FeedStatusView['problem'];
  error: string | null;
  checkedAt: number | null;
  readAt: number | null;
  validators: FeedValidators | null;
}

interface NewPost extends PostLine {
  id: number;
  published: Date | null;
}

const START_DELAY_MS = 15_000;
const CONCURRENCY = 3;

const states = new Map<string, FeedState>();
/** Feeds whose next successful read announces nothing. */
const quiet = new Set<string>();
let chain: Promise<unknown> = Promise.resolve();
let timer: NodeJS.Timeout | undefined;
let watching = false;

function stateOf(id: string): FeedState {
  return (
    states.get(id) ?? {
      title: null,
      status: 'unknown',
      problem: null,
      error: null,
      checkedAt: null,
      readAt: null,
      validators: null,
    }
  );
}

function nameOf(feed: BlogFeed, title: string | null): string {
  return feed.label ?? title ?? new URL(feed.url).hostname;
}

async function readFeed(feed: BlogFeed, hasChannel: boolean): Promise<NewPost[]> {
  const id = feedId(feed.url);
  const before = stateOf(id);
  const now = new Date();
  try {
    const response = await fetchFeed(feed.url, before.validators);
    const ok = { status: 'ok', problem: null, error: null } as const;
    const times = { checkedAt: now.getTime(), readAt: now.getTime() };
    if (response.notModified) {
      await recordUnchanged(id, now);
      states.set(id, { ...before, ...ok, ...times });
      quiet.delete(id);
      return [];
    }

    const parsed = parseFeed(response.body, response.url);
    if (!parsed) {
      throw new FeedReadError(
        'not-a-feed',
        'The address does not answer with an RSS or Atom feed.',
      );
    }
    const blogName = nameOf(feed, parsed.title);
    const fresh = await recordRead(
      {
        feedId: id,
        url: feed.url,
        blogName,
        posts: parsed.items,
        quiet: !hasChannel || quiet.has(id),
      },
      now,
    );
    // Only now: a read that was not recorded must be answered in full next time.
    states.set(id, {
      ...ok,
      ...times,
      title: parsed.title,
      validators: response.validators,
    });
    quiet.delete(id);
    return parsed.items.flatMap((item) => {
      const row = fresh.get(item.key);
      return row === undefined
        ? []
        : [{ id: row, blogName, title: item.title, link: item.link, published: item.published }];
    });
  } catch (error) {
    const problem = error instanceof FeedReadError ? error.problem : 'internal';
    const message = error instanceof Error ? error.message : String(error);
    if (before.problem !== problem) {
      container.logger?.warn(`[blog] ${feed.url}: ${problem} — ${message}`);
    }
    states.set(id, {
      ...before,
      status: 'error',
      problem,
      // Database and other inner errors stay in the log.
      error: problem === 'internal' ? null : message,
      checkedAt: now.getTime(),
    });
    return [];
  }
}

/** The newest first; a post without a date is taken for new. */
function sortTime(item: NewPost): number {
  return item.published?.getTime() ?? Number.MAX_SAFE_INTEGER;
}

/** Reads the feeds given and announces the new posts; returns how many there were. */
async function check(only?: Set<string>): Promise<number> {
  if (!isEnabled('blog')) {
    return 0;
  }
  const settings = getBlogSettings();
  const waiting = settings.feeds.filter((feed) => !only || only.has(feedId(feed.url)));
  const posts: NewPost[] = [];
  const worker = async () => {
    for (let feed = waiting.shift(); feed; feed = waiting.shift()) {
      posts.push(...(await readFeed(feed, settings.channelId !== null)));
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (posts.length === 0) {
    return 0;
  }

  posts.sort((a, b) => sortTime(b) - sortTime(a));
  const result = await sendPosts(posts, settings);
  if (!result.ok) {
    container.logger?.warn(`[blog] ${posts.length} new posts were not sent: ${result.error}`);
  }
  await finishPosts(
    posts.map((item) => item.id),
    {
      outcome: result.ok ? 'sent' : 'failed',
      channelId: result.channelId,
      messageId: result.ok ? result.messageId : null,
      detail: result.ok ? null : result.error,
    },
  );
  return posts.length;
}

/** One job at a time, so two reads of a feed never overlap with a settings change. */
function queue<T>(job: () => Promise<T>): Promise<T> {
  const next = chain.then(job);
  chain = next.catch((error: unknown) => {
    container.logger?.error('[blog] check failed:', error);
  });
  return next;
}

/** Checks every feed now, after any check that is running. */
export function checkFeeds(): Promise<number> {
  return queue(() => check());
}

function arm(delay = getBlogSettings().intervalMinutes * 60_000): void {
  if (!watching) {
    return;
  }
  clearTimeout(timer);
  timer = setTimeout(() => {
    // Not signed in to Discord yet, or again: a post read now could not be sent.
    if (!getConfiguredGuild()) {
      arm(START_DELAY_MS);
      return;
    }
    void checkFeeds()
      .catch(() => undefined)
      .finally(() => arm());
  }, delay);
  timer.unref();
}

/** Follows the settings: forgets feeds that went, reads those that came. */
async function applySettings(): Promise<void> {
  const ids = getBlogSettings().feeds.map((feed) => feedId(feed.url));
  await forgetFeedsExcept(ids);
  for (const id of states.keys()) {
    if (!ids.includes(id)) {
      states.delete(id);
      quiet.delete(id);
    }
  }
  const added = new Set(ids.filter((id) => !states.has(id)));
  if (added.size > 0) {
    await check(added);
  }
}

/** Follows settings and switch changes — without the timer, for local checks too. */
export function followBlogChanges(): void {
  onBlogSettingsChange(() => {
    void queue(applySettings).catch(() => undefined);
    arm();
  });
  onFeatureChange((feature, on) => {
    if (feature !== 'blog' || !on) {
      return;
    }
    for (const feed of getBlogSettings().feeds) {
      quiet.add(feedId(feed.url));
    }
    void checkFeeds().catch(() => undefined);
  });
}

export function startBlogWatch(): void {
  if (watching) {
    return;
  }
  watching = true;
  followBlogChanges();
  arm(START_DELAY_MS);
}

export function feedStatuses(): FeedStatusView[] {
  return getBlogSettings().feeds.map((feed) => {
    const id = feedId(feed.url);
    const { title, status, problem, error, checkedAt, readAt } = stateOf(id);
    return { ...feed, id, name: nameOf(feed, title), status, problem, error, checkedAt, readAt };
  });
}

/** Forgets what is in memory, as a restart does — for local checks only. */
export function resetBlogPollerForChecks(): void {
  states.clear();
  quiet.clear();
}
