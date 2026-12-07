<script setup lang="ts">
  /**
   * The calendar reminders: the default channel, the message language and one row per
   * kind of calendar. Edits stay a draft until saved; a test send uses what is saved.
   */
  import { ExternalLink } from 'lucide-vue-next';
  import { computed, onMounted, ref, watch } from 'vue';
  import { useI18n } from 'vue-i18n';

  import { fetchJson } from '@/api';
  import ChannelSelect from '@/components/common/channel-select.vue';
  import FeatureLanguageSelect from '@/components/common/feature-language-select.vue';
  import StateBlock from '@/components/common/state-block.vue';
  import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
  import { Badge } from '@/components/ui/badge';
  import { Button } from '@/components/ui/button';
  import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
  import { Label } from '@/components/ui/label';
  import type { CalendarKind } from '@/composables/use-calendar';
  import {
    useCalendarReminders,
    type ReminderSettings,
  } from '@/composables/use-calendar-reminders';
  import { useLanguageSettings } from '@/composables/use-language-settings';
  import type { DiscordChannel, DiscordRole } from '@/types';

  import ReminderKindRow from './reminder-kind-row.vue';

  const props = defineProps<{
    readOnly: boolean;
    /** No service account, or the calendar is off: shown, but not editable. */
    locked: boolean;
  }>();
  const emit = defineEmits<{ saved: [] }>();
  const { t } = useI18n();

  const { answer, loadError, busy, error, notice, testLink, load, save, test } =
    useCalendarReminders();
  const { settings: languageSettings, load: loadLanguage } = useLanguageSettings();
  const channels = ref<DiscordChannel[]>([]);
  const roles = ref<DiscordRole[]>([]);
  const rolesUnavailable = ref(false);
  const draft = ref<ReminderSettings | null>(null);

  const KINDS: CalendarKind[] = ['birthday', 'meeting', 'release', 'team'];
  const editable = computed(() => !props.readOnly && !props.locked);
  const language = computed(
    () => languageSettings.value?.features.calendar ?? languageSettings.value?.messages ?? 'en',
  );

  function reset(): void {
    draft.value = answer.value
      ? (JSON.parse(JSON.stringify(answer.value.settings)) as ReminderSettings)
      : null;
  }
  watch(() => answer.value?.settings, reset, { immediate: true });

  const changed = computed(
    () =>
      answer.value !== null &&
      draft.value !== null &&
      JSON.stringify(cleaned(draft.value)) !== JSON.stringify(answer.value.settings),
  );

  /** Role rows left on "choose a role" are not sent. */
  function cleaned(settings: ReminderSettings): ReminderSettings {
    return {
      ...settings,
      kinds: Object.fromEntries(
        KINDS.map((kind) => [
          kind,
          { ...settings.kinds[kind], roleIds: settings.kinds[kind].roleIds.filter(Boolean) },
        ]),
      ) as ReminderSettings['kinds'],
    };
  }

  async function onSave(): Promise<void> {
    if (draft.value && (await save(cleaned(draft.value)))) {
      emit('saved');
    }
  }

  onMounted(async () => {
    const [channelBody, roleBody] = await Promise.all([
      fetchJson<{ channels: DiscordChannel[] }>('/api/discord/channels').catch(() => ({
        channels: [],
      })),
      fetchJson<{ roles: DiscordRole[] }>('/api/discord/roles').catch(() => null),
      load(),
      loadLanguage(),
    ]);
    channels.value = channelBody.channels;
    roles.value = roleBody?.roles ?? [];
    rolesUnavailable.value = roleBody === null;
  });
</script>

<template>
  <Card data-calendar-reminders>
    <CardHeader>
      <CardTitle class="text-base">{{ t('calendar.reminders.title') }}</CardTitle>
      <CardDescription>{{ t('calendar.reminders.description') }}</CardDescription>
    </CardHeader>
    <CardContent class="flex flex-col gap-4">
      <p
        v-if="locked"
        class="bg-muted text-muted-foreground rounded-lg border px-3 py-2 text-sm"
        data-reminders-locked
      >
        {{ t('calendar.reminders.locked') }}
      </p>

      <StateBlock :loading="!answer && !loadError" :error="answer ? '' : loadError">
        <div v-if="answer && draft" class="flex flex-col gap-4">
          <Alert v-if="answer.loadError" variant="destructive">
            <AlertTitle>{{ t('calendar.reminders.loadErrorTitle') }}</AlertTitle>
            <AlertDescription>{{ answer.loadError }}</AlertDescription>
          </Alert>

          <div class="grid gap-4 md:grid-cols-2">
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="rem-default-channel">{{ t('calendar.reminders.defaultChannel') }}</Label>
              <ChannelSelect
                id="rem-default-channel"
                v-model="draft.channelId"
                :channels="channels"
                :placeholder="t('calendar.reminders.noChannel')"
                :empty-value="null"
                :disabled="!editable"
              />
              <p class="text-muted-foreground text-xs">
                {{ t('calendar.reminders.defaultChannelHelp') }}
              </p>
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <FeatureLanguageSelect feature="calendar" :read-only="!editable" />
            </div>
          </div>

          <ReminderKindRow
            v-for="kind in KINDS"
            :key="kind"
            :kind="kind"
            :entry="draft.kinds[kind]"
            :channels="channels"
            :roles="roles"
            :roles-unavailable="rolesUnavailable"
            :warning="answer.warnings[kind]"
            :built-in-template="answer.defaults[kind][language]"
            :variables="answer.variables"
            :limits="answer.limits"
            :read-only="!editable"
            :can-test="editable"
            :busy="busy"
            @test="test"
          />

          <Alert v-if="error" variant="destructive" data-reminders-error>
            <AlertDescription>{{ error }}</AlertDescription>
          </Alert>
          <Alert v-else-if="notice" data-reminders-notice>
            <AlertDescription class="flex flex-wrap items-center gap-2">
              {{ notice }}
              <a
                v-if="testLink"
                :href="testLink"
                target="_blank"
                rel="noreferrer"
                class="inline-flex items-center gap-1 underline underline-offset-2"
              >
                {{ t('calendar.reminders.testOpen') }}
                <ExternalLink class="size-3" />
              </a>
            </AlertDescription>
          </Alert>

          <div class="flex items-center gap-3">
            <Button
              size="sm"
              :disabled="!editable || busy || !changed"
              data-reminders-save
              @click="onSave"
            >
              {{ t('calendar.reminders.save') }}
            </Button>
            <Badge v-if="changed" variant="outline">{{ t('calendar.reminders.unsaved') }}</Badge>
          </div>
        </div>
      </StateBlock>
    </CardContent>
  </Card>
</template>
