<script setup lang="ts">
  import { Plus, RefreshCw, Trash2 } from 'lucide-vue-next';
  import { computed } from 'vue';
  import { useI18n } from 'vue-i18n';

  import { Badge } from '@/components/ui/badge';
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
  import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
  } from '@/components/ui/table';
  import type { BlogAnswer, FeedStatus } from '@/composables/use-blog';
  import { intlLocale } from '@/i18n';

  /**
   * The feeds: one row per blog with its address and how the last read went. A row whose
   * address has not been saved yet has no state to show.
   */
  const { answer, readOnly, busy } = defineProps<{
    answer: BlogAnswer;
    readOnly: boolean;
    busy: boolean;
  }>();
  const emit = defineEmits<{ check: [] }>();
  const rows = defineModel<{ url: string; label: string }[]>({ required: true });
  const { t } = useI18n();

  const items = computed(() => {
    const views = new Map(answer.feeds.map((feed) => [feed.url, feed] as const));
    return rows.value.map((row) => ({ row, view: views.get(row.url.trim()) }));
  });
  const full = computed(() => rows.value.length >= answer.limits.feeds);

  function add(): void {
    rows.value = [...rows.value, { url: '', label: '' }];
  }

  function remove(index: number): void {
    rows.value = rows.value.filter((_, item) => item !== index);
  }

  function variant(status: FeedStatus): 'secondary' | 'destructive' | 'outline' {
    if (status === 'ok') {
      return 'secondary';
    }
    return status === 'error' ? 'destructive' : 'outline';
  }

  function time(at: number): string {
    return new Date(at).toLocaleString(intlLocale(), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
</script>

<template>
  <Card data-blog-feeds>
    <CardHeader>
      <CardTitle class="text-base">{{ t('blog.feeds.title') }}</CardTitle>
      <CardDescription>{{ t('blog.feeds.description') }}</CardDescription>
      <CardAction>
        <Button
          variant="outline"
          size="sm"
          :disabled="readOnly || busy || !answer.enabled || answer.feeds.length === 0"
          data-blog-check
          @click="emit('check')"
        >
          <RefreshCw />
          {{ t('blog.feeds.check') }}
        </Button>
      </CardAction>
    </CardHeader>
    <CardContent class="flex flex-col gap-4">
      <p v-if="rows.length === 0" class="text-muted-foreground text-sm" data-blog-empty>
        {{ t('blog.feeds.empty') }}
      </p>
      <div v-else class="overflow-x-auto">
        <Table class="min-w-160">
          <TableHeader>
            <TableRow>
              <TableHead class="w-48">{{ t('blog.feeds.blog') }}</TableHead>
              <TableHead>{{ t('blog.feeds.url') }}</TableHead>
              <TableHead class="w-32">{{ t('blog.feeds.lastCheck') }}</TableHead>
              <TableHead class="w-24">{{ t('blog.feeds.status') }}</TableHead>
              <TableHead class="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-for="({ row, view }, index) in items" :key="index" data-blog-row>
              <TableCell class="align-top">
                <Input
                  v-model="row.label"
                  :maxlength="answer.limits.label"
                  :placeholder="view?.name ?? t('blog.feeds.blogPlaceholder')"
                  :aria-label="t('blog.feeds.blogN', { n: index + 1 })"
                  :disabled="readOnly || busy"
                />
              </TableCell>
              <TableCell class="align-top whitespace-normal">
                <Input
                  v-model="row.url"
                  type="url"
                  class="font-gothic text-xs"
                  :maxlength="answer.limits.url"
                  placeholder="https://example.com/rss.xml"
                  :aria-label="t('blog.feeds.urlN', { n: index + 1 })"
                  :disabled="readOnly || busy"
                  autocomplete="off"
                  spellcheck="false"
                />
                <p
                  v-if="view?.problem"
                  class="text-muted-foreground mt-1.5 text-xs break-words"
                  data-blog-problem
                >
                  {{ t(`blog.problem.${view.problem}`) }}
                  <template v-if="view.problem === 'http' && view.error"
                    >({{ view.error }})</template
                  >
                </p>
              </TableCell>
              <TableCell class="text-muted-foreground align-top text-xs leading-9 tabular-nums">
                {{ view?.checkedAt ? time(view.checkedAt) : '—' }}
              </TableCell>
              <TableCell class="align-top leading-9">
                <Badge v-if="view" :variant="variant(view.status)" :data-blog-status="view.status">
                  {{ t(`blog.status.${view.status}`) }}
                </Badge>
                <Badge v-else variant="outline">{{ t('blog.unsaved') }}</Badge>
              </TableCell>
              <TableCell class="align-top">
                <Button
                  variant="ghost"
                  size="icon"
                  :disabled="readOnly || busy"
                  :aria-label="t('blog.feeds.remove', { n: index + 1 })"
                  data-blog-remove
                  @click="remove(index)"
                >
                  <Trash2 />
                </Button>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          :disabled="readOnly || busy || full"
          data-blog-add
          @click="add"
        >
          <Plus />
          {{ t('blog.feeds.add') }}
        </Button>
        <span class="text-muted-foreground text-xs">
          {{ full ? t('blog.feeds.max', { max: answer.limits.feeds }) : t('blog.feeds.firstRead') }}
        </span>
      </div>
    </CardContent>
  </Card>
</template>
