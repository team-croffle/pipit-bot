<script setup lang="ts">
  import { computed } from 'vue';
  import { useI18n } from 'vue-i18n';

  import ChannelSelect from '@/components/common/channel-select.vue';
  import EmbedPreview from '@/components/common/embed-preview.vue';
  import FeatureLanguageSelect from '@/components/common/feature-language-select.vue';
  import OptionSelect from '@/components/common/option-select.vue';
  import { Button } from '@/components/ui/button';
  import {
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
  } from '@/components/ui/card';
  import { Input } from '@/components/ui/input';
  import { Label } from '@/components/ui/label';
  import type { BlogAnswer, BlogSettings } from '@/composables/use-blog';
  import type { Language } from '@/composables/use-language-settings';
  import type { DiscordChannel, EmbedTemplate } from '@/types';

  /** Where and how often new posts are announced, and what the message looks like. */
  const { answer, channels, language, readOnly, busy, unsaved } = defineProps<{
    answer: BlogAnswer;
    channels: DiscordChannel[];
    language: Language;
    readOnly: boolean;
    busy: boolean;
    /** A test uses what is saved, so it waits for unsaved edits. */
    unsaved: boolean;
  }>();
  const emit = defineEmits<{ test: [] }>();
  const draft = defineModel<Omit<BlogSettings, 'feeds'>>({ required: true });
  const { t } = useI18n();

  const intervals = computed(() =>
    answer.intervals.map((minutes) => ({
      id: String(minutes),
      name: t('blog.message.everyMinutes', { minutes }),
    })),
  );

  const preview = computed<EmbedTemplate>(() => ({
    content: '',
    title: draft.value.title?.trim() || answer.defaults.title[language],
    description: [1, 2]
      .map((n) => {
        const blog = answer.feeds[n - 1]?.name ?? t('blog.message.sampleBlog', { n });
        return `**${blog}** — [${t('blog.message.samplePost', { n })}](https://example.com/posts/${n})`;
      })
      .join('\n'),
    fields: [],
    footer: '',
    color: draft.value.color ?? answer.defaults.color,
    showTimestamp: false,
  }));
</script>

<template>
  <Card data-blog-message>
    <CardHeader>
      <CardTitle class="text-base">{{ t('blog.message.title') }}</CardTitle>
      <CardDescription>{{ t('blog.message.description') }}</CardDescription>
      <CardAction>
        <Button
          variant="outline"
          size="sm"
          :disabled="readOnly || busy || unsaved || !answer.settings.channelId"
          data-blog-test
          @click="emit('test')"
        >
          {{ t('blog.message.test') }}
        </Button>
      </CardAction>
    </CardHeader>
    <CardContent class="grid gap-6 lg:grid-cols-2">
      <div class="flex min-w-0 flex-col gap-4">
        <div class="flex min-w-0 flex-col gap-1.5">
          <Label for="blog-channel">{{ t('blog.message.channel') }}</Label>
          <ChannelSelect
            id="blog-channel"
            v-model="draft.channelId"
            :channels="channels"
            :placeholder="t('blog.message.noChannel')"
            :empty-value="null"
            :disabled="readOnly || busy"
          />
          <p class="text-muted-foreground text-xs">{{ t('blog.message.channelHelp') }}</p>
        </div>
        <div class="flex min-w-0 flex-col gap-1.5">
          <Label for="blog-interval">{{ t('blog.message.interval') }}</Label>
          <OptionSelect
            id="blog-interval"
            :model-value="String(draft.intervalMinutes)"
            :options="intervals"
            :placeholder="t('blog.message.intervalDefault')"
            :disabled="readOnly || busy"
            @update:model-value="(value) => (draft.intervalMinutes = Number(value) || 30)"
          />
        </div>
        <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
          <div class="flex min-w-0 flex-col gap-1.5">
            <Label for="blog-title">{{ t('blog.message.heading') }}</Label>
            <Input
              id="blog-title"
              :model-value="draft.title ?? ''"
              :maxlength="answer.limits.title"
              :placeholder="answer.defaults.title[language]"
              :disabled="readOnly || busy"
              @update:model-value="(value) => (draft.title = String(value) || null)"
            />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label for="blog-color">{{ t('embed.color') }}</Label>
            <div class="flex items-center gap-1">
              <input
                id="blog-color"
                type="color"
                :value="draft.color ?? answer.defaults.color"
                class="border-input h-9 w-12 cursor-pointer rounded-md border bg-transparent p-1"
                :disabled="readOnly || busy"
                @input="draft.color = ($event.target as HTMLInputElement).value"
              />
              <Button
                variant="ghost"
                size="sm"
                :disabled="readOnly || busy || !draft.color"
                @click="draft.color = null"
              >
                {{ t('embed.clear') }}
              </Button>
            </div>
          </div>
        </div>
        <FeatureLanguageSelect feature="blog" :read-only="readOnly" />
      </div>

      <div class="flex min-w-0 flex-col gap-1.5" data-blog-preview>
        <p class="text-sm font-medium">{{ t('blog.message.preview') }}</p>
        <EmbedPreview :template="preview">
          <template #note>
            <p class="text-muted-foreground text-xs">{{ t('blog.message.previewHelp') }}</p>
          </template>
        </EmbedPreview>
      </div>
    </CardContent>
  </Card>
</template>
