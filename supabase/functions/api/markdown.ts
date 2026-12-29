// Rich text (the editor's sanitised HTML) as Markdown for an AI tool to read,
// and its Markdown back as HTML, using only what lib/richText.ts allows:
// headings, emphasis, code, links, nested lists, quotes, tables, mentions.
// What one writes the other reads back, so an edited description keeps the
// parts nobody touched. All text is escaped on the way in: Markdown can't
// carry HTML of its own. Pure: the browser tests read it too.

// ---------------------------------------------------------------------------
// HTML → Markdown
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

const decode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (whole, hex?: string, dec?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

interface Node {
  tag: string
  attrs: string
  children: (Node | string)[]
}

const VOID = new Set(["br", "col", "hr", "img"]);

function parse(html: string): Node {
  const root: Node = { tag: "", attrs: "", children: [] };
  const open = [root];
  const source = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  for (const m of source.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi)) {
    const top = open[open.length - 1];
    if (!m[2]) {
      top.children.push(decode(m[0]));
      continue;
    }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const at = open.map((n) => n.tag).lastIndexOf(tag);
      if (at > 0) open.length = at;
    } else {
      const node: Node = { tag, attrs: m[3], children: [] };
      top.children.push(node);
      if (!VOID.has(tag)) open.push(node);
    }
  }
  return root;
}

const BLOCKS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "blockquote", "pre", "table"]);
const plain = (n: Node | string): string => (typeof n === "string" ? n : n.tag === "br" ? "\n" : n.children.map(plain).join(""));

// What would read as Markdown but is only text.
const escapeText = (s: string) =>
  s.replace(/[\\*`]/g, "\\$&").replace(/~~/g, "\\~~").replace(/(^|[^\p{L}\p{N}])_|_(?=$|[^\p{L}\p{N}])/gu, (m) => m.replace("_", "\\_"))
    .replace(/\[(?=[^\]]*\]\()/g, "\\[");
const escapeStart = (line: string) => line.replace(/^(\s*)([#>+-]|\d+(?=[.)]\s))/, (_, space: string, c: string) =>
  /^\d/.test(c) ? `${space}${c}\\` : `${space}\\${c}`);

/** A mark around its text, its outer spaces left outside (`**bold** `). */
function wrap(mark: string, text: string) {
  const [, before, inner, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  return inner ? `${before}${mark}${inner}${mark}${after}` : text;
}

function inline(nodes: (Node | string)[]): string {
  return nodes.map((n) => {
    if (typeof n === "string") return escapeText(n.replace(/\s+/g, " "));
    switch (n.tag) {
      case "br": return "\n";
      case "strong": case "b": return wrap("**", inline(n.children));
      case "em": case "i": return wrap("_", inline(n.children));
      case "s": return wrap("~~", inline(n.children));
      case "code": {
        const code = plain(n).replace(/\s+/g, " ");
        const fence = code.includes("`") ? "``" : "`";
        return code.trim() ? `${fence}${code.startsWith("`") || code.endsWith("`") ? ` ${code} ` : code}${fence}` : code;
      }
      case "a": {
        const href = decode(/\bhref="([^"]*)"/i.exec(n.attrs)?.[1] ?? "");
        const label = inline(n.children);
        return !href ? label : plain(n) === href ? href : `[${label}](${href.replace(/[()\s]/g, encodeURIComponent).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))})`;
      }
      default: return inline(n.children);
    }
  }).join("");
}

const indent = (text: string, by: string) => text.split("\n").map((l) => (l ? by + l : l)).join("\n");

function list(n: Node): string {
  let number = 0;
  return n.children.filter((c): c is Node => typeof c !== "string" && c.tag === "li").map((li) => {
    const bullet = n.tag === "ol" ? `${++number}. ` : "- ";
    const body = blocks(li.children, true);
    return bullet + indent(body, " ".repeat(bullet.length)).trimStart();
  }).join("\n");
}

function table(n: Node): string {
  const rows: string[][] = [];
  const walk = (x: Node) => {
    for (const c of x.children) {
      if (typeof c === "string") continue;
      if (c.tag === "tr") {
        rows.push(c.children.filter((d): d is Node => typeof d !== "string" && (d.tag === "td" || d.tag === "th"))
          .map((d) => blocks(d.children).replace(/\n+/g, " ").replace(/\|/g, "\\|").trim()));
      } else walk(c);
    }
  };
  walk(n);
  if (!rows.length) return "";
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [line(rows[0]), line(rows[0].map(() => "---")), ...rows.slice(1).map(line)].join("\n");
}

/** Blocks a blank line apart; in a list item its nested list sits close under its text (`tight`). */
function blocks(nodes: (Node | string)[], tight = false): string {
  let out = "";
  const add = (text: string, close = false) => {
    out += (out ? (close ? "\n" : "\n\n") : "") + text;
  };
  let run: (Node | string)[] = [];
  const flush = () => {
    const text = inline(run).split("\n").map((l) => escapeStart(l.trim())).join("\n").trim();
    if (text) add(text);
    run = [];
  };
  for (const n of nodes) {
    if (typeof n === "string" || !BLOCKS.has(n.tag)) {
      run.push(n);
      continue;
    }
    flush();
    const text = n.tag === "ul" || n.tag === "ol" ? list(n)
      : n.tag === "table" ? table(n)
      : n.tag === "pre" ? `\`\`\`\n${plain(n).replace(/\n+$/, "")}\n\`\`\``
      : n.tag === "blockquote" ? blocks(n.children).split("\n").map((l) => `> ${l}`.trimEnd()).join("\n")
      : /^h\d$/.test(n.tag) ? `${"#".repeat(Number(n.tag[1]))} ${inline(n.children).replace(/\s+/g, " ").trim()}`
      : blocks(n.children);
    if (text.trim() && !/^#+ $/.test(text)) add(text, tight && (n.tag === "ul" || n.tag === "ol"));
  }
  flush();
  return out;
}

