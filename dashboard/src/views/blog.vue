<script setup lang="ts">
  import { ExternalLink } from 'lucide-vue-next';
  import { computed, onMounted, ref, watch } from 'vue';
  import { useI18n } from 'vue-i18n';

  import { fetchJson } from '@/api';
  import FeedsCard from '@/components/blog/feeds-card.vue';
  import MessageCard from '@/components/blog/message-card.vue';
  import PostsCard from '@/components/blog/posts-card.vue';
  import PageHeader from '@/components/common/page-header.vue';
  import StateBlock from '@/components/common/state-block.vue';
  import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
  import { Badge } from '@/components/ui/badge';
  import { Button } from '@/components/ui/button';
  import { useBlog, type BlogSettings } from '@/composables/use-blog';
  import { useFeatures } from '@/composables/use-features';
  import { useLanguageSettings } from '@/composables/use-language-settings';
  import type { DashboardIdentity, DiscordChannel } from '@/types';

  /**
   * Blog feeds: which blogs are read, where their new posts are announced, and what was.
   * Feeds and message settings are one draft, saved together.
   */
  const { me } = defineProps<{ me: DashboardIdentity }>();
  const readOnly = !me.canWriteSettings;
  const { t } = useI18n();

  const {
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
  } = useBlog();
  const { load: loadFeatures } = useFeatures();
  const { settings: languages, load: loadLanguages } = useLanguageSettings();
  const channels = ref<DiscordChannel[]>([]);

  const rows = ref<{ url: string; label: string }[]>([]);
  const message = ref<Omit<BlogSettings, 'feeds'>>({
    channelId: null,
    intervalMinutes: 30,
    title: null,
    color: null,
  });
  const language = computed(
    () => languages.value?.features.blog ?? languages.value?.messages ?? 'en',
  );

  watch(
    () => answer.value?.settings,
    (settings) => {
      if (settings) {
        const { feeds, ...rest } = settings;
        rows.value = feeds.map((feed) => ({ url: feed.url, label: feed.label ?? '' }));
        message.value = { ...rest };
      }
    },
  );

  const draft = computed<BlogSettings>(() => ({
    channelId: message.value.channelId,
    intervalMinutes: message.value.intervalMinutes,
    title: message.value.title?.trim() || null,
    color: message.value.color,
    feeds: rows.value.map((row) => ({ url: row.url.trim(), label: row.label.trim() || null })),
  }));
  const changed = computed(
    () =>
      answer.value !== null &&
      JSON.stringify(draft.value) !== JSON.stringify(answer.value.settings),
  );
  const complete = computed(() => draft.value.feeds.every((feed) => feed.url !== ''));

  onMounted(async () => {
    await Promise.all([
      load(),
      loadPosts(),
      loadFeatures(),
      loadLanguages(),
      fetchJson<{ channels: DiscordChannel[] }>('/api/discord/channels')
        .then((body) => (channels.value = body.channels))
        .catch(() => undefined),
    ]);
  });
</script>

<template>
  <div class="flex flex-col gap-5">
    <PageHeader :title="t('blog.title')" :description="t('blog.description')" />

    <p v-if="readOnly" class="bg-muted text-muted-foreground rounded-xl border px-4 py-3 text-sm">
      {{ t('blog.readOnly') }}
    </p>

    <StateBlock :loading="!answer && !loadError" :error="answer ? '' : loadError">
      <div v-if="answer" class="flex flex-col gap-5">
        <Alert v-if="answer.loadError" variant="destructive">
          <AlertTitle>{{ t('blog.loadErrorTitle') }}</AlertTitle>
          <AlertDescription>{{ answer.loadError }}</AlertDescription>
        </Alert>
        <Alert v-if="answer.settings.feeds.length > 0 && !answer.settings.channelId">
          <AlertDescription data-blog-no-channel>{{ t('blog.noChannel') }}</AlertDescription>
        </Alert>

        <FeedsCard
          v-model="rows"
          :answer="answer"
          :read-only="readOnly"
          :busy="busy"
          @check="check"
        />
        <MessageCard
          v-model="message"
          :answer="answer"
          :channels="channels"
          :language="language"
          :read-only="readOnly"
          :busy="busy"
          :unsaved="changed"
          @test="test"
        />

        <PostsCard :posts="posts" :loading="postsLoading" :error="postsError" :guild-id="guildId" />

        <div
          class="bg-background sticky bottom-0 -mx-1 flex flex-wrap items-center justify-end gap-3 rounded-t-xl border-t px-1 py-3"
        >
          <p
            v-if="error"
            class="text-destructive min-w-0 flex-1 text-sm break-words"
            role="alert"
            data-blog-error
          >
            {{ error }}
          </p>
          <p
            v-else-if="notice"
            class="text-muted-foreground flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm"
            role="status"
            data-blog-notice
          >
            {{ notice }}
            <a
              v-if="testLink"
              :href="testLink"
              target="_blank"
              rel="noreferrer"
              class="inline-flex items-center gap-1 underline underline-offset-2"
            >
              {{ t('blog.testOpen') }}
              <ExternalLink class="size-3" />
            </a>
          </p>
          <Badge v-if="changed" variant="outline">{{ t('blog.unsaved') }}</Badge>
          <Button
            :disabled="readOnly || busy || !changed || !complete"
            data-blog-save
            @click="save(draft)"
          >
            {{ t('blog.save') }}
          </Button>
        </div>
      </div>
    </StateBlock>
  </div>
</template>
