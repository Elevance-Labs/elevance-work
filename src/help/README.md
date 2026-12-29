# Writing a Help Center guide

One Markdown file per guide in `guides/`. The file's name is its address
(`rest-api.md` → `?help=rest-api`), so don't rename one people may have linked.
Guides ship in the app's public files: **never put a secret or a customer's
data in one.**

```
---
title: Connect ChatGPT
topic: Apps and APIs          one of HELP_TOPICS in src/lib/help.ts (add new ones there)
order: 1                      its place in the topic
summary: One line, shown under the title and in search.
keywords: other words people may search for
---
```

- `## Heading` starts a section: it's in *On this page*, in search, and has an
  address of its own (`?help=rest-api.errors`). `### ` is a smaller heading.
- Paragraphs, lists, tables, **bold**, `code` and web links as usual. A code
  block or image can't sit inside a list: it would restart the numbering.
- A code block is a box with a Copy button; what follows the ``` is its label.
- `{{connector}}`, `{{api}}`, `{{mcpConfig}}` are this build's addresses
  (`index.ts`).
- `[text](guide:rest-api)` or `[text](guide:rest-api.errors)` opens a guide.
- `[text](open:tokens)` opens Apps and API tokens, `[text](open:feedback)` Feedback.
- `![What it shows](file.webp "900x1109")` on its own line shows
  `images/file.webp`; its size keeps the page still while it loads. Make one
  with `cwebp -q 82 -resize 900 0 in.png -o images/file.webp`.

`test/help.test.tsx` checks every guide's topic, links, images and placeholders.
