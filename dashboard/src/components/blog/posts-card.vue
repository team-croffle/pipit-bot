<script setup lang="ts">
  /** The posts announced lately, and how it went — where an operator sees a failure. */
  import { ExternalLink } from 'lucide-vue-next';
  import { useI18n } from 'vue-i18n';

  import StateBlock from '@/components/common/state-block.vue';
  import { Badge } from '@/components/ui/badge';
  import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
  import type { AnnouncedPost } from '@/composables/use-blog';
  import { intlLocale } from '@/i18n';

  defineProps<{
    posts: AnnouncedPost[];
    loading: boolean;
    error: string;
    guildId: string | null;
  }>();
  const { t } = useI18n();

  function time(at: string): string {
    return new Date(at).toLocaleString(intlLocale(), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function variant(outcome: AnnouncedPost['outcome']): 'secondary' | 'destructive' | 'outline' {
    if (outcome === 'sent') {
      return 'secondary';
    }
    return outcome === 'failed' ? 'destructive' : 'outline';
  }
</script>

<template>
  <Card data-blog-posts>
    <CardHeader>
      <CardTitle class="text-base">{{ t('blog.posts.title') }}</CardTitle>
      <CardDescription>{{ t('blog.posts.description') }}</CardDescription>
    </CardHeader>
    <CardContent>
      <StateBlock
        :loading="loading && posts.length === 0"
        :error="error"
        :empty="posts.length === 0"
        :empty-text="t('blog.posts.empty')"
      >
        <ul class="flex flex-col divide-y rounded-lg border">
          <li
            v-for="row in posts"
            :key="row.id"
            class="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:gap-3"
            data-blog-post
          >
            <span class="text-muted-foreground w-32 shrink-0 text-xs tabular-nums">{{
              time(row.firstSeenAt)
            }}</span>
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <a
                v-if="row.link"
                :href="row.link"
                target="_blank"
                rel="noopener noreferrer"
                class="truncate text-sm font-medium underline-offset-2 hover:underline"
                >{{ row.title || t('blog.posts.untitled') }}</a
              >
              <span v-else class="truncate text-sm font-medium">{{
                row.title || t('blog.posts.untitled')
              }}</span>
              <span class="text-muted-foreground text-xs break-words">
                {{ row.blogName }}<template v-if="row.detail"> · {{ row.detail }}</template>
              </span>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <Badge :variant="variant(row.outcome)" :data-blog-outcome="row.outcome">
                {{ t(`blog.posts.outcome.${row.outcome}`) }}
              </Badge>
              <a
                v-if="row.messageId && row.channelId && guildId"
                :href="`https://discord.com/channels/${guildId}/${row.channelId}/${row.messageId}`"
                target="_blank"
                rel="noreferrer"
                class="text-muted-foreground hover:text-foreground"
                :aria-label="t('blog.posts.open')"
              >
                <ExternalLink class="size-4" />
              </a>
            </div>
          </li>
        </ul>
      </StateBlock>
    </CardContent>
  </Card>
</template>
