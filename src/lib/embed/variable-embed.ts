/**
 * An operator's embed whose every part may use placeholders (`{title}`, `{name|a|b}`) —
 * checked against a feature's variable list on save, filled on send.
 *
 * GitHub notifications keep their own copy of this (github/embed-template.ts) because
 * they also migrate the v0.6.2 one-string form; new features use this one.
 */

import type { APIEmbed } from 'discord.js';

import { parseTemplateText, renderPlaceholders } from './placeholders.js';
import {
  buildApiEmbed,
  clipText,
  emptyEmbedTemplate,
  EMBED_LIMIT,
  MAX_EMBED_FIELDS,
  parseEmbedColor,
  type EmbedFieldTemplate,
  type EmbedTemplate,
} from './template.js';

function parseFields(
  value: unknown,
  label: string,
  allowed: readonly string[],
): EmbedFieldTemplate[] {
  if (value === null || value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error(`${label} fields must be an array`);
  }

  return value.slice(0, MAX_EMBED_FIELDS).map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`${label} field ${index + 1} is not an object`);
    }
    const row = item as Record<string, unknown>;
    const at = `${label} field ${index + 1}`;
    return {
      name: parseTemplateText(row.name, `${at} name`, allowed, EMBED_LIMIT.title),
      value: parseTemplateText(row.value, `${at} value`, allowed, EMBED_LIMIT.description),
      inline: row.inline === true,
    };
  });
}

/** Validates a stored template; throws what is wrong (an unknown variable included). */
export function parseVariableEmbed(
  value: unknown,
  label: string,
  allowed: readonly string[],
): EmbedTemplate {
  if (value === null || value === undefined) {
    return emptyEmbedTemplate();
  }
  if (typeof value !== 'object') {
    throw new Error(`${label} must be an object`);
  }

  const row = value as Record<string, unknown>;
  return {
    content: parseTemplateText(row.content, `${label} content`, allowed, EMBED_LIMIT.content),
    title: parseTemplateText(row.title, `${label} title`, allowed, EMBED_LIMIT.title),
    description: parseTemplateText(
      row.description,
      `${label} description`,
      allowed,
      EMBED_LIMIT.description,
    ),
    fields: parseFields(row.fields, label, allowed),
    footer: parseTemplateText(row.footer, `${label} footer`, allowed, EMBED_LIMIT.footer),
    color: parseEmbedColor(row.color, `${label} colour`),
    showTimestamp: row.showTimestamp === true,
  };
}

/** True when the template would send nothing at all. */
export function isEmptyEmbed(template: EmbedTemplate): boolean {
  return (
    !template.content &&
    !template.title &&
    !template.description &&
    !template.footer &&
    template.fields.length === 0
  );
}

/**
 * Fills the template. Anything that renders empty is left out rather than sent as a
 * blank line; `url` puts a link on the title.
 */
export function renderVariableEmbed(
  template: EmbedTemplate,
  values: Readonly<Record<string, string>>,
  known: ReadonlySet<string>,
  options: { url?: string; now?: Date } = {},
): { content: string; embed: APIEmbed | undefined } {
  const fill = (text: string, max: number) =>
    clipText(renderPlaceholders(text, values, known), max);
  return {
    content: fill(template.content, EMBED_LIMIT.content),
    embed: buildApiEmbed(
      {
        title: fill(template.title, EMBED_LIMIT.title),
        description: fill(template.description, EMBED_LIMIT.description),
        footer: fill(template.footer, EMBED_LIMIT.footer),
        fields: template.fields.map((field) => ({
          name: fill(field.name, EMBED_LIMIT.fieldName),
          value: fill(field.value, EMBED_LIMIT.fieldValue),
          inline: field.inline,
        })),
        url: options.url,
        color: template.color,
        showTimestamp: template.showTimestamp,
      },
      options.now,
    ),
  };
}
