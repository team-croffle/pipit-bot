<script setup lang="ts">
  import { computed, onMounted, ref, watch } from 'vue';
  import { useI18n } from 'vue-i18n';

  import CalendarsCard from '@/components/calendar/calendars-card.vue';
  import ConnectionCard from '@/components/calendar/connection-card.vue';
  import EventsCard from '@/components/calendar/events-card.vue';
  import RemindersCard from '@/components/calendar/reminders-card.vue';
  import SentCard from '@/components/calendar/sent-card.vue';
  import PageHeader from '@/components/common/page-header.vue';
  import StateBlock from '@/components/common/state-block.vue';
  import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
  import {
    useCalendar,
    type CalendarKind,
    type CalendarSettings,
  } from '@/composables/use-calendar';
  import { useCalendarReminders } from '@/composables/use-calendar-reminders';
  import { useFeatures } from '@/composables/use-features';
  import type { DashboardIdentity } from '@/types';

  /**
   * The team calendars: the service account, the calendars it reads with their kinds,
   * and what is coming up. Reminders built on this arrive in the next version.
   */
  const { me } = defineProps<{ me: DashboardIdentity }>();
  const readOnly = !me.canWriteSettings;
  const { t } = useI18n();

  const {
    overview,
    loadError,
    busy,
    error,
    notice,
    events,
    eventsZone,
    eventsLoading,
    eventsError,
    load,
    loadEvents,
    save,
    refresh,
  } = useCalendar();
  const { load: loadFeatures } = useFeatures();
  const { sent, guildId, sentLoading, sentError, loadSent } = useCalendarReminders();

  const days = ref(7);
  const kind = ref<CalendarKind | null>(null);

  /** Why no event can show at all; the events card says it instead of "nothing on". */
  const blocked = computed(() => {
    const value = overview.value;
    if (!value) {
      return '';
    }
    if (!value.configured) {
      return t('calendar.events.notConfigured');
    }
    if (!value.enabled) {
      return t('calendar.events.off');
    }
    return value.settings.calendars.length === 0 ? t('calendar.events.noCalendars') : '';
  });

  function reloadEvents(): Promise<void> {
    return loadEvents(days.value, kind.value);
  }

  async function onSave(settings: CalendarSettings): Promise<void> {
    if (await save(settings)) {
      await reloadEvents();
    }
  }

  async function onRefresh(): Promise<void> {
    if (await refresh()) {
      await reloadEvents();
    }
  }

  watch([days, kind], () => void reloadEvents());
  onMounted(async () => {
    await Promise.all([load(), reloadEvents(), loadFeatures(), loadSent()]);
  });
</script>

<template>
  <div class="flex flex-col gap-5">
    <PageHeader :title="t('calendar.title')" :description="t('calendar.description')" />

    <p v-if="readOnly" class="bg-muted text-muted-foreground rounded-xl border px-4 py-3 text-sm">
      {{ t('calendar.readOnly') }}
    </p>

    <StateBlock :loading="!overview && !loadError" :error="overview ? '' : loadError">
      <div v-if="overview" class="flex flex-col gap-5">
        <Alert v-if="overview.loadError" variant="destructive">
          <AlertTitle>{{ t('calendar.loadErrorTitle') }}</AlertTitle>
          <AlertDescription>
            {{ t('calendar.loadErrorBody', { error: overview.loadError }) }}
          </AlertDescription>
        </Alert>
        <Alert v-if="error" variant="destructive" data-calendar-error>
          <AlertDescription>{{ error }}</AlertDescription>
        </Alert>
        <Alert v-else-if="notice" data-calendar-notice>
          <AlertDescription>{{ notice }}</AlertDescription>
        </Alert>

        <div class="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div class="flex min-w-0 flex-col gap-5">
            <ConnectionCard
              :configured="overview.configured"
              :email="overview.serviceAccountEmail"
            />
            <CalendarsCard
              :overview="overview"
              :read-only="readOnly || !overview.configured"
              :busy="busy"
              @save="onSave"
              @refresh="onRefresh"
            />
          </div>
          <EventsCard
            v-model:days="days"
            v-model:kind="kind"
            class="order-first min-w-0 xl:order-none"
            :events="events"
            :zone="eventsZone"
            :loading="eventsLoading"
            :error="eventsError"
            :blocked="blocked"
            :kinds="overview.kinds"
          />
        </div>

        <RemindersCard
          :read-only="readOnly"
          :locked="!overview.configured || !overview.enabled"
          @saved="loadSent"
        />
        <SentCard :sent="sent" :loading="sentLoading" :error="sentError" :guild-id="guildId" />
      </div>
    </StateBlock>
  </div>
</template>
