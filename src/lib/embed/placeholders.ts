/**
 * The placeholder syntax of operator-written wording: `{name}`, `{name|tail}` and
 * `{name|when set|when empty}`.
 *
 * WHY it lives here rather than in one feature: GitHub notifications were the first to
 * use it, and calendar reminders use the same syntax so an operator learns it once.
 * Each feature brings its own list of variable names; nothing here knows any of them.
 */

const DEFAULT_MAX_LENGTH = 2000;

// WHY: a placeholder is `{name}`, `{name|tail}` or `{name|tail|fallback}`. A branch
// may carry `{}` to say where the value goes; without one the value is prefixed.
const PLACEHOLDER = /\{([a-z_]+)((?:\|(?:[^{}|]|\{\})*){0,2})\}/g;
const VALUE_SLOT = '{}';

function renderBranch(branch: string, value: string): string {
  return branch.includes(VALUE_SLOT) ? branch.replaceAll(VALUE_SLOT, value) : `${value}${branch}`;
}

/** Returns the variable names a template uses, including any that do not exist. */
export function readTemplateVariables(template: string): string[] {
  const found: string[] = [];
  for (const match of template.matchAll(PLACEHOLDER)) {
    const name = match[1];
    if (name && !found.includes(name)) {
      found.push(name);
    }
  }
  return found;
}

/** The names in a template that are not in `allowed` — surfaced as a save-time error. */
export function findUnusableVariables(template: string, allowed: readonly string[]): string[] {
  const permitted = new Set<string>(allowed);
  return readTemplateVariables(template).filter((name) => !permitted.has(name));
}

/**
 * Drops the placeholders of known variables that `allowed` leaves out, leaving the rest
 * of the text (and any unknown `{word}`) alone.
 */
export function stripDisallowedVariables(
  template: string,
  allowed: readonly string[],
  known: ReadonlySet<string>,
): string {
  const permitted = new Set<string>(allowed);
  return template.replaceAll(PLACEHOLDER, (whole, rawName: string) =>
    known.has(rawName) && !permitted.has(rawName) ? '' : whole,
  );
}

/**
 * Fills a template in a single pass. Substituted text is never rescanned, so a value
 * that happens to contain braces cannot introduce a placeholder of its own. A `{word}`
 * that is not in `known` is left as written.
 */
export function renderPlaceholders(
  template: string,
  values: Readonly<Record<string, string>>,
  known: ReadonlySet<string>,
): string {
  const rendered = template.replaceAll(PLACEHOLDER, (whole, rawName: string, rawTail: string) => {
    if (!known.has(rawName)) {
      return whole;
    }

    const value = values[rawName];
    const branches = rawTail ? rawTail.slice(1).split('|') : [];
    if (value) {
      return branches.length > 0 ? renderBranch(branches[0] ?? '', value) : value;
    }

    return branches.length > 1 ? (branches[1] ?? '') : '';
  });

  // WHY: nothing else is rewritten. The operator controls emptiness through the
  // fallback branch, and silently dropping their spacing would be more surprising.
  return rendered.trim();
}

/**
 * Validates one piece of template text. Returns '' for "unset"; throws when the text is
 * present but unusable — a typo caught on save instead of rendered as `{titel}` later.
 */
export function parseTemplateText(
  value: unknown,
  label: string,
  allowed: readonly string[],
  maxLength = DEFAULT_MAX_LENGTH,
): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }

  if (typeof value !== 'string') {
    throw new Error(`${label} must be text`);
  }

  if (value.length > maxLength) {
    throw new Error(`${label} must be ${maxLength} characters or fewer`);
  }

  const unusable = findUnusableVariables(value, allowed);
  if (unusable.length > 0) {
    throw new Error(`${label} cannot use: ${unusable.join(', ')}`);
  }

  return value;
}
