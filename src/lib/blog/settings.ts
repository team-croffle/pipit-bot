import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { container } from '@sapphire/framework';

import { dataDir } from '../constants.js';
import { loadSettingsFile } from '../settings-file.js';

/**
 * The blog settings (`data/blog-feeds.json`): which feeds the bot reads, how often, and
 * the one channel their new posts go to.
 *
 * WHY a feed's id comes from its address and is not stored: which posts were already
 * seen is kept per feed. An address that changes is another feed — read as new, so its
 * old posts are not announced — and a file edited by hand needs no made-up ids.
 */

export interface BlogFeed {
  url: string;
  /** Shown instead of the feed's own title when set. */
  label: string | null;
}

export interface BlogSettings {
  channelId: string | null;
  intervalMinutes: BlogInterval;
  /** The message's title; null for the built-in wording in the feature's language. */
  title: string | null;
  /** `#rrggbb`; null for the built-in colour. */
  color: string | null;
  feeds: BlogFeed[];
}

export const BLOG_INTERVALS = [15, 30, 60] as const;
export type BlogInterval = (typeof BLOG_INTERVALS)[number];

export const BLOG_LIMITS = { feeds: 20, label: 80, url: 2048, title: 200 } as const;

let filePath = join(dataDir, 'blog-feeds.json');
let current: BlogSettings = empty();
let loadError: string | null = null;
const listeners = new Set<(settings: BlogSettings) => void>();

function empty(): BlogSettings {
  return { channelId: null, intervalMinutes: 30, title: null, color: null, feeds: [] };
}

export function feedId(url: string): string {
  return createHash('sha256').update(url).digest('hex').slice(0, 16);
}

/** An http(s) address in its normal form, or null. A sign-in inside it is refused. */
export function normalizeFeedUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > BLOG_LIMITS.url) {
    return null;
  }
  try {
    const url = new URL(raw.trim());
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
      return null;
    }
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

function text(value: unknown, max: number, name: string): string | null {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length > max) {
    throw new Error(`${name} is at most ${max} characters`);
  }
  return trimmed || null;
}

function parseFeeds(raw: unknown): BlogFeed[] {
  if (raw !== undefined && !Array.isArray(raw)) {
    throw new Error('feeds must be a list');
  }
  const list = (raw ?? []) as unknown[];
  if (list.length > BLOG_LIMITS.feeds) {
    throw new Error(`At most ${BLOG_LIMITS.feeds} feeds`);
  }

  const seen = new Set<string>();
  return list.map((item) => {
    const entry = (typeof item === 'object' && item !== null ? item : {}) as Record<
      string,
      unknown
    >;
    const url = normalizeFeedUrl(entry.url);
    if (!url) {
      const given = typeof entry.url === 'string' ? entry.url.slice(0, 200) : '';
      throw new Error(`"${given}" is not a feed address — it starts with http:// or https://`);
    }
    if (seen.has(url)) {
      throw new Error(`${url} is listed twice`);
    }
    seen.add(url);
    return { url, label: text(entry.label, BLOG_LIMITS.label, 'A blog name') };
  });
}

/** Checks a whole settings object; missing keys take their defaults, wrong ones throw. */
export function parseBlogSettings(raw: unknown): BlogSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Expected an object');
  }
  const value = raw as Record<string, unknown>;

  const channelId = value.channelId ?? null;
  if (channelId !== null && (typeof channelId !== 'string' || !/^\d{17,20}$/.test(channelId))) {
    throw new Error('channelId must be a Discord channel id');
  }
  const interval = value.intervalMinutes ?? 30;
  if (!BLOG_INTERVALS.includes(interval as BlogInterval)) {
    throw new Error(`intervalMinutes must be one of ${BLOG_INTERVALS.join(', ')}`);
  }
  const color = value.color ?? null;
  if (color !== null && (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color))) {
    throw new Error('color must look like #5865f2');
  }

  return {
    channelId,
    intervalMinutes: interval as BlogInterval,
    title: text(value.title, BLOG_LIMITS.title, 'The title'),
    color,
    feeds: parseFeeds(value.feeds),
  };
}

export async function loadBlogSettings(): Promise<BlogSettings> {
  const loaded = await loadSettingsFile({
    path: filePath,
    label: 'Blog settings',
    parse: parseBlogSettings,
    empty,
  });
  current = loaded.value;
  loadError = loaded.error;
  return getBlogSettings();
}

export function getBlogSettings(): BlogSettings {
  return structuredClone(current);
}

export function getBlogSettingsLoadError(): string | null {
  return loadError;
}

export async function saveBlogSettings(next: BlogSettings): Promise<BlogSettings> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  current = structuredClone(next);
  loadError = null;

  const settings = getBlogSettings();
  for (const listener of listeners) {
    try {
      listener(settings);
    } catch (error) {
      container.logger?.warn('[blog] a settings listener failed:', error);
    }
  }
  return settings;
}

/** Told after every save — the poller picks up new feeds and the interval. */
export function onBlogSettingsChange(listener: (settings: BlogSettings) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Points the settings at another file — for local checks only. */
export function setBlogSettingsPathForChecks(path: string): void {
  filePath = path;
  current = empty();
  loadError = null;
}
