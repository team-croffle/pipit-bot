import { readFileSync } from 'node:fs';

/**
 * The Google service account the bot reads team calendars as (lib/calendar/).
 *
 * WHY a service account rather than signing someone in: a Google sign-in from an app
 * Google has not reviewed hands out refresh tokens that expire after a week, so the
 * connection would quietly break every seven days. A service account key does not
 * expire, and each calendar is shared with the account's address for reading only.
 */
export interface GoogleServiceAccountConfig {
  /** The address calendars are shared with; shown on the dashboard. */
  clientEmail: string;
  /** PEM, from the key file's `private_key`. */
  privateKey: string;
}

/**
 * The key file Google hands out, from `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` (a file — how a
 * mounted secret usually arrives) or `GOOGLE_SERVICE_ACCOUNT_KEY` (the JSON itself, raw
 * or base64-encoded); the path wins when both are set, like the GitHub App key.
 *
 * WHY null when neither is set: the calendar is optional. Without a key the feature
 * stays off and the rest of the bot starts as before. A key that is set but unusable is
 * an error at start, so a typo never looks like "not configured".
 */
export function parseGoogleServiceAccount(): GoogleServiceAccountConfig | null {
  const text = readKeyText();
  if (text === null) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(
      'The Google service account key must be the JSON key file — set GOOGLE_SERVICE_ACCOUNT_KEY_PATH to the file, or GOOGLE_SERVICE_ACCOUNT_KEY to its contents (raw or base64-encoded)',
    );
  }

  const key = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<
    string,
    unknown
  >;
  const clientEmail = typeof key.client_email === 'string' ? key.client_email.trim() : '';
  const privateKey = typeof key.private_key === 'string' ? key.private_key : '';
  if (!clientEmail || !privateKey.includes('BEGIN')) {
    throw new Error(
      'The Google service account key has no client_email or private_key — use the JSON key of a service account',
    );
  }

  return { clientEmail, privateKey };
}

function readKeyText(): string | null {
  const path = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH?.trim();
  if (path) {
    try {
      return readFileSync(path, 'utf8').trim();
    } catch {
      throw new Error(`GOOGLE_SERVICE_ACCOUNT_KEY_PATH is set but ${path} could not be read`);
    }
  }

  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY?.trim();
  if (!raw) {
    return null;
  }

  return raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8').trim();
}