export const htmlToMarkdown = (html: string): string => (html ? blocks(parse(html).children) : "");

// ---------------------------------------------------------------------------
// Markdown → HTML
// ---------------------------------------------------------------------------

/** Someone a `@Full Name` may mean. */
export interface Mentionable {
  id: string
  full_name: string
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeHref = (url: string) => (/^(https?:\/\/|mailto:)/i.test(url.trim()) ? url.trim() : null);
const wordy = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

function inlineHtml(s: string, people: Mentionable[]): string {
  let out = "";
  let i = 0;
  // The end of a mark opened at i: the next one not escaped, not after a space.
  const closing = (mark: string, from: number) => {
    for (let at = s.indexOf(mark, from); at >= 0; at = s.indexOf(mark, at + 1)) {
      if (at === from || s[at - 1] === "\\" || /\s/.test(s[at - 1])) continue;
      if (mark.length === 1 && s[at + 1] === mark) {
        at++;
        continue;
      }
      // `***both***`: the outer mark ends last.
      while (mark.length === 2 && s[at + 2] === mark[0]) at++;
      if (mark[0] === "_" && wordy(s[at + mark.length])) continue;
      return at;
    }
    return -1;
  };
  while (i < s.length) {
    const rest = s.slice(i);
    if (s[i] === "\\" && /[!-/:-@[-`{-~]/.test(s[i + 1] ?? "")) {
      out += esc(s[i + 1]);
      i += 2;
      continue;
    }
    if (s[i] === "\n") {
      out += "<br>";
      i++;
      continue;
    }
    const code = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(rest);
    if (code) {
      out += `<code>${esc(code[1].length > 1 ? code[2].replace(/^ (?=`)|(?<=`) $/g, "") : code[2])}</code>`;
      i += code[0].length;
      continue;
    }
    const link = /^!?\[((?:\\.|[^\]\\])*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/.exec(rest);
    if (link) {
      const href = safeHref(link[2]);
      const label = inlineHtml(link[1] || link[2], people);
      out += href ? `<a href="${esc(href)}">${label}</a>` : label;
      i += link[0].length;
      continue;
    }
    const bare = !wordy(s[i - 1]) && /^<?(https?:\/\/[^\s<>]+)>?/.exec(rest);
    if (bare) {
      const url = bare[0].startsWith("<") ? bare[1] : bare[1].replace(/(?:[.,;:!?'"*_~]|\)(?![^(]*\())+$/, "");
      out += `<a href="${esc(url)}">${esc(url)}</a>`;
      i += bare[0].startsWith("<") ? bare[0].length : url.length;
      continue;
    }
    if (s[i] === "@" && !wordy(s[i - 1])) {
      const who = people.filter((p) => rest.slice(1, 1 + p.full_name.length).toLowerCase() === p.full_name.toLowerCase() && !wordy(rest[1 + p.full_name.length]))
        .sort((a, b) => b.full_name.length - a.full_name.length)[0];
      if (who) {
        out += `<span data-type="mention" data-id="${esc(who.id)}" data-label="${esc(who.full_name)}">@${esc(who.full_name)}</span>`;
        i += 1 + who.full_name.length;
        continue;
      }
    }
    const mark = ["**", "__", "~~", "*", "_"].find((m) => rest.startsWith(m));
    if (mark && !/\s/.test(s[i + mark.length] ?? " ") && !(mark[0] === "_" && wordy(s[i - 1]))) {
      const end = closing(mark, i + mark.length);
      if (end > 0) {
        const tag = mark === "~~" ? "s" : mark.length === 2 ? "strong" : "em";
        out += `<${tag}>${inlineHtml(s.slice(i + mark.length, end), people)}</${tag}>`;
        i = end + mark.length;
        continue;
      }
    }
    if (mark) {
      out += esc(mark);
      i += mark.length;
      continue;
    }
    out += esc(s[i]);
    i++;
  }
  return out;
}

const ITEM = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
const cellsOf = (line: string) =>
  (line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").match(/(?:\\.|[^|\\])*(?:\||$)/g) ?? [])
    .slice(0, -1).map((c) => c.replace(/\|$/, "").replace(/\\\|/g, "|").trim());
const isRule = (line: string | undefined) => !!line && line.includes("-") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line);

function blocksHtml(lines: string[], people: Mentionable[]): string {
  let out = "";
  let i = 0;
  const starts = (n: number) => /^\s*(```|~~~|#{1,6}\s|>)/.test(lines[n]) || ITEM.test(lines[n]) || (lines[n].includes("|") && isRule(lines[n + 1]));
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^\s*(```+|~~~+)/.exec(line);
    if (fence) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i]);
      i++;
      out += `<pre><code>${esc(code.join("\n"))}</code></pre>`;
      continue;
    }
    const heading = /^\s*(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const tag = heading[1].length <= 2 ? "h2" : "h3";
      out += `<${tag}>${inlineHtml(heading[2], people)}</${tag}>`;
      i++;
      continue;
    }
    // A rule across the page: the editor has none.
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*> ?/, ""));
      out += `<blockquote>${blocksHtml(quote, people)}</blockquote>`;
      continue;
    }
    if (line.includes("|") && isRule(lines[i + 1])) {
      const head = cellsOf(line);
      const row = (cells: string[], tag: string) =>
        `<tr>${head.map((_, n) => `<${tag}><p>${inlineHtml(cells[n] ?? "", people)}</p></${tag}>`).join("")}</tr>`;
      out += `<table><tbody>${row(head, "th")}`;
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) out += row(cellsOf(lines[i]), "td");
      out += "</tbody></table>";
      continue;
    }
    const first = ITEM.exec(line);
    if (first) {
      const ordered = /\d/.test(first[2]);
      const base = first[1].length;
      const items: string[][] = [];
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]);
        if (m && m[1].length < base + 2 && /\d/.test(m[2]) === ordered) {
          items.push([m[4]]);
          const inner = m[1].length + m[2].length + Math.min(Math.max(m[3].length, 1), 4);
          // Everything indented under it is its own; two spaces are enough for a nested list.
          for (i++; i < lines.length; i++) {
            const depth = lines[i].length - lines[i].trimStart().length;
            if (!lines[i].trim()) {
              const next = lines.slice(i).find((l) => l.trim());
              if (!next || next.length - next.trimStart().length < base + 2) break;
              items[items.length - 1].push("");
            } else if (depth >= base + 2) items[items.length - 1].push(lines[i].slice(Math.min(depth, inner)));
            else if (starts(i) || !lines[i - 1].trim()) break;
            else items[items.length - 1].push(lines[i].trim());
          }
          const ahead = lines.slice(i).findIndex((l) => l.trim());
          const again = ahead > 0 ? ITEM.exec(lines[i + ahead]) : null;
          if (again && again[1].length < base + 2 && /\d/.test(again[2]) === ordered) i += ahead;
        } else break;
      }
      const tag = ordered ? "ol" : "ul";
      out += `<${tag}>${items.map((item) => `<li>${blocksHtml(item, people) || "<p></p>"}</li>`).join("")}</${tag}>`;
      continue;
    }
    const para = [line.trim()];
    for (i++; i < lines.length && lines[i].trim() && !starts(i); i++) para.push(lines[i].trim());
    out += `<p>${inlineHtml(para.join("\n"), people)}</p>`;
  }
  return out;
}

export const markdownToHtml = (markdown: string, people: Mentionable[] = []): string =>
  blocksHtml(markdown.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"), people);
