/**
 * Reads one of the JSON settings files under `data/`.
 *
 * WHY this exists: every loader used to swallow a parse failure and start from
 * defaults, with no log line and nothing on the dashboard. The feature simply looked
 * switched off. Worse, the next save from the dashboard overwrote the damaged file
 * with those defaults, and whatever had been in it was gone for good.
 *
 * A file that does not exist is a fresh install and is not an error. A file that
 * exists but cannot be read or parsed is: it is logged, a copy is kept beside it so
 * the original survives a later save, and the message travels to the dashboard.
 */

import { randomUUID } from 'node:crypto';
import { chownSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { chown, copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

import { container } from '@sapphire/framework';

export interface LoadedSettings<T> {
  value: T;
  /** Set when the file existed but could not be used; defaults are in `value`. */
  error: string | null;
}

interface LoadOptions<T> {
  path: string;
  /** How the file is called in messages, e.g. "GitHub notification settings". */
  label: string;
  parse: (raw: unknown) => T;
  empty: () => T;
  /** Overrides the plain read, for a loader that also knows an older path. */
  read?: () => Promise<string>;
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

export async function loadSettingsFile<T>(options: LoadOptions<T>): Promise<LoadedSettings<T>> {
  let text: string;
  try {
    text = await (options.read ?? (() => readFile(options.path, 'utf8')))();
  } catch (error) {
    if (isMissing(error)) {
      return { value: options.empty(), error: null };
    }

    return { value: options.empty(), error: report(options, 'could not be read', error) };
  }

  try {
    return { value: options.parse(JSON.parse(text) as unknown), error: null };
  } catch (error) {
    const backup = `${options.path}.broken-${new Date().toISOString().replaceAll(':', '-')}`;
    try {
      await copyFile(options.path, backup);
    } catch {
      // The original is still there; the log and the dashboard say what happened.
    }

    return {
      value: options.empty(),
      error: report(options, `is not valid (a copy was kept as ${basename(backup)})`, error),
    };
  }
}

function report<T>(options: LoadOptions<T>, what: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  const message = `${options.label} ${what}: ${detail}. Defaults are in use until the file is fixed or saved over.`;
  container.logger.error(`[settings] ${message}`);
  return message;
}

function serialize(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * Writes a settings file whole or not at all.
 *
 * WHY beside it and then renamed: a stop in the middle of writing in place leaves half a
 * file, which the next start can only set aside for defaults. The name is new each time,
 * so two saves at once cannot mix.
 *
 * WHY the owner and mode are carried over: a rename puts a new file there. In a container
 * it would belong to root, and the person who edits it on the host could no longer save.
 */
export async function writeSettingsFile(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const before = await stat(path).catch(() => null);
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, serialize(value), {
      mode: (before?.mode ?? 0o666) & 0o777,
      flush: true,
    });
    if (before) {
      // Only root may give a file away; anyone else already owns what they write.
      await chown(temporary, before.uid, before.gid).catch(() => undefined);
    }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** The same for the one store that saves synchronously (runtime-config.ts). */
export function writeSettingsFileSync(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const before = statSync(path, { throwIfNoEntry: false });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, serialize(value), {
      mode: (before?.mode ?? 0o666) & 0o777,
      flush: true,
    });
    if (before) {
      try {
        chownSync(temporary, before.uid, before.gid);
      } catch {
        // As above.
      }
    }
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
