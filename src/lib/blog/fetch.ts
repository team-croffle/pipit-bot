import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { pipeline, type Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

import { assertHostAllowed, BlockedAddressError, guardedLookup } from './address.js';

/**
 * Fetches one feed document, within limits: http(s) only, ten seconds in all, two
 * megabytes unpacked, three redirects — each checked like the first address.
 */

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;

/** Why a feed could not be read; the dashboard words each in the reader's language. */
export type FeedProblem =
  | 'timeout'
  | 'too-large'
  | 'http'
  | 'redirects'
  | 'blocked'
  | 'unreachable'
  | 'not-a-feed';

export class FeedReadError extends Error {
  public constructor(
    public readonly problem: FeedProblem,
    message: string,
  ) {
    super(message);
  }
}

export interface FeedValidators {
  etag: string | null;
  lastModified: string | null;
}

export type FeedResponse =
  | { notModified: true }
  | { notModified: false; body: string; url: string; validators: FeedValidators };

function open(url: URL, headers: Record<string, string>, signal: AbortSignal) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      reject(new FeedReadError('blocked', `${url.protocol} addresses are not read.`));
      return;
    }
    assertHostAllowed(url.hostname);
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    // agent: false — a kept-alive connection would outlive the check of its address.
    request(url, { headers, signal, lookup: guardedLookup, agent: false }, resolve)
      .on('error', reject)
      .end();
  });
}

function unpacked(response: IncomingMessage): Readable {
  const unpack = {
    gzip: createGunzip,
    'x-gzip': createGunzip,
    deflate: createInflate,
    br: createBrotliDecompress,
  }[response.headers['content-encoding']?.toLowerCase() ?? ''];
  // Errors of either stream reach the reader through the last one.
  return unpack ? pipeline(response, unpack(), () => undefined) : response;
}

async function readBody(response: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of unpacked(response) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BYTES) {
      response.destroy();
      throw new FeedReadError('too-large', 'The feed is larger than 2 MB.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The header's charset, else the XML declaration's, else UTF-8. */
function decodeBody(body: Buffer, contentType: string | undefined): string {
  const declared =
    /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1] ??
    /^[^<]*<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(body.toString('latin1', 0, 200))?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

async function follow(
  start: string,
  validators: FeedValidators | null,
  signal: AbortSignal,
): Promise<FeedResponse> {
  const headers: Record<string, string> = {
    'user-agent': 'pipit-bot (feed reader; +https://github.com/team-croffle/pipit-bot)',
    accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8',
    'accept-encoding': 'gzip, br',
    ...(validators?.etag ? { 'if-none-match': validators.etag } : {}),
    ...(validators?.lastModified ? { 'if-modified-since': validators.lastModified } : {}),
  };

  let url = new URL(start);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await open(url, headers, signal);
    const status = response.statusCode ?? 0;
    if (status === 304) {
      response.destroy();
      return { notModified: true };
    }
    if (status >= 300 && status < 400 && response.headers.location) {
      response.destroy();
      url = new URL(response.headers.location, url);
      continue;
    }
    if (status !== 200) {
      response.destroy();
      throw new FeedReadError('http', `The server answered ${status}.`);
    }
    const body = await readBody(response);
    return {
      notModified: false,
      body: decodeBody(body, response.headers['content-type']),
      url: url.href,
      validators: {
        etag: response.headers.etag ?? null,
        lastModified: response.headers['last-modified'] ?? null,
      },
    };
  }
  throw new FeedReadError('redirects', `More than ${MAX_REDIRECTS} redirects.`);
}

/** Throws `FeedReadError`, whatever went wrong. */
export async function fetchFeed(
  url: string,
  validators: FeedValidators | null = null,
  timeoutMs = TIMEOUT_MS,
): Promise<FeedResponse> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    return await follow(url, validators, signal);
  } catch (error) {
    if (error instanceof FeedReadError) {
      throw error;
    }
    if (error instanceof BlockedAddressError) {
      throw new FeedReadError('blocked', error.message);
    }
    if (signal.aborted) {
      throw new FeedReadError('timeout', `No complete answer within ${timeoutMs / 1000} seconds.`);
    }
    throw new FeedReadError('unreachable', error instanceof Error ? error.message : String(error));
  }
}
