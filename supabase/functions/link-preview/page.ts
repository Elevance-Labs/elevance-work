// Making sense of a page someone linked to: which addresses may be read at
// all, and the title and icons in its HTML. Pure: the browser tests
// (test/webLinks.test.tsx) read it.

/** Mirrors the title's limit on issue_web_links. */
const MAX_TITLE = 200;

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

const PRIVATE_NAMES = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|test|invalid|onion)$/;

/**
 * The address, if it is one on the public web that may be read from here:
 * http(s) on the usual port, by name (never an IP address), no password in it.
 */
export function publicUrl(raw: unknown, base?: string): URL | null {
  let url: URL;
  try {
    url = new URL(String(raw), base);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/\.$/, "");
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.port || url.username || url.password) return null;
  // URL writes every form of an IPv4 address (0x7f.1, 2130706433) as four numbers.
  if (!host.includes(".") || host.startsWith("[") || /^[\d.]+$/.test(host) || PRIVATE_NAMES.test(host)) return null;
  return url;
}

/** Whether an IP address a name resolved to is out on the internet, not inside somebody's network. */
export function isPublicAddress(ip: string): boolean {
  if (ip.includes(":")) {
    const [first, second] = ip.split(":").map((part) => parseInt(part || "0", 16));
    // Global unicast only, less the ranges that wrap an IPv4 address (Teredo, 6to4).
    return first >= 0x2000 && first <= 0x3fff && first !== 0x2002 && !(first === 0x2001 && second === 0);
  }
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b, c] = parts;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)));
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", middot: "·", bull: "•",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", copy: "©", reg: "®", trade: "™",
};

function decodeEntities(text: string) {
  return text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (whole, hex, dec, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

type Attributes = Record<string, string>;

/** Every <name …> tag's attributes. Reads the page once, whatever is in it. */
function tags(html: string, name: string): Attributes[] {
  const found: Attributes[] = [];
  const opening = new RegExp(`<${name}(?=[\\s/>])`, "gi");
  while (opening.exec(html)) {
    const start = opening.lastIndex;
    let end = start;
    let quote = "";
    // A tag this long isn't one: a quote was left open.
    for (; end < html.length && end - start < 5000; end++) {
      const ch = html[end];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ">") break;
    }
    opening.lastIndex = end;
    const attributes: Attributes = {};
    for (const m of html.slice(start, end).matchAll(/([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      attributes[m[1].toLowerCase()] ??= decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
    }
    found.push(attributes);
  }
  return found;
}

const tidy = (text: string | undefined) => {
  const title = (text ?? "").replace(/\s+/g, " ").trim();
  return title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).trimEnd()}…` : title;
};

/** What the page calls itself: the title it gives for sharing, else its own. */
export function titleOf(html: string): string | null {
  const metas = tags(html, "meta");
  const meta = (key: string) => tidy(metas.find((m) => (m.property ?? m.name)?.toLowerCase() === key && m.content?.trim())?.content);
  const own = () => tidy(decodeEntities(/<title(?:\s[^>]{0,500})?>([\s\S]{0,2000}?)<\/title/i.exec(html)?.[1] ?? ""));
  return meta("og:title") || meta("twitter:title") || own() || null;
}

/** The page's icons, the one best shown small first; every site may have a /favicon.ico. */
export function iconsOf(html: string, page: string): string[] {
  const score = (link: Attributes) => {
    const rel = link.rel.toLowerCase().split(/\s+/);
    if (!rel.includes("icon")) return rel.some((r) => r.startsWith("apple-touch-icon")) ? 1 : 0;
    // Drawn at 16 to 20 px, twice that on a sharp screen.
    const size = parseInt(link.sizes ?? "", 10);
    return size >= 32 && size <= 64 ? 4 : /svg/i.test(`${link.type} ${link.href}`) ? 3 : 2;
  };
  const icons = tags(html, "link").filter((l) => l.rel && l.href)
    .map((link) => ({ href: link.href, score: score(link) })).filter((l) => l.score > 0)
    .sort((a, b) => b.score - a.score)
    .flatMap(({ href }) => {
      try {
        return [new URL(href, page).href];
      } catch {
        return [];
      }
    });
  return [...new Set([...icons.slice(0, 3), new URL("/favicon.ico", page).href])];
}

/** Whether what was read is a sign-in or "are you human" page rather than the page linked to. */
export function isGate(asked: string, landed: string, title: string | null): boolean {
  const gate = /(^|[/.])(log-?in|sign-?in|sso|saml2?|oauth2?|authorize|challenge)([/.]|$)/i;
  const at = (url: string) => {
    const { hostname, pathname } = new URL(url);
    return /^(accounts|login|signin|auth|sso)\./.test(hostname) || gate.test(pathname);
  };
  return (at(landed) && !at(asked)) ||
    /^(log ?in|sign ?in|just a moment|attention required|access denied|are you a robot|robot check)\b/i.test(title ?? "");
}

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

/** What kind of image these bytes are (never what the site says they are), or null. */
export function imageType(bytes: Uint8Array): string | null {
  const starts = (...signature: number[]) => signature.every((b, i) => bytes[i] === b);
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0x00, 0x00, 0x01, 0x00)) return "image/x-icon";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (ascii(0, 4) === "GIF8") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  // Shown only as an <img>, where an SVG runs and loads nothing.
  const text = new TextDecoder().decode(bytes.subarray(0, 2000)).trimStart();
  return /^<(\?xml|!--|!doctype svg|svg)/i.test(text) && /<svg[\s>]/i.test(text) ? "image/svg+xml" : null;
}

export function dataUrl(type: string, bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${type};base64,${btoa(binary)}`;
}
