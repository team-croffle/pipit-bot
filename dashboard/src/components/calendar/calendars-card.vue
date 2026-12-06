<script setup lang="ts">
  import { Plus, RefreshCw, Trash2 } from 'lucide-vue-next';
  import { computed, ref, watch } from 'vue';
  import { useI18n } from 'vue-i18n';

  import OptionSelect from '@/components/common/option-select.vue';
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
  import {
    MAX_CALENDARS,
    type CalendarKind,
    type CalendarOverview,
    type CalendarSettings,
    type CalendarStatus,
  } from '@/composables/use-calendar';
  import { intlLocale } from '@/i18n';

  /**
   * The registered calendars: id, kind and an optional name per row, each with how it
   * reads, and the time zone. Edits stay a draft until saved; saving reads every
   * calendar again, so the badges answer "is it shared?" right away.
   */
  const props = defineProps<{
    overview: CalendarOverview;
    readOnly: boolean;
    busy: boolean;
  }>();
  const emit = defineEmits<{ save: [CalendarSettings]; refresh: [] }>();
  const { t } = useI18n();

  const ZONES = [
    'Asia/Seoul',
    'Asia/Tokyo',
    'UTC',
    'Europe/London',
    'Europe/Berlin',
    'America/New_York',
    'America/Los_Angeles',
  ];

  interface Row {
    id: string;
    kind: CalendarKind;
    label: string;
  }

  const rows = ref<Row[]>([]);
  const timeZone = ref('');

  function reset(): void {
    rows.value = props.overview.settings.calendars.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      label: entry.label ?? '',
    }));
    timeZone.value = props.overview.settings.timeZone;
  }
  watch(() => props.overview.settings, reset, { immediate: true });

  const draft = computed<CalendarSettings>(() => ({
    timeZone: timeZone.value,
    calendars: rows.value.map((row) => ({
      id: row.id.trim(),
      kind: row.kind,
      label: row.label.trim() || null,
    })),
  }));
  const changed = computed(
    () => JSON.stringify(draft.value) !== JSON.stringify(props.overview.settings),
  );
  const complete = computed(() => draft.value.calendars.every((entry) => entry.id.includes('@')));
  const statusOf = computed(
    () => new Map(props.overview.calendars.map((view) => [view.id, view] as const)),
  );
  /** Each draft row with how its calendar reads, once it has been saved and read. */
  const items = computed(() =>
    rows.value.map((row) => ({ row, view: statusOf.value.get(row.id.trim()) })),
  );
  const kindOptions = computed(() =>
    props.overview.kinds.map((kind) => ({ id: kind, name: t(`calendar.kind.${kind}`) })),
  );
  const zoneOptions = computed(() =>
    [...new Set([...ZONES, timeZone.value])].map((zone) => ({ id: zone, name: zone })),
  );

  function add(): void {
    rows.value = [...rows.value, { id: '', kind: 'team', label: '' }];
  }

  function remove(index: number): void {
    rows.value = rows.value.filter((_, item) => item !== index);
  }

  function variant(status: CalendarStatus): 'secondary' | 'destructive' | 'outline' {
    if (status === 'ok') {
      return 'secondary';
    }
    return status === 'not-shared' || status === 'invalid-key' ? 'destructive' : 'outline';
  }

  function checkedAt(at: number): string {
    return new Date(at).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' });
  }
</script>

