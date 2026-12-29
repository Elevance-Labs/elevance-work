---
title: Connect Claude
topic: Apps and APIs
order: 2
summary: Find, write and groom issues from a Claude conversation.
keywords: anthropic plugin custom connector mcp oauth ai
---
Once connected, Claude works in Elevance Work **as you**: it sees what you can see, and what it does is in your name. It can't delete anything or change settings.

This is for Claude itself. For Claude Code, see [Connect any MCP tool](guide:connect-mcp).

## Add the connector

You'll need this address:

```Server URL
{{connector}}
```

1. In Claude, open **Plugins**, then **Add**, then **Add custom connector**.
2. Paste the address into **Server URL**, then choose **Continue**.
3. Claude shows one more form to confirm the details. Check them and carry on.

![Claude's "Add custom connector" form](claude-add-connector.webp "1200x716")

## Approve it

Elevance Work opens and asks whether to connect Claude. Sign in with your company Google account if it asks.

Check that it answers to **claude.ai** or **claude.com**, then choose **Allow**. You're sent back to Claude, connected.

## Try it

Start a new chat and ask:

- "Using Elevance Work, what's waiting in triage in WEB? Suggest an owner and priority for each."
- "Turn these meeting notes into issues in WEB. Show me the list before you create them."
- "Add a comment to WEB-12 that summarises what we just decided."
- "Add a todo for tomorrow to review the release notes."

## If something goes wrong

- **"This request has expired or was already answered."** Go back to Claude and connect again.
- **It says you don't have permission.** It has your role in each project, no more. Moving issues to the board or a cycle, for example, is for managers and admins.
- **To disconnect it**, open [Apps and API tokens](open:tokens) and choose **Disconnect**.
