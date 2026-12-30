import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/**
 * Which addresses a feed may be read from.
 *
 * WHY: whoever may edit the blog settings chooses an address and the bot, inside the
 * operator's network, fetches it. Without a limit the dashboard could be used to probe
 * the database, the music worker or a router. Private addresses are refused unless the
 * operator allows them (`BLOG_ALLOW_PRIVATE_ADDRESSES`) for a blog on their own network.
 */

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}

/** Global unicast; every other IPv6 range is local, multicast or reserved. */
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
/** Ranges that carry an IPv4 address inside, which would slip past the list above. */
const tunnelled = new BlockList();
tunnelled.addSubnet('2002::', 16, 'ipv6');
tunnelled.addSubnet('2001::', 32, 'ipv6');

let allowPrivate = false;

/** Set once at start, from the environment. */
export function setAllowPrivateAddresses(allow: boolean): void {
  allowPrivate = allow;
}

export function isAllowedAddress(address: string): boolean {
  if (allowPrivate) {
    return true;
  }
  const family = isIP(address);
  if (family === 4) {
    return !blocked.check(address, 'ipv4');
  }
  return family === 6 && publicV6.check(address, 'ipv6') && !tunnelled.check(address, 'ipv6');
}

export class BlockedAddressError extends Error {
  public constructor(host: string) {
    super(`${host} is a private address.`);
  }
}

/**
 * Resolves a host for a connection and hands over only the addresses allowed.
 *
 * WHY inside the lookup rather than a check before the request: the connection uses
 * exactly the answer that was checked, so a name that resolves differently the second
 * time gains nothing.
 */
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) {
      callback(error, []);
      return;
    }
    const allowed = addresses.filter((entry) => isAllowedAddress(entry.address));
    if (allowed.length === 0) {
      callback(new BlockedAddressError(hostname), []);
    } else if (options.all) {
      callback(null, allowed);
    } else {
      callback(null, allowed[0].address, allowed[0].family);
    }
  });
};

/** For a host written as an address, which is never looked up. */
export function assertHostAllowed(hostname: string): void {
  const host = hostname.replaceAll(/^\[|\]$/g, '');
  if (isIP(host) && !isAllowedAddress(host)) {
    throw new BlockedAddressError(host);
  }
}
