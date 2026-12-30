import { escapeMarkdown } from 'discord.js';

/**
 * Text someone outside the server wrote — a calendar event's title, a blog post's —
 * made safe to put in a message.
 *
 * WHY: whoever writes it picks the words. Escaping markdown and breaking `@` keeps a
 * title from forging a mention, `@everyone` or a masked link.
 */

const ZERO_WIDTH_SPACE = '​';
const TEXT_MAX = 200;
const ESCAPE_OPTIONS = {
  heading: true,
  bulletedList: true,
  numberedList: true,
  maskedLink: true,
} as const;

export function sanitizeExternalText(value: string | null): string {
  if (!value) {
    return '';
  }
  const collapsed = value.replaceAll(/\s+/g, ' ').trim();
  const clipped = collapsed.length > TEXT_MAX ? `${collapsed.slice(0, TEXT_MAX)}…` : collapsed;
  return escapeMarkdown(clipped, ESCAPE_OPTIONS).replaceAll('@', `@${ZERO_WIDTH_SPACE}`);
}

/**
 * The same, for the text of a masked link: `[here](https://…)`.
 *
 * WHY more is needed there: a title such as `a](https://elsewhere) [b` would close our
 * link and open its own, and Discord shows a masked link raw when its text holds an
 * address.
 */
export function sanitizeLinkText(value: string | null): string {
  return sanitizeExternalText(value)
    .replaceAll(/(\\*)([[\]])/g, (whole, slashes: string, bracket: string) =>
      // An even run of backslashes leaves the bracket bare.
      slashes.length % 2 === 0 ? `${slashes}\\${bracket}` : whole,
    )
    .replaceAll('://', `:${ZERO_WIDTH_SPACE}//`);
}
