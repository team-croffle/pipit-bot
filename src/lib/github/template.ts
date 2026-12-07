/**
 * The notification message template.
 *
 * The template itself is written by an operator through the dashboard, so it is
 * inserted as-is and may use any Discord markdown. Everything substituted into it
 * comes off the webhook payload and is sanitized by the caller — that boundary is
 * what keeps a pull request title from forging mentions or links.
 */

import {
  findUnusableVariables as findUnusable,
  parseTemplateText as parseText,
  readTemplateVariables,
  renderPlaceholders,
  stripDisallowedVariables as stripDisallowed,
} from '../embed/placeholders.js';
import type { GithubEventToggles } from './settings.js';

const MAX_TEMPLATE_LENGTH = 2000;

export const TEMPLATE_VARIABLES = [
  'repo',
  'pr_number',
  'pr_url',
  'pr_title',
  'event',
  'actor',
  'author',
  'assignee',
  'assignees',
  'reviewers',
  'mentions',
] as const;

export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

export type TemplateValues = Record<TemplateVariable, string>;

export type GithubEventKey = keyof GithubEventToggles;

// Describe the subject rather than the action, so every event carries them.
const COMMON: readonly TemplateVariable[] = ['repo', 'pr_number', 'pr_url', 'pr_title', 'event'];

/**
 * What each event can actually fill in.
 *
 * WHY this is not one flat list: `{actor}` is a different person per event, and two
 * variables are only sometimes populated. `{reviewers}` reads `requested_reviewers`,
 * which GitHub empties once the review lands — offering it on `reviewSubmitted` or
 * `pullRequestMerged` produced wording that silently rendered to nothing. Rejecting
 * those at save time is the same bargain `findUnknownVariables` already makes: catch
 * it in the dashboard, not in a channel three days later.
 */
export const EVENT_VARIABLES: Record<GithubEventKey, readonly TemplateVariable[]> = {
  pullRequestOpened: [...COMMON, 'actor', 'author', 'reviewers', 'assignees', 'mentions'],
  pullRequestUpdated: [...COMMON, 'actor', 'author', 'reviewers', 'assignees', 'mentions'],
  pullRequestAssigned: [
    ...COMMON,
    'actor',
    'author',
    'assignee',
    'assignees',
    'reviewers',
    'mentions',
  ],
  // `{assignee}` is the reviewer who was just asked; `{reviewers}` everyone still asked.
  pullRequestReviewRequested: [
    ...COMMON,
    'actor',
    'author',
    'assignee',
    'assignees',
    'reviewers',
    'mentions',
  ],
  // A review names its own author in {actor}; the outstanding request list is what
  // GitHub has just emptied, so it is not offered.
  pullRequestChangesRequested: [...COMMON, 'actor', 'author', 'assignees', 'mentions'],
  pullRequestApproved: [...COMMON, 'actor', 'author', 'assignees', 'mentions'],
  pullRequestMerged: [...COMMON, 'actor', 'author', 'assignees', 'mentions'],
  pullRequestClosed: [...COMMON, 'actor', 'author', 'assignees', 'mentions'],
  pullRequestReopened: [...COMMON, 'actor', 'author', 'reviewers', 'assignees', 'mentions'],
  // A reminder is built from the pull request as it stands, not from an event: its
  // `{actor}` is the author, and `{reviewers}` the people who have not reviewed yet.
  pullRequestReminded: [...COMMON, 'actor', 'author', 'reviewers', 'assignees', 'mentions'],
  issueOpened: [...COMMON, 'actor', 'author', 'assignees', 'mentions'],
  issueAssigned: [...COMMON, 'actor', 'assignee', 'assignees', 'mentions'],
  issueResolved: [...COMMON, 'actor', 'author', 'assignees', 'mentions'],
  issueClosed: [...COMMON, 'actor', 'author', 'assignees', 'mentions'],
  issueReopened: [...COMMON, 'actor', 'author', 'assignees', 'mentions'],
  // Like the pull request reminder, read off the issue as it stands: `{actor}` is the
  // author. Issues have no reviewers, so the assignees are who it is waiting on.
  issueReminded: [...COMMON, 'actor', 'author', 'assignees', 'mentions'],
  commentCreated: [...COMMON, 'actor', 'author', 'mentions'],
};

/**
 * What `{event}` renders as.
 *
 * A couple of events carry a different label depending on the action behind them —
 * a comment reads "Review Comment" when it was left on a diff — so the handler
 * overrides those. This table is the rest, and it is also what the dashboard fills
 * `{event}` with when it draws a preview: without it every event previewed with the
 * same word.
 */
export const EVENT_LABELS: Record<GithubEventKey, string> = {
  pullRequestOpened: 'PR Open',
  pullRequestUpdated: 'PR Updated',
  pullRequestAssigned: 'PR Assigned',
  pullRequestReviewRequested: 'Review Requested',
  pullRequestChangesRequested: 'Changes Requested',
  pullRequestApproved: 'Approved',
  pullRequestMerged: 'PR Merged',
  pullRequestClosed: 'PR Closed',
  pullRequestReopened: 'PR Reopened',
  pullRequestReminded: 'PR Reminder',
  issueOpened: 'Issue Open',
  issueAssigned: 'Issue Assigned',
  issueResolved: 'Issue Resolved',
  issueClosed: 'Issue Closed',
  issueReopened: 'Issue Reopened',
  issueReminded: 'Issue Reminder',
  commentCreated: 'Comment',
};

const NAMES = new Set<string>(TEMPLATE_VARIABLES);

// The placeholder engine is shared with calendar reminders (lib/embed/placeholders.ts);
// these keep GitHub's own signatures, bound to its variable list.

/** Returns the variable names a template uses, including any that do not exist. */
export { readTemplateVariables };

/**
 * The names in a template that it may not use — surfaced as a save-time error.
 * Without `allowed` this is "is it a variable at all"; with one it also asks whether
 * the event being edited can fill it in.
 */
export function findUnusableVariables(
  template: string,
  allowed: readonly TemplateVariable[] = TEMPLATE_VARIABLES,
): string[] {
  return findUnusable(template, allowed);
}

/**
 * Drops the placeholders an event cannot fill, leaving the rest of the text alone.
 *
 * WHY this exists next to the strict check: wording saved before per-event scoping
 * may name a variable the event no longer offers. Refusing to parse it would make
 * the whole settings file unreadable and reset every other setting with it, so the
 * migration path prunes where the dashboard path rejects.
 */
export function stripDisallowedVariables(
  template: string,
  allowed: readonly TemplateVariable[],
): string {
  return stripDisallowed(template, allowed, NAMES);
}

/**
 * Fills a template in a single pass. Substituted text is never rescanned, so a
 * value that happens to contain braces cannot introduce a placeholder of its own.
 */
export function renderTemplate(template: string, values: TemplateValues): string {
  return renderPlaceholders(template, values, NAMES);
}

/**
 * Validates one piece of template text. Returns '' for "unset"; throws when the text
 * is present but unusable.
 *
 * WHY the variable check happens on save: a typo would otherwise sit in the template
 * until an event fired, and then render as literal `{revewers}` in a channel — or as
 * nothing at all.
 */
export function parseTemplateText(
  value: unknown,
  label: string,
  allowed: readonly TemplateVariable[] = TEMPLATE_VARIABLES,
  maxLength = MAX_TEMPLATE_LENGTH,
): string {
  return parseText(value, label, allowed, maxLength);
}
