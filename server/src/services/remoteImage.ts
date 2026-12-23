import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 20_000;

/** Addresses that belong to this computer or its network. A pasted link must never reach them. */
const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(address, prefix, 'ipv4');
/** Only global unicast IPv6 is public; 6to4, Teredo and documentation ranges inside it are not used here. */
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
for (const [address, prefix] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as const) {
  blocked.addSubnet(address, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return publicV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  return false;
}

function fail(message: string, statusCode = 400): Error {
  return Object.assign(new Error(message), { statusCode });
}

const PRIVATE = 'That link points to a private address. Use a public image link.';

// Checking inside the connection's own lookup means the address checked is the address used.
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
      return callback(fail(PRIVATE), '', 0);
    }
    if (options.all) return (callback as (e: null, a: typeof addresses) => void)(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

function parseImageUrl(raw: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw fail('Enter a full image link, starting with https://.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw fail('Enter a full image link, starting with https://.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !isPublicAddress(host)) throw fail(PRIVATE);
  return url;
}

/** Downloads an image from a public link. The caller still checks that the bytes are an image. */
export async function fetchRemoteImage(raw: string, maxBytes: number): Promise<{ bytes: Buffer; name?: string }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = parseImageUrl(raw);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const result = await requestOnce(url, maxBytes, signal);
      if ('bytes' in result) return { bytes: result.bytes, name: fileName(url) };
      url = parseImageUrl(result.location, url);
    }
  } catch (error) {
    if (signal.aborted) throw fail('The image took too long to download.', 504);
    if ((error as { statusCode?: number }).statusCode) throw error;
    throw fail('Could not download that image. Check the link.', 502);
  }
  throw fail('That link redirects too many times.', 502);
}

function fileName(url: URL): string | undefined {
  const last = url.pathname.split('/').pop() ?? '';
  try {
    return decodeURIComponent(last).slice(0, 200) || undefined;
  } catch {
    return last.slice(0, 200) || undefined;
  }
}

function requestOnce(url: URL, maxBytes: number, signal: AbortSignal): Promise<{ bytes: Buffer } | { location: string }> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.get(url, { signal, lookup: publicLookup, agent: false, headers: { accept: 'image/*' } }, (response) => {
      const status = response.statusCode ?? 0;
      const stop = (outcome: () => void) => {
        outcome();
        response.destroy();
      };
      if (status >= 300 && status < 400 && response.headers.location) {
        const { location } = response.headers;
        return stop(() => resolve({ location }));
      }
      if (status !== 200) return stop(() => reject(fail(`The link answered with an error (${status}).`, 502)));
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) return stop(() => reject(fail('Treatment image exceeds 12 MB.', 413)));
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ bytes: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    request.on('error', reject);
  });
}
