// Reads a page for its title and icon. The network is handed in, so the
// browser tests (test/webLinks.test.tsx) read this on a pretend one.
//
// The address is whatever somebody typed, so this never becomes a way into a
// private network: public names only, checked again at every redirect, and
// nothing of the page is returned but its title and a real image.
import { dataUrl, iconsOf, imageType, isGate, isPublicAddress, publicUrl, titleOf } from "./page.ts";

export interface Preview {
  title: string | null;
  icon: string | null;
}

export interface Network {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** The IP addresses a name has; null where they can't be looked up. */
  resolve: (host: string) => Promise<string[] | null>;
}

const PAGE_MS = 5000;
const ICONS_MS = 3000;
const MAX_REDIRECTS = 5;
const MAX_PAGE = 1024 * 1024;
// As a data: URL it stays under the limit on issue_web_links.icon.
const MAX_ICON = 64 * 1024;

interface Read {
  url: string;
  ok: boolean;
  type: string;
  bytes: Uint8Array;
  /** Not cut short by the limit. */
  whole: boolean;
}

/** The body up to a limit, or as far as `until` appears in it. */
async function readBody(res: Response, limit: number, until?: RegExp) {
  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let whole = true;
  let tail = "";
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    const text = until ? tail + new TextDecoder("latin1").decode(value) : "";
    tail = text.slice(-16);
    if (size > limit || until?.test(text)) {
      whole = false;
      await reader.cancel().catch(() => {});
      break;
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return { bytes, whole };
}

/** One address read, following redirects by hand so each is checked; null if it may not or can't be. */
async function read(net: Network, address: string, accept: string, limit: number, signal: AbortSignal,
  until?: RegExp): Promise<Read | null> {
  let url = publicUrl(address);
  for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
    const ips = await net.resolve(url.hostname);
    if (ips?.some((ip) => !isPublicAddress(ip))) return null;
    const res = await net.fetch(url.href, {
      redirect: "manual",
      signal,
      headers: { Accept: accept, "Accept-Language": "en", "User-Agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)" },
    });
    const to = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && to) {
      await res.body?.cancel().catch(() => {});
      url = publicUrl(to, url.href);
      continue;
    }
    return { url: url.href, ok: res.ok, type: res.headers.get("content-type") ?? "", ...await readBody(res, limit, until) };
  }
  return null;
}

function decode({ bytes, type }: Read) {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** The first of these that is a small enough image. */
async function firstIcon(net: Network, addresses: string[], signal: AbortSignal) {
  for (const address of addresses) {
    // Some pages carry their icon in themselves; only as bytes, checked like any other.
    const inline = /^data:image\/[\w.+-]+;base64,([A-Za-z0-9+/]+=*)$/.exec(address);
    try {
      const bytes = inline
        ? Uint8Array.from(atob(inline[1]), (c) => c.charCodeAt(0))
        : await read(net, address, "image/*", MAX_ICON, signal).then((r) => (r?.ok && r.whole ? r.bytes : null));
      const type = bytes && bytes.length <= MAX_ICON && imageType(bytes);
      if (type) return dataUrl(type, bytes);
    } catch {
      // Unreachable, or too slow: the next one.
    }
  }
  return null;
}

/** What could be found out about a page; nothing at all is an answer too. */
export async function preview(net: Network, address: string): Promise<Preview> {
  const asked = publicUrl(address);
  if (!asked) return { title: null, icon: null };
  let title: string | null = null;
  let icons = [new URL("/favicon.ico", asked).href];
  try {
    const page = await read(net, asked.href, "text/html,application/xhtml+xml", MAX_PAGE, AbortSignal.timeout(PAGE_MS),
      /<\/head/i);
    if (page && /html/i.test(page.type)) {
      const html = decode(page);
      const found = titleOf(html);
      // A sign-in page's title and icon are its own, not the linked page's.
      if (!isGate(asked.href, page.url, found)) {
        if (page.ok) title = found;
        icons = iconsOf(html, page.url);
      }
    }
  } catch {
    // Unreachable, or too slow: the site may still have an icon.
  }
  return { title, icon: await firstIcon(net, icons, AbortSignal.timeout(ICONS_MS)) };
}
