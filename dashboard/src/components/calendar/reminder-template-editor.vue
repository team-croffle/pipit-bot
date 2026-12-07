<script setup lang="ts">
  /**
   * The wording of one kind's reminders, with a preview filled from a sample event —
   * the same editor and preview the GitHub notifications use.
   */
  import { computed, ref, watch } from 'vue';
  import { I18nT, useI18n } from 'vue-i18n';

  import EmbedForm from '@/components/common/embed-form.vue';
  import EmbedPreview from '@/components/common/embed-preview.vue';
  import { Button } from '@/components/ui/button';
  import {
    Dialog,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogScrollContent,
    DialogTitle,
  } from '@/components/ui/dialog';
  import type { CalendarKind } from '@/composables/use-calendar';
  import { cloneTemplate, renderTemplate } from '@/lib/github-templates';
  import type { EmbedTemplate } from '@/types';

  const props = defineProps<{
    open: boolean;
    kind: CalendarKind;
    template: EmbedTemplate;
    variables: string[];
    readOnly: boolean;
    /** True while the kind uses the built-in wording. */
    builtIn: boolean;
    /** What `{mentions}` shows in the preview. */
    mentions: string;
  }>();

  const emit = defineEmits<{
    'update:open': [open: boolean];
    save: [template: EmbedTemplate];
    reset: [];
  }>();

  const { t } = useI18n();
  const draft = ref<EmbedTemplate>(cloneTemplate(props.template));

  watch(
    () => [props.open, props.kind] as const,
    ([open]) => {
      if (open) {
        draft.value = cloneTemplate(props.template);
      }
    },
    { immediate: true },
  );

  const sample = computed<Record<string, string>>(() => ({
    title: t('calendar.reminders.sample.title'),
    calendar: t('calendar.reminders.sample.calendar'),
    kind: t(`calendar.kind.${props.kind}`),
    date: t('calendar.reminders.sample.date'),
    time: props.kind === 'birthday' ? '' : t('calendar.reminders.sample.time'),
    when: t('calendar.reminders.sample.when'),
    location: props.kind === 'birthday' ? '' : t('calendar.reminders.sample.location'),
    link: '',
    mentions: props.mentions,
  }));
  const fill = (text: string): string => renderTemplate(text, sample.value);
  const branchExample = computed(
    () =>
      `{title|${t('calendar.reminders.editor.whenSet')}|${t('calendar.reminders.editor.whenUnset')}}`,
  );
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogScrollContent class="sm:max-w-3xl" data-reminder-editor>
      <DialogHeader>
        <DialogTitle>
          {{ t('calendar.reminders.editor.title', { kind: t(`calendar.kind.${kind}`) }) }}
        </DialogTitle>
        <DialogDescription>{{ t('calendar.reminders.editor.description') }}</DialogDescription>
      </DialogHeader>

      <div class="flex flex-col gap-5">
        <EmbedForm
          :draft="draft"
          :read-only="readOnly"
          :id-prefix="`rem-${kind}`"
          content-placeholder="{mentions}"
        >
          <template #chips="{ insert }">
            <div class="bg-muted/40 flex flex-col gap-2 rounded-lg border p-3">
              <p class="text-muted-foreground text-xs">
                {{ t('calendar.reminders.editor.chips') }}
              </p>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="name in variables"
                  :key="name"
                  type="button"
                  class="bg-background hover:bg-accent font-gothic rounded-md border px-2 py-1 text-xs"
                  :title="t(`calendar.reminders.variable.${name}`)"
                  :disabled="readOnly"
                  :data-reminder-chip="name"
                  @click="insert(`{${name}}`)"
                >
                  {{ '{' + name + '}' }}
                </button>
              </div>
              <p class="text-muted-foreground text-xs">
                <I18nT keypath="calendar.reminders.editor.branch" scope="global">
                  <template #branch>
                    <code>{{ branchExample }}</code>
                  </template>
                  <template #value>
                    <code>{}</code>
                  </template>
                </I18nT>
              </p>
            </div>
          </template>
        </EmbedForm>

        <div class="flex flex-col gap-2">
          <p class="text-sm font-medium">{{ t('calendar.reminders.editor.preview') }}</p>
          <EmbedPreview :template="draft" :fill="fill" />
        </div>
      </div>

      <DialogFooter class="gap-2 sm:justify-between">
        <Button
          variant="ghost"
          class="text-destructive hover:text-destructive"
          :disabled="readOnly || builtIn"
          data-reminder-reset
          @click="emit('reset')"
        >
          {{ t('calendar.reminders.editor.reset') }}
        </Button>
        <div class="flex gap-2">
          <Button variant="outline" @click="emit('update:open', false)">
            {{ t('calendar.reminders.editor.cancel') }}
          </Button>
          <Button :disabled="readOnly" data-reminder-apply @click="emit('save', draft)">
            {{ t('calendar.reminders.editor.apply') }}
          </Button>
        </div>
      </DialogFooter>
    </DialogScrollContent>
  </Dialog>
</template>
