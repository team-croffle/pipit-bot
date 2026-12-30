import { createHash } from 'node:crypto';

import { XMLParser } from 'fast-xml-parser';

/**
 * Turns an RSS (2.0, 1.0) or Atom document into one plain list of posts.
 *
 * WHY entities are decoded here and not by the parser: a document may define its own
 * entities, which is how a small feed grows without end. With the parser's handling off
 * those are never expanded; the character references that feeds really use are.
 */

export interface FeedItem {
  /** What tells this post from the others, stable between reads. */
  key: string;
  title: string;
  link: string | null;
  published: Date | null;
}

export interface ParsedFeed {
  title: string | null;
  items: FeedItem[];
}

const TITLE_MAX = 300;
const KEY_MAX = 500;
/** More than any real feed lists; bounds the work a strange one can cause. */
const ITEMS_MAX = 500;

type Node = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  isArray: (name) => name === 'item' || name === 'entry' || name === 'link',
});

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  laquo: '«',
  raquo: '»',
  copy: '©',
  reg: '®',
  trade: '™',
};

function decode(text: string): string {
  return text.replaceAll(/&(?:#x([\da-f]+)|#(\d+)|([a-z]+));/gi, (whole, hex, dec, name) => {
    if (name) {
      return NAMED[name as string] ?? whole;
    }
    const code = hex ? Number.parseInt(hex as string, 16) : Number(dec);
    const valid = code > 0 && code <= 0x10_ff_ff && !(code >= 0xd8_00 && code <= 0xdf_ff);
    return valid ? String.fromCodePoint(code) : '';
  });
}

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The text of an element, whatever shape the parser gave it. */
function textOf(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return textOf(value[0]);
  }
  if (!isNode(value)) {
    return '';
  }
  // More than its own text for an Atom title of type xhtml, which holds markup.
  return Object.entries(value)
    .filter(([key]) => !key.startsWith('@'))
    .map(([, child]) => textOf(child))
    .join(' ');
}

/** Twice: a title is often HTML inside XML, so `&amp;#39;` stands for an apostrophe. */
function titleOf(value: unknown): string {
  const text = decode(decode(textOf(value)))
    .replaceAll(/\s+/g, ' ')
    .trim();
  return text.length > TITLE_MAX ? `${text.slice(0, TITLE_MAX)}…` : text;
}

function dateOf(...values: unknown[]): Date | null {
  for (const value of values) {
    const at = Date.parse(textOf(value).trim());
    if (!Number.isNaN(at)) {
      return new Date(at);
    }
  }
  return null;
}

/** An absolute http(s) address, or null. */
function absolute(raw: string, base: string): string | null {
  const text = decode(raw).trim();
  if (!text) {
    return null;
  }
  try {
    const url = new URL(text, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function linkOf(value: unknown, base: string): string | null {
  const links = Array.isArray(value) ? (value as unknown[]) : [value];
  // Atom: the alternate link is the post; others are the feed itself, enclosures, …
  for (const link of links) {
    if (isNode(link) && typeof link['@href'] === 'string') {
      const rel = link['@rel'] ?? 'alternate';
      if (rel === 'alternate') {
        return absolute(link['@href'], base);
      }
    }
  }
  for (const link of links) {
    const found = absolute(textOf(link), base);
    if (found) {
      return found;
    }
  }
  return null;
}

function hash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function toItem(node: Node, base: string): FeedItem | null {
  const title = titleOf(node.title);
  const guid = isNode(node.guid) ? node.guid : null;
  const id = decode(textOf(node.guid) || textOf(node.id) || textOf(node['@rdf:about'])).trim();
  // RSS: a guid is the post's address unless it says otherwise.
  const guidLink = node.guid && guid?.['@isPermaLink'] !== 'false' && /^https?:/i.test(id);
  const link = linkOf(node.link, base) ?? (guidLink ? absolute(id, base) : null);
  const published = dateOf(node.pubDate, node.published, node['dc:date'], node.updated);
  if (!id && !link && !title) {
    return null;
  }

  const key = id || link || hash(`${title}|${published?.toISOString() ?? ''}`);
  return { key: key.length > KEY_MAX ? hash(key) : key, title, link, published };
}

/** Null when the document is not a feed. `base` resolves relative links. */
export function parseFeed(xml: string, base: string): ParsedFeed | null {
  let root: unknown;
  try {
    root = parser.parse(xml);
  } catch {
    return null;
  }
  if (!isNode(root)) {
    return null;
  }

  const rss = isNode(root.rss) ? root.rss.channel : undefined;
  const rdf = isNode(root['rdf:RDF']) ? root['rdf:RDF'] : undefined;
  const atom = root.feed;
  const head = [rss, rdf?.channel, atom].find(isNode);
  if (!head) {
    return null;
  }

  const listed = (rdf ? rdf.item : (head.item ?? head.entry)) ?? [];
  const items = new Map<string, FeedItem>();
  for (const node of (Array.isArray(listed) ? listed : [listed]).slice(0, ITEMS_MAX)) {
    const item = isNode(node) ? toItem(node, base) : null;
    if (item && !items.has(item.key)) {
      items.set(item.key, item);
    }
  }
  return { title: titleOf(head.title) || null, items: [...items.values()] };
}
