import { onUnmounted, ref } from 'vue';

import { fetchJson, postJson, putJson } from '@/api';
import { t } from '@/i18n';

export type FeedStatus = 'unknown' | 'ok' | 'error';
export type FeedProblem =
  | 'timeout'
  | 'too-large'
  | 'http'
  | 'redirects'
  | 'blocked'
  | 'unreachable'
  | 'not-a-feed'
  | 'internal';

export interface BlogFeed {
  url: string;
  label: string | null;
}

export interface BlogSettings {
  channelId: string | null;
  intervalMinutes: number;
  title: string | null;
  color: string | null;
  feeds: BlogFeed[];
}

export interface FeedStatusView extends BlogFeed {
  id: string;
  name: string;
  status: FeedStatus;
  problem: FeedProblem | null;
  error: string | null;
  checkedAt: number | null;
  readAt: number | null;
}

export interface BlogAnswer {
  enabled: boolean;
  settings: BlogSettings;
  loadError: string | null;
  feeds: FeedStatusView[];
  defaults: { title: Record<'en' | 'ko', string>; color: string };
  intervals: number[];
  limits: { feeds: number; label: number; url: number; title: number };
}

export interface AnnouncedPost {
  id: number;
  blogName: string;
  title: string;
  link: string | null;
  firstSeenAt: string;
  channelId: string | null;
  messageId: string | null;
  outcome: 'pending' | 'sent' | 'failed';
  detail: string | null;
}

const FOLLOW_MS = 2000;
const FOLLOW_TIMES = 10;

function messageOf(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** The blog page's data: settings with each feed's state, and the announced posts. */
export function useBlog() {
  const answer = ref<BlogAnswer | null>(null);
  const loadError = ref('');
  const busy = ref(false);
  const error = ref('');
  const notice = ref('');
  const testLink = ref<string | null>(null);

  const posts = ref<AnnouncedPost[]>([]);
  const guildId = ref<string | null>(null);
  const postsLoading = ref(true);
  const postsError = ref('');

  let timer: number | undefined;
  onUnmounted(() => window.clearTimeout(timer));

  /** A feed just added is read in the background; its state follows a moment later. */
  function followNewFeeds(times = FOLLOW_TIMES): void {
    window.clearTimeout(timer);
    const value = answer.value;
    if (!times || !value?.enabled || value.feeds.every((feed) => feed.status !== 'unknown')) {
      return;
    }
    timer = window.setTimeout(async () => {
      const next = await fetchJson<BlogAnswer>('/api/blog').catch(() => null);
      // Only the states: replacing the settings would undo what is being typed.
      if (next && answer.value) {
        answer.value.feeds = next.feeds;
      }
      followNewFeeds(times - 1);
    }, FOLLOW_MS);
  }

  async function load(): Promise<void> {
    try {
      answer.value = await fetchJson<BlogAnswer>('/api/blog');
      loadError.value = '';
    } catch (cause) {
      loadError.value = messageOf(cause, t('blog.loadFailed'));
    }
  }

  async function loadPosts(): Promise<void> {
    postsLoading.value = true;
    try {
      const body = await fetchJson<{ posts: AnnouncedPost[]; guildId: string | null }>(
        '/api/blog/posts?limit=30',
      );
      posts.value = body.posts;
      guildId.value = body.guildId;
      postsError.value = '';
    } catch (cause) {
      postsError.value = messageOf(cause, t('blog.posts.loadFailed'));
    } finally {
      postsLoading.value = false;
    }
  }

  async function act(run: () => Promise<string>): Promise<void> {
    busy.value = true;
    error.value = '';
    notice.value = '';
    testLink.value = null;
    try {
      notice.value = await run();
    } catch (cause) {
      error.value = messageOf(cause, t('features.setFailed'));
    } finally {
      busy.value = false;
    }
  }

  function save(settings: BlogSettings): Promise<void> {
    return act(async () => {
      answer.value = await putJson<BlogAnswer>('/api/blog', settings);
      followNewFeeds();
      return t('blog.saved');
    });
  }

  function check(): Promise<void> {
    return act(async () => {
      const result = await postJson<BlogAnswer & { found: number | null }>('/api/blog/check');
      if (answer.value) {
        answer.value.feeds = result.feeds;
      }
      await loadPosts();
      if (result.found === null) {
        return t('blog.checkRunning');
      }
      return result.found > 0 ? t('blog.checkFound', result.found) : t('blog.checkNone');
    });
  }

  function test(): Promise<void> {
    return act(async () => {
      const result = await postJson<{ url: string | null }>('/api/blog/test');
      testLink.value = result.url;
      return t('blog.testSent');
    });
  }

  return {
    answer,
    loadError,
    busy,
    error,
    notice,
    testLink,
    posts,
    guildId,
    postsLoading,
    postsError,
    load,
    loadPosts,
    save,
    check,
    test,
  };
}
