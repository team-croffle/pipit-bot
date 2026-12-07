<script setup lang="ts">
  /** The reminders that went out lately, and how — where an operator sees a failure. */
  import { ExternalLink } from 'lucide-vue-next';
  import { useI18n } from 'vue-i18n';

  import StateBlock from '@/components/common/state-block.vue';
  import { Badge } from '@/components/ui/badge';
  import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
  import type { SentReminder } from '@/composables/use-calendar-reminders';
  import { intlLocale } from '@/i18n';

  defineProps<{
    sent: SentReminder[];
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

  function variant(outcome: SentReminder['outcome']): 'secondary' | 'destructive' | 'outline' {
    if (outcome === 'sent') {
      return 'secondary';
    }
    return outcome === 'failed' ? 'destructive' : 'outline';
  }
</script>

<template>
  <Card data-calendar-sent>
    <CardHeader>
      <CardTitle class="text-base">{{ t('calendar.sent.title') }}</CardTitle>
      <CardDescription>{{ t('calendar.sent.description') }}</CardDescription>
    </CardHeader>
    <CardContent>
      <StateBlock
        :loading="loading"
        :error="error"
        :empty="sent.length === 0"
        :empty-text="t('calendar.sent.empty')"
      >
        <ul class="flex flex-col divide-y rounded-lg border">
          <li
            v-for="row in sent"
            :key="row.id"
            class="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:gap-3"
            data-calendar-sent-row
          >
            <span class="text-muted-foreground w-32 shrink-0 text-xs tabular-nums">{{
              time(row.claimedAt)
            }}</span>
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="truncate text-sm font-medium">{{
                row.title ?? t('calendar.events.untitled')
              }}</span>
              <span v-if="row.detail" class="text-muted-foreground text-xs break-words">{{
                row.detail
              }}</span>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <Badge variant="outline">{{ t(`calendar.kind.${row.kind}`) }}</Badge>
              <Badge :variant="variant(row.outcome)" :data-sent-outcome="row.outcome">
                {{ t(`calendar.sent.outcome.${row.outcome}`) }}
              </Badge>
              <a
                v-if="row.messageId && row.channelId && guildId"
                :href="`https://discord.com/channels/${guildId}/${row.channelId}/${row.messageId}`"
                target="_blank"
                rel="noreferrer"
                class="text-muted-foreground hover:text-foreground"
                :aria-label="t('calendar.sent.open')"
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
