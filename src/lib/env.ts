import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { setup } from '@skyra/env-utilities';

import { rootDir } from './constants.js';
import { parseAuthEnv, type AuthEnvConfig } from './env-auth.js';
import { parseGoogleServiceAccount, type GoogleServiceAccountConfig } from './env-google.js';

export interface GithubAppConfig {
  appId: string;
  /** PEM. Accepted base64-encoded too, since a PEM does not survive every .env. */
  privateKey: string;
  /** null asks the API which installation this is, and remembers the answer. */
  installationId: number | null;
}

export interface EnvConfig {
  botToken: string;
  streamRoot: string;
  musicWorkerUrl: string;
  pipitApiUrl: string;
  apiPort: number;
  internalToken: string;
  githubWebhookSecret: string | null;
  githubApp: GithubAppConfig | null;
  /** Reads team calendars (env-google.ts); null leaves the calendar off. */
  googleServiceAccount: GoogleServiceAccountConfig | null;
  /** Lets blog feeds come from private addresses (blog/address.ts); off unless set to true. */
  blogAllowPrivateAddresses: boolean;
  dashboardAdminGroups: string[];
  /** Dashboard sign-in (env-auth.ts). */
  auth: AuthEnvConfig;
  /** The dashboard's public address, without a trailing slash; null when it is not known. */
  dashboardUrl: string | null;
  /** PostgreSQL; required to run, checked when connecting (src/lib/db/client.ts). */
  database: DatabaseConfig | null;
  nodeEnv: string;
}

/**
 * Where PostgreSQL is: its parts (`DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USERNAME`,
 * `DATABASE_PASSWORD`, `DATABASE_NAME`), or one `DATABASE_URL`.
 *
 * WHY parts first in the docs: a password with `@`, `:` or `/` in it needs no escaping
 * this way. WHY the URL still wins when it is set: a managed database often hands out
 * only a URL, and options such as `sslmode` ride along in it.
 */
export type DatabaseConfig =
  | { url: string }
  | { host: string; port: number; username?: string; password?: string; name?: string };

function parseDatabase(): DatabaseConfig | null {
  const url = process.env.DATABASE_URL?.trim();
  if (url) {
    return { url };
  }

  const value = (key: string) => process.env[key]?.trim() || undefined;
  const host = value('DATABASE_HOST');
  if (!host) {
    const given = [
      'DATABASE_PORT',
      'DATABASE_USERNAME',
      'DATABASE_PASSWORD',
      'DATABASE_NAME',
    ].filter((key) => value(key) !== undefined);
    if (given.length > 0) {
      throw new Error(
        `DATABASE_HOST is required when ${given.join(', ')} ${given.length === 1 ? 'is' : 'are'} set.`,
      );
    }

    return null;
  }

  const portText = value('DATABASE_PORT');
  const port = portText === undefined ? 5432 : Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Invalid DATABASE_PORT="${portText}". Expected a port number.`);
  }

  return {
    host,
    port,
    username: value('DATABASE_USERNAME'),
    // Not trimmed: spaces at either end may be part of a password.
    password: process.env.DATABASE_PASSWORD || undefined,
    name: value('DATABASE_NAME'),
  };
}

function parsePort(raw: string | undefined, fallback: number): number {
  const value = Number(raw ?? fallback);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid port value: ${raw}`);
  }

  return value;
}

function parseGroupList(raw: string | undefined, fallback: string[]): string[] {
  if (!raw?.trim()) {
    return fallback;
  }

  return raw
    .split(',')
    .map((group) => group.trim())
    .filter((group) => group.length > 0);
}

/**
 * Reads the App credentials used to list repositories and organisation members.
 *
 * WHY it returns null instead of throwing when unset: this only feeds two dashboard
 * pickers. A bot that cannot reach the API still receives webhooks and still posts
 * reminders, so a missing credential disables a convenience, not the feature.
 */
/**
 * Reads the App private key from a file or from the environment.
 *
 * WHY the path wins: a PEM is multi-line, which `.env` carries badly, and a secret
 * mounted as a file is the usual shape in a container. When both are set the file is
 * the more deliberate of the two, so it decides.
 */
function readPrivateKey(): string | null {
  const path = process.env.GITHUB_APP_PRIVATE_KEY_PATH?.trim();
  if (path) {
    try {
      return readFileSync(path, 'utf8').trim();
    } catch {
      throw new Error(`GITHUB_APP_PRIVATE_KEY_PATH is set but ${path} could not be read`);
    }
  }

  const raw = process.env.GITHUB_APP_PRIVATE_KEY?.trim();
  if (!raw) {
    return null;
  }

  // An escaped-newline PEM survives .env; a base64 one avoids the question entirely.
  return raw.includes('BEGIN')
    ? raw.replaceAll(String.raw`\n`, '\n')
    : Buffer.from(raw, 'base64').toString('utf8');
}

