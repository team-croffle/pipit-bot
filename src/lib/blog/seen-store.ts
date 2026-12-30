import { and, desc, eq, gte, inArray, lt, ne, notInArray } from 'drizzle-orm';

import { getDb } from '../db/client.js';
import { blogFeedsRead, blogPostsSeen } from '../db/schema.js';

/**
 * Which blog posts the bot has seen and which it announced (`blog_posts_seen`).
 *
 * WHY a post is recorded before it is sent: only the read that inserted the row may
 * announce it, so a restart or a second read never posts it twice. A send that failed is
 * recorded with its reason and not tried again, like the calendar reminders.
 *
 * WHY old rows go by when the feed last listed them, not by their age: a feed keeps
 * showing the same few posts for years. Dropping a row the feed still lists would make
 * that post look new.
 */

export const SEEN_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export type PostOutcome = 'seen' | 'pending' | 'sent' | 'failed';

export interface PostToRecord {
  key: string;
  title: string;
  link: string | null;
  /** When the feed says it was published; null when it does not say. */
  published: Date | null;
}

export interface FeedRead {
  feedId: string;
  url: string;
  blogName: string;
  posts: PostToRecord[];
  /** Records the posts without announcing any (no channel, or just switched on). */
  quiet: boolean;
}

export interface AnnouncedPost {
  id: number;
  feedId: string;
  blogName: string;
  title: string;
  link: string | null;
  firstSeenAt: string;
  channelId: string | null;
  messageId: string | null;
  outcome: PostOutcome;
  detail: string | null;
}

/**
 * Whether a post the bot has not seen is really new.
 *
 * WHY unseen is not enough: a feed lists its last few posts, so deleting one lets an
 * older post slide back in. One published before the feed was registered, or longer ago
 * than rows are kept, is old whatever the table says. A day's grace covers clocks and
 * dates without a time. A post without a date is taken as new.
 */
export function isNewPost(published: Date | null, firstReadAt: Date, now: Date): boolean {
  if (!published) {
    return true;
  }
  const at = published.getTime();
  return at >= firstReadAt.getTime() - DAY_MS && at >= now.getTime() - SEEN_RETENTION_DAYS * DAY_MS;
}

function sameness(post: { link: string | null; title: string }): string {
  return `${post.link ?? ''}\n${post.title}`;
}

/**
 * Records one read of a feed. Returns the row ids, by post key, of the posts to announce
 * — none on a feed's first read.
 */
export async function recordRead(read: FeedRead, now = new Date()): Promise<Map<string, number>> {
  const at = now.toISOString();
  return getDb().transaction(async (tx) => {
    const added = await tx
      .insert(blogFeedsRead)
      .values({ feedId: read.feedId, url: read.url, firstReadAt: at, lastReadAt: at })
      .onConflictDoNothing()
      .returning({ feedId: blogFeedsRead.feedId });
    let firstReadAt: Date | null = null;
    if (added.length === 0) {
      const [feed] = await tx
        .update(blogFeedsRead)
        .set({ lastReadAt: at })
        .where(eq(blogFeedsRead.feedId, read.feedId))
        .returning({ firstReadAt: blogFeedsRead.firstReadAt });
      firstReadAt = feed ? new Date(feed.firstReadAt) : null;
    }
    const keys = read.posts.map((post) => post.key);
    // WHY link and title count too: some sites put the build time in a post's id, so
    // every rebuild gives every post a new one.
    const known = new Set(
      (
        await tx
          .select({ link: blogPostsSeen.link, title: blogPostsSeen.title })
          .from(blogPostsSeen)
          .where(eq(blogPostsSeen.feedId, read.feedId))
      ).map(sameness),
    );
    const announces = (post: PostToRecord) =>
      !read.quiet &&
      firstReadAt !== null &&
      isNewPost(post.published, firstReadAt, now) &&
      !(post.link && known.has(sameness(post)));

    const announced = new Map<string, number>();
    if (read.posts.length > 0) {
      const inserted = await tx
        .insert(blogPostsSeen)
        .values(
          read.posts.map((post) => ({
            feedId: read.feedId,
            postKey: post.key,
            blogName: read.blogName,
            title: post.title,
            link: post.link,
            firstSeenAt: at,
            lastSeenAt: at,
            outcome: announces(post) ? 'pending' : 'seen',
          })),
        )
        .onConflictDoNothing()
        .returning({
          id: blogPostsSeen.id,
          key: blogPostsSeen.postKey,
          outcome: blogPostsSeen.outcome,
        });
      for (const row of inserted) {
        if (row.outcome === 'pending') {
          announced.set(row.key, row.id);
        }
      }
      await tx
        .update(blogPostsSeen)
        .set({ lastSeenAt: at })
        .where(and(eq(blogPostsSeen.feedId, read.feedId), inArray(blogPostsSeen.postKey, keys)));
    }

    // Only here, right after a read: a feed that cannot be read keeps all its rows.
    await tx
      .delete(blogPostsSeen)
      .where(
        and(
          eq(blogPostsSeen.feedId, read.feedId),
          lt(
            blogPostsSeen.lastSeenAt,
            new Date(now.getTime() - SEEN_RETENTION_DAYS * DAY_MS).toISOString(),
          ),
        ),
      );
    return announced;
  });
}

/** The feed answered "not modified": what it listed at the last read, it still lists. */
export async function recordUnchanged(feedId: string, now = new Date()): Promise<void> {
  const at = now.toISOString();
  await getDb().transaction(async (tx) => {
    const [feed] = await tx.select().from(blogFeedsRead).where(eq(blogFeedsRead.feedId, feedId));
    if (!feed) {
      return;
    }
    await tx
      .update(blogPostsSeen)
      .set({ lastSeenAt: at })
      .where(and(eq(blogPostsSeen.feedId, feedId), gte(blogPostsSeen.lastSeenAt, feed.lastReadAt)));
    await tx.update(blogFeedsRead).set({ lastReadAt: at }).where(eq(blogFeedsRead.feedId, feedId));
  });
}

export async function finishPosts(
  ids: number[],
  result: {
    outcome: 'sent' | 'failed';
    channelId: string | null;
    messageId?: string | null;
    detail?: string | null;
  },
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  await getDb()
    .update(blogPostsSeen)
    .set({
      outcome: result.outcome,
      channelId: result.channelId,
      messageId: result.messageId ?? null,
      detail: result.detail ?? null,
    })
    .where(inArray(blogPostsSeen.id, ids));
}

/** Announced posts (or tried), the most recent first. */
export async function recentPosts(limit = 30): Promise<AnnouncedPost[]> {
  const rows = await getDb()
    .select()
    .from(blogPostsSeen)
    .where(ne(blogPostsSeen.outcome, 'seen'))
    .orderBy(desc(blogPostsSeen.id))
    .limit(Math.max(1, Math.min(200, Math.floor(limit))));
  return rows.map(({ postKey: _key, lastSeenAt: _last, ...row }) => ({
    ...row,
    outcome: row.outcome as PostOutcome,
  }));
}

/** Drops what is known of feeds no longer registered; added again, they are new. */
export async function forgetFeedsExcept(feedIds: string[]): Promise<void> {
  await getDb().transaction(async (tx) => {
    // An empty list means every feed is gone.
    await tx.delete(blogPostsSeen).where(notInArray(blogPostsSeen.feedId, feedIds));
    await tx.delete(blogFeedsRead).where(notInArray(blogFeedsRead.feedId, feedIds));
  });
}
