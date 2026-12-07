<script setup lang="ts">
  /**
   * One kind's reminders: on/off, its channel, the roles it mentions, when it goes out
   * and its wording. Edits the parent's draft in place; the parent saves.
   */
  import { Pencil, Plus, Send, TriangleAlert, X } from 'lucide-vue-next';
  import { computed, ref } from 'vue';
  import { useI18n } from 'vue-i18n';

  import ChannelSelect from '@/components/common/channel-select.vue';
  import OptionSelect from '@/components/common/option-select.vue';
  import RoleSelect from '@/components/common/role-select.vue';
  import { Badge } from '@/components/ui/badge';
  import { Button } from '@/components/ui/button';
  import { Input } from '@/components/ui/input';
  import { Label } from '@/components/ui/label';
  import { Switch } from '@/components/ui/switch';
  import type { CalendarKind } from '@/composables/use-calendar';
  import {
    ruleKey,
    type KindReminders,
    type RemindersAnswer,
    type ReminderRule,
  } from '@/composables/use-calendar-reminders';
  import type { DiscordChannel, DiscordRole, EmbedTemplate } from '@/types';

  import ReminderTemplateEditor from './reminder-template-editor.vue';

  const props = defineProps<{
    kind: CalendarKind;
    entry: KindReminders;
    channels: DiscordChannel[];
    roles: DiscordRole[];
    rolesUnavailable: boolean;
    warning?: string;
    builtInTemplate: EmbedTemplate;
    variables: string[];
    limits: RemindersAnswer['limits'];
    readOnly: boolean;
    canTest: boolean;
    busy: boolean;
  }>();
  const emit = defineEmits<{ test: [kind: CalendarKind] }>();
  const { t } = useI18n();

  const editing = ref(false);
  const newType = ref<ReminderRule['type']>('day');
  const newMinutes = ref(10);
  const newDays = ref(0);
  const newAt = ref('09:00');

  const typeOptions = computed(() => [
    { id: 'day', name: t('calendar.reminders.ruleKindDay') },
    { id: 'before', name: t('calendar.reminders.ruleKindBefore') },
  ]);

  function ruleLabel(rule: ReminderRule): string {
    if (rule.type === 'before') {
      return t('calendar.reminders.ruleBefore', { n: rule.minutesBefore });
    }
    return rule.daysBefore === 0
      ? t('calendar.reminders.ruleDay', { at: rule.at })
      : t('calendar.reminders.ruleDayBefore', { n: rule.daysBefore, at: rule.at }, rule.daysBefore);
  }

  const candidate = computed<ReminderRule | null>(() => {
    if (newType.value === 'before') {
      const minutes = Number(newMinutes.value);
      return Number.isInteger(minutes) && minutes >= 1 && minutes <= props.limits.minutesBefore
        ? { type: 'before', minutesBefore: minutes }
        : null;
    }
    const days = Number(newDays.value);
    return Number.isInteger(days) &&
      days >= 0 &&
      days <= props.limits.daysBefore &&
      /^\d\d:\d\d$/.test(newAt.value)
      ? { type: 'day', daysBefore: days, at: newAt.value }
      : null;
  });
  const canAdd = computed(
    () =>
      !props.readOnly &&
      candidate.value !== null &&
      props.entry.rules.length < props.limits.rules &&
      !props.entry.rules.some((rule) => ruleKey(rule) === ruleKey(candidate.value!)),
  );

  function addRule(): void {
    if (canAdd.value && candidate.value) {
      props.entry.rules = [...props.entry.rules, candidate.value];
    }
  }

  function removeRule(index: number): void {
    props.entry.rules = props.entry.rules.filter((_, item) => item !== index);
  }

  function addRole(): void {
    props.entry.roleIds = [...props.entry.roleIds, ''];
  }

  function setRole(index: number, id: string): void {
    props.entry.roleIds = props.entry.roleIds.map((value, item) => (item === index ? id : value));
  }

  function removeRole(index: number): void {
    props.entry.roleIds = props.entry.roleIds.filter((_, item) => item !== index);
  }

  const mentionSample = computed(() =>
    props.entry.roleIds
      .filter(Boolean)
      .map((id) => `@${props.roles.find((role) => role.id === id)?.name ?? id}`)
      .join(' '),
  );

  function saveTemplate(template: EmbedTemplate): void {
    props.entry.template = template;
    editing.value = false;
  }

  function resetTemplate(): void {
    props.entry.template = null;
    editing.value = false;
  }
</script>