function parseGithubApp(): GithubAppConfig | null {
  const appId = process.env.GITHUB_APP_ID?.trim();
  const privateKey = readPrivateKey();
  if (!appId || !privateKey) {
    return null;
  }

  if (!privateKey.includes('BEGIN')) {
    throw new Error(
      'The GitHub App private key must be a PEM — set GITHUB_APP_PRIVATE_KEY_PATH to a file, or GITHUB_APP_PRIVATE_KEY to the PEM itself (raw or base64-encoded)',
    );
  }

  const rawInstallation = process.env.GITHUB_APP_INSTALLATION_ID?.trim();
  if (rawInstallation && !/^\d+$/.test(rawInstallation)) {
    throw new Error('GITHUB_APP_INSTALLATION_ID must be a number');
  }

  return {
    appId,
    privateKey,
    installationId: rawInstallation ? Number(rawInstallation) : null,
  };
}

export function loadEnv(): EnvConfig {
  setup({ path: join(rootDir, '.env') });

  const botToken = process.env.BOT_TOKEN;
  if (!botToken) {
    throw new Error('BOT_TOKEN is required');
  }

  const streamRoot = process.env.STREAM_ROOT;
  if (!streamRoot) {
    throw new Error('STREAM_ROOT is required');
  }

  const musicWorkerUrl = process.env.MUSIC_WORKER_URL;
  if (!musicWorkerUrl) {
    throw new Error('MUSIC_WORKER_URL is required');
  }

  const internalToken = process.env.INTERNAL_TOKEN;
  if (!internalToken) {
    throw new Error('INTERNAL_TOKEN is required');
  }

  const apiPort = parsePort(process.env.API_PORT, 3000);
  const pipitApiUrl = (process.env.PIPIT_API_URL ?? `http://127.0.0.1:${apiPort}`).replace(
    /\/$/,
    '',
  );

  const nodeEnv = process.env.NODE_ENV ?? 'development';

  return {
    botToken,
    streamRoot,
    musicWorkerUrl: musicWorkerUrl.replace(/\/$/, ''),
    pipitApiUrl,
    apiPort,
    internalToken,
    githubWebhookSecret: process.env.GITHUB_WEBHOOK_SECRET?.trim() || null,
    githubApp: parseGithubApp(),
    googleServiceAccount: parseGoogleServiceAccount(),
    blogAllowPrivateAddresses:
      process.env.BLOG_ALLOW_PRIVATE_ADDRESSES?.trim().toLowerCase() === 'true',
    dashboardAdminGroups: parseGroupList(process.env.DASHBOARD_ADMIN_GROUPS, ['pipit-admins']),
    auth: parseAuthEnv(nodeEnv),
    dashboardUrl: parseDashboardUrl(),
    database: parseDatabase(),
    nodeEnv,
  };
}

/**
 * Where people open the dashboard — for the music channel remote's link and the sign-in
 * callbacks. DASHBOARD_URL when set; otherwise the origin of the retired
 * OIDC_REDIRECT_URI, which named the dashboard's public address before v0.8.2 (a warning
 * says so at start); otherwise unknown: the remote has no link and sign-in takes the
 * address from each request.
 *
 * Only http(s): Discord refuses a link button with any other scheme, and with it the
 * whole banner message.
 */
function parseDashboardUrl(): string | null {
  const raw = process.env.DASHBOARD_URL?.trim();
  if (raw) {
    const url = parseHttpUrl(raw);
    if (!url) {
      throw new Error(`Invalid DASHBOARD_URL="${raw}". Expected an http or https URL.`);
    }

    return url.href.replace(/\/$/, '');
  }

  const legacy = process.env.OIDC_REDIRECT_URI?.trim();
  return legacy ? (parseHttpUrl(legacy)?.origin ?? null) : null;
}

/** An http(s) URL, or null — `URL.canParse` is not in every Node this runs on. */
function parseHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

let cached: EnvConfig | undefined;

export function getEnv(): EnvConfig {
  if (!cached) {
    cached = loadEnv();
  }

  return cached;
}

export type { AuthEnvConfig, OidcConfig } from './env-auth.js';
export type { GoogleServiceAccountConfig } from './env-google.js';

declare module '@sapphire/pieces' {
  interface Container {
    config: EnvConfig;
  }
}
