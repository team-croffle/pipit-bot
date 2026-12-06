<script setup lang="ts">
  import { ExternalLink, MapPin } from 'lucide-vue-next';
  import { computed } from 'vue';
  import { useI18n } from 'vue-i18n';

  import OptionSelect from '@/components/common/option-select.vue';
  import StateBlock from '@/components/common/state-block.vue';
  import { Badge } from '@/components/ui/badge';
  import { Button } from '@/components/ui/button';
  import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
  import type { CalendarEvent, CalendarKind } from '@/composables/use-calendar';
  import { intlLocale } from '@/i18n';

  /**
   * The upcoming events, grouped by day in the calendar's time zone — the same days
   * `/calendar` shows. An all-day event that started before today sits under today with
   * its last day.
   */
  const props = defineProps<{
    events: CalendarEvent[];
    zone: string;
    loading: boolean;
    error: string;
    /** Why there can be no events at all, if there cannot; '' when there can. */
    blocked: string;
    kinds: CalendarKind[];
    days: number;
    kind: CalendarKind | null;
  }>();
  const emit = defineEmits<{ 'update:days': [number]; 'update:kind': [CalendarKind | null] }>();
  const { t } = useI18n();

  const ALL = 'all';
  const kindOptions = computed(() => [
    { id: ALL, name: t('calendar.events.allKinds') },
    ...props.kinds.map((kind) => ({ id: kind, name: t(`calendar.kind.${kind}`) })),
  ]);

  function dateIn(zone: string, at: Date): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(at);
  }

  function fromDate(date: string): Date {
    const [year, month, day] = date.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  }

  function shiftDays(date: string, days: number): string {
    const at = fromDate(date);
    at.setUTCDate(at.getUTCDate() + days);
    return at.toISOString().slice(0, 10);
  }

  function dayLabel(date: string): string {
    return new Intl.DateTimeFormat(intlLocale(), {
      timeZone: 'UTC',
      month: 'long',
      day: 'numeric',
      weekday: 'short',
    }).format(fromDate(date));
  }

  function when(event: CalendarEvent): string {
    if (!event.allDay) {
      return new Intl.DateTimeFormat(intlLocale(), {
        timeZone: props.zone || undefined,
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(event.start));
    }
    if (shiftDays(event.start, 1) < event.end) {
      const last = new Intl.DateTimeFormat(intlLocale(), {
        timeZone: 'UTC',
        month: 'numeric',
        day: 'numeric',
      }).format(fromDate(shiftDays(event.end, -1)));
      return `${t('calendar.events.allDay')} · ${t('calendar.events.until', { date: last })}`;
    }
    return t('calendar.events.allDay');
  }

  const groups = computed(() => {
    const zone = props.zone || 'UTC';
    const today = dateIn(zone, new Date());
    const byDay = new Map<string, CalendarEvent[]>();
    for (const event of props.events) {
      const start = event.allDay ? event.start : dateIn(zone, new Date(event.start));
      const day = start < today ? today : start;
      byDay.set(day, [...(byDay.get(day) ?? []), event]);
    }
    return [...byDay].map(([day, events]) => ({
      day,
      label: day === today ? `${t('calendar.events.today')} · ${dayLabel(day)}` : dayLabel(day),
      events,
    }));
  });
</script>

<template>
  <Card data-calendar-events>
    <CardHeader>
      <CardTitle class="text-base">{{ t('calendar.events.title') }}</CardTitle>
      <CardDescription v-if="zone">
        {{ t('calendar.events.description', { zone }) }}
      </CardDescription>
    </CardHeader>
    <CardContent>
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <div class="flex rounded-md border p-0.5" role="group">
          <Button
            v-for="option in [7, 30]"
            :key="option"
            size="sm"
            :variant="days === option ? 'secondary' : 'ghost'"
            class="h-7 px-2.5"
            :aria-pressed="days === option"
            :data-calendar-days="option"
            @click="emit('update:days', option)"
          >
            {{ option === 7 ? t('calendar.events.week') : t('calendar.events.month') }}
          </Button>
        </div>
        <div class="w-36">
          <OptionSelect
            :model-value="kind ?? ALL"
            :options="kindOptions"
            :placeholder="t('calendar.events.allKinds')"
            :aria-label="t('calendar.calendars.kind')"
            @update:model-value="
              (value) =>
                emit('update:kind', value && value !== ALL ? (value as CalendarKind) : null)
            "
          />
        </div>
      </div>
      <p v-if="blocked" class="text-muted-foreground text-sm" data-calendar-events-blocked>
        {{ blocked }}
      </p>
      <StateBlock
        v-else
        :loading="loading"
        :error="error"
        :empty="events.length === 0"
        :empty-text="t('calendar.events.empty')"
      >
        <div class="flex flex-col gap-5">
          <section v-for="group in groups" :key="group.day" class="flex flex-col gap-2">
            <h3 class="text-sm font-semibold" data-calendar-day>{{ group.label }}</h3>
            <ul class="flex flex-col divide-y rounded-lg border">
              <li
                v-for="event in group.events"
                :key="`${event.calendarId}:${event.id}`"
                class="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:gap-3"
                data-calendar-event
              >
                <span class="text-muted-foreground w-36 shrink-0 text-xs tabular-nums">
                  {{ when(event) }}
                </span>
                <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="truncate text-sm font-medium">
                    {{ event.title ?? t('calendar.events.untitled') }}
                  </span>
                  <span
                    v-if="event.location"
                    class="text-muted-foreground flex min-w-0 items-center gap-1 text-xs"
                  >
                    <MapPin class="size-3 shrink-0" />
                    <span class="truncate">{{ event.location }}</span>
                  </span>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <Badge variant="outline">{{ t(`calendar.kind.${event.kind}`) }}</Badge>
                  <span class="text-muted-foreground max-w-40 truncate text-xs">
                    {{ event.calendarName }}
                  </span>
                  <Button
                    v-if="event.link"
                    variant="ghost"
                    size="icon"
                    class="size-7"
                    as="a"
                    :href="event.link"
                    target="_blank"
                    rel="noreferrer"
                    :aria-label="t('calendar.events.open')"
                  >
                    <ExternalLink />
                  </Button>
                </div>
              </li>
            </ul>
          </section>
        </div>
      </StateBlock>
    </CardContent>
  </Card>
</template>