<template>
  <Card data-calendar-list>
    <CardHeader>
      <CardTitle class="text-base">{{ t('calendar.calendars.title') }}</CardTitle>
      <CardDescription>{{ t('calendar.calendars.description') }}</CardDescription>
      <CardAction>
        <Button
          variant="outline"
          size="sm"
          :disabled="readOnly || busy || !overview.enabled || overview.calendars.length === 0"
          data-calendar-refresh
          @click="emit('refresh')"
        >
          <RefreshCw />
          {{ t('calendar.calendars.refresh') }}
        </Button>
      </CardAction>
    </CardHeader>
    <CardContent class="flex flex-col gap-4">
      <p v-if="rows.length === 0" class="text-muted-foreground text-sm" data-calendar-empty>
        {{ t('calendar.calendars.empty') }}
      </p>

      <div
        v-for="({ row, view }, index) in items"
        :key="index"
        class="bg-muted/40 flex flex-col gap-3 rounded-lg border p-3"
        data-calendar-row
      >
        <div
          class="grid grid-cols-[minmax(0,1fr)_auto] gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
        >
          <div class="col-span-2 flex min-w-0 flex-col gap-1.5 sm:col-span-3">
            <Label :for="`calendar-id-${index}`" class="text-xs">
              {{ t('calendar.calendars.id') }}
            </Label>
            <Input
              :id="`calendar-id-${index}`"
              v-model="row.id"
              class="font-mono text-xs"
              :placeholder="t('calendar.calendars.idPlaceholder')"
              :disabled="readOnly || busy"
              autocomplete="off"
              spellcheck="false"
            />
          </div>
          <div class="col-span-2 flex min-w-0 flex-col gap-1.5 sm:col-span-1">
            <Label :for="`calendar-kind-${index}`" class="text-xs">
              {{ t('calendar.calendars.kind') }}
            </Label>
            <OptionSelect
              :id="`calendar-kind-${index}`"
              :model-value="row.kind"
              :options="kindOptions"
              :placeholder="t('calendar.calendars.kind')"
              :disabled="readOnly || busy"
              @update:model-value="(value) => (row.kind = (value || 'team') as CalendarKind)"
            />
          </div>
          <div class="flex min-w-0 flex-col gap-1.5">
            <Label :for="`calendar-label-${index}`" class="text-xs">
              {{ t('calendar.calendars.label') }}
            </Label>
            <Input
              :id="`calendar-label-${index}`"
              v-model="row.label"
              maxlength="80"
              :placeholder="view?.name ?? t('calendar.calendars.labelPlaceholder')"
              :disabled="readOnly || busy"
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            class="self-end"
            :disabled="readOnly || busy"
            :aria-label="t('calendar.calendars.remove', { n: index + 1 })"
            @click="remove(index)"
          >
            <Trash2 />
          </Button>
        </div>

        <div class="flex flex-wrap items-center gap-2 text-xs">
          <template v-if="view">
            <Badge :variant="variant(view.status)" :data-calendar-status="view.status">
              {{ t(`calendar.status.${view.status}`) }}
            </Badge>
            <span v-if="view.checkedAt" class="text-muted-foreground">
              {{ t('calendar.calendars.checkedAt', { time: checkedAt(view.checkedAt) }) }}
            </span>
            <span
              v-if="view.status !== 'ok' && view.status !== 'unknown'"
              class="text-muted-foreground w-full"
            >
              {{ t(`calendar.statusHelp.${view.status}`) }}
            </span>
          </template>
          <Badge v-else variant="outline">{{ t('calendar.calendars.unsaved') }}</Badge>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          :disabled="readOnly || busy || rows.length >= MAX_CALENDARS"
          data-calendar-add
          @click="add"
        >
          <Plus />
          {{ t('calendar.calendars.add') }}
        </Button>
        <span v-if="rows.length >= MAX_CALENDARS" class="text-muted-foreground text-xs">
          {{ t('calendar.calendars.max', { max: MAX_CALENDARS }) }}
        </span>
      </div>

      <div class="grid gap-4 border-t pt-4 sm:grid-cols-2">
        <div class="flex min-w-0 flex-col gap-1.5">
          <Label for="calendar-zone">{{ t('calendar.calendars.timeZone') }}</Label>
          <OptionSelect
            id="calendar-zone"
            v-model="timeZone"
            :options="zoneOptions"
            :placeholder="t('calendar.calendars.timeZone')"
            :disabled="readOnly || busy"
          />
          <p class="text-muted-foreground text-xs">{{ t('calendar.calendars.timeZoneHelp') }}</p>
        </div>
      </div>

      <div class="flex items-center gap-3">
        <Button
          size="sm"
          :disabled="readOnly || busy || !changed || !complete"
          data-calendar-save
          @click="emit('save', draft)"
        >
          {{ t('calendar.calendars.save') }}
        </Button>
      </div>
    </CardContent>
  </Card>
</template>
