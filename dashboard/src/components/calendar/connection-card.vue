<script setup lang="ts">
  import { Check, Copy } from 'lucide-vue-next';
  import { computed, ref } from 'vue';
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
  import { Label } from '@/components/ui/label';

  /**
   * The service account the bot reads calendars as: whether one is set up, and the
   * address each calendar has to be shared with.
   *
   * WHY the copy button may be missing: the clipboard API exists only on https and
   * localhost. Elsewhere the address is still selectable in its field.
   */
  const { configured, email } = defineProps<{ configured: boolean; email: string | null }>();
  const { t, tm, rt } = useI18n();

  const canCopy = typeof navigator !== 'undefined' && Boolean(navigator.clipboard);
  const copied = ref(false);
  const steps = computed(() =>
    (tm('calendar.connection.steps') as string[]).map((step) => rt(step)),
  );

  async function copy(): Promise<void> {
    if (!email) {
      return;
    }
    try {
      await navigator.clipboard.writeText(email);
      copied.value = true;
      setTimeout(() => (copied.value = false), 2000);
    } catch {
      copied.value = false;
    }
  }

  function selectAll(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }
</script>

<template>
  <Card data-calendar-connection>
    <CardHeader>
      <CardTitle class="text-base">{{ t('calendar.connection.title') }}</CardTitle>
      <CardDescription>{{ t('calendar.connection.description') }}</CardDescription>
      <CardAction>
        <Badge v-if="configured" variant="secondary" data-calendar-configured>
          {{ t('calendar.connection.configured') }}
        </Badge>
        <Badge v-else variant="outline" data-calendar-missing>
          {{ t('calendar.connection.missing') }}
        </Badge>
      </CardAction>
    </CardHeader>
    <CardContent class="flex flex-col gap-4">
      <template v-if="configured && email">
        <div class="flex flex-col gap-1.5">
          <Label for="calendar-account">{{ t('calendar.connection.email') }}</Label>
          <div class="flex min-w-0 gap-2">
            <Input
              id="calendar-account"
              :model-value="email"
              readonly
              class="min-w-0 flex-1 font-mono text-xs"
              data-calendar-email
              @focus="selectAll"
            />
            <Button v-if="canCopy" variant="outline" size="sm" class="shrink-0" @click="copy">
              <Check v-if="copied" />
              <Copy v-else />
              {{ copied ? t('calendar.connection.copied') : t('calendar.connection.copy') }}
            </Button>
          </div>
        </div>
        <ol class="text-muted-foreground flex list-decimal flex-col gap-1 pl-5 text-sm">
          <li v-for="step in steps" :key="step">{{ step }}</li>
        </ol>
      </template>
      <p v-else class="text-muted-foreground text-sm" data-calendar-missing-body>
        {{ t('calendar.connection.missingBody') }}
      </p>
    </CardContent>
  </Card>
</template>