<template>
  <div class="flex flex-col gap-4 rounded-lg border p-4" :data-reminder-kind="kind">
    <div class="flex items-center justify-between gap-3">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <span class="shrink-0 text-sm font-semibold">{{ t(`calendar.kind.${kind}`) }}</span>
        <Badge
          v-if="warning"
          variant="outline"
          class="text-warning gap-1"
          :title="warning"
          data-reminder-warning
        >
          <TriangleAlert />
          {{ t('calendar.reminders.mentionWarning') }}
        </Badge>
      </div>
      <Switch
        v-model="entry.enabled"
        :aria-label="`${t(`calendar.kind.${kind}`)} ${t('calendar.reminders.on')}`"
        :disabled="readOnly"
        :data-reminder-switch="kind"
      />
    </div>

    <p v-if="warning" class="text-muted-foreground text-xs">{{ warning }}</p>

    <div class="grid gap-4 md:grid-cols-2">
      <div class="flex min-w-0 flex-col gap-1.5">
        <Label :for="`rem-channel-${kind}`" class="text-xs">{{
          t('calendar.reminders.channel')
        }}</Label>
        <ChannelSelect
          :id="`rem-channel-${kind}`"
          v-model="entry.channelId"
          :channels="channels"
          :placeholder="t('calendar.reminders.useDefault')"
          :empty-value="null"
          :disabled="readOnly"
        />
      </div>

      <div class="flex min-w-0 flex-col gap-1.5">
        <Label class="text-xs">{{ t('calendar.reminders.roles') }}</Label>
        <p v-if="entry.roleIds.length === 0" class="text-muted-foreground text-xs">
          {{ t('calendar.reminders.noRoles') }}
        </p>
        <div
          v-for="(id, index) in entry.roleIds"
          :key="index"
          class="flex min-w-0 items-center gap-2"
        >
          <div class="min-w-0 flex-1">
            <RoleSelect
              :model-value="id"
              :roles="roles"
              :unavailable="rolesUnavailable"
              :disabled="readOnly"
              @update:model-value="setRole(index, $event)"
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            :disabled="readOnly"
            :aria-label="t('calendar.reminders.removeRole', { n: index + 1 })"
            @click="removeRole(index)"
          >
            <X />
          </Button>
        </div>
        <Button
          v-if="entry.roleIds.length < limits.roles"
          variant="outline"
          size="sm"
          class="self-start"
          :disabled="readOnly"
          :data-reminder-add-role="kind"
          @click="addRole"
        >
          <Plus />
          {{ t('calendar.reminders.addRole') }}
        </Button>
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <Label class="text-xs">{{ t('calendar.reminders.rules') }}</Label>
      <div class="flex flex-wrap gap-1.5" :data-reminder-rules="kind">
        <span
          v-for="(rule, index) in entry.rules"
          :key="ruleKey(rule)"
          class="bg-muted inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-xs"
        >
          {{ ruleLabel(rule) }}
          <button
            type="button"
            class="hover:bg-accent rounded-full p-0.5 disabled:opacity-50"
            :disabled="readOnly"
            :aria-label="t('calendar.reminders.removeRule', { rule: ruleLabel(rule) })"
            @click="removeRule(index)"
          >
            <X class="size-3" />
          </button>
        </span>
      </div>
      <div
        v-if="!readOnly && entry.rules.length < limits.rules"
        class="flex flex-wrap items-end gap-2"
      >
        <div class="w-52 max-w-full">
          <OptionSelect
            v-model="newType"
            :options="typeOptions"
            :placeholder="t('calendar.reminders.addRule')"
            :aria-label="t('calendar.reminders.addRule')"
          />
        </div>
        <template v-if="newType === 'before'">
          <Input
            v-model.number="newMinutes"
            type="number"
            min="1"
            :max="limits.minutesBefore"
            class="w-24"
            :aria-label="t('calendar.reminders.minutes')"
          />
        </template>
        <template v-else>
          <Input
            v-model.number="newDays"
            type="number"
            min="0"
            :max="limits.daysBefore"
            class="w-20"
            :aria-label="t('calendar.reminders.days')"
          />
          <Input
            v-model="newAt"
            type="time"
            class="w-32"
            :aria-label="t('calendar.reminders.at')"
          />
        </template>
        <Button
          variant="outline"
          size="sm"
          :disabled="!canAdd"
          :data-reminder-add-rule="kind"
          @click="addRule"
        >
          <Plus />
          {{ t('calendar.reminders.add') }}
        </Button>
      </div>
      <p class="text-muted-foreground text-xs">{{ t('calendar.reminders.ruleTimedHint') }}</p>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
      <div class="flex items-center gap-2 text-xs">
        <span class="text-muted-foreground">{{ t('calendar.reminders.wording') }}</span>
        <Badge :variant="entry.template ? 'secondary' : 'outline'" :data-reminder-wording="kind">
          {{ entry.template ? t('calendar.reminders.custom') : t('calendar.reminders.builtIn') }}
        </Badge>
        <Button variant="ghost" size="sm" :data-reminder-edit="kind" @click="editing = true">
          <Pencil />
          {{ t('calendar.reminders.edit') }}
        </Button>
      </div>
      <Button
        v-if="canTest"
        variant="outline"
        size="sm"
        :disabled="busy"
        :title="t('calendar.reminders.testHint')"
        :data-reminder-test="kind"
        @click="emit('test', kind)"
      >
        <Send />
        {{ t('calendar.reminders.test') }}
      </Button>
    </div>

    <ReminderTemplateEditor
      v-model:open="editing"
      :kind="kind"
      :template="entry.template ?? builtInTemplate"
      :variables="variables"
      :read-only="readOnly"
      :built-in="entry.template === null"
      :mentions="mentionSample"
      @save="saveTemplate"
      @reset="resetTemplate"
    />
  </div>
</template>
