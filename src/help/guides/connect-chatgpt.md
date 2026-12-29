---
title: Connect ChatGPT
topic: Apps and APIs
order: 1
summary: Find, write and groom issues from a ChatGPT conversation.
keywords: openai gpt plugin connector custom mcp server oauth ai
---
Once connected, ChatGPT works in Elevance Work **as you**: it sees what you can see, and what it does is in your name. It can't delete anything or change settings. You don't need to be an admin, here or in ChatGPT.

## Add the server

You'll need this address:

```Server URL
{{connector}}
```

1. In ChatGPT on the web, open **Plugins**, then **Add**, then **Add custom MCP server**.
2. Fill in the form:
   - **Name**: `Elevance Work`
   - **Connection**: keep **Server URL**, and paste the address above
   - **Authentication**: `OAuth`
   - Leave the icon, description and advanced settings as they are
3. Tick **I understand and want to continue**, then choose **Create as a plugin**.

![ChatGPT's "Add custom MCP server" form](chatgpt-add-server.webp "900x1126")

## Approve it

Elevance Work opens and asks whether to connect ChatGPT. Sign in with your company Google account if it asks.

Check that it answers to **chatgpt.com**, then choose **Allow**. You're sent back to ChatGPT, connected.

## Try it

Start a new chat and ask:

- "Using Elevance Work, what are my open issues, and which are overdue?"
- "Create an epic in WEB for the new checkout, with five stories under it. Show me the list first."
- "Read WEB-12 and rewrite its description with clear acceptance criteria."
- "What's left in WEB's next release, and who owns it?"

Say project keys and people's names as they are in Elevance Work.

## If something goes wrong

- **There's no Add custom MCP server.** Your ChatGPT plan or workspace may not allow it. Ask whoever runs your ChatGPT workspace.
- **"This request has expired or was already answered."** Go back to ChatGPT and connect again.
- **It says you don't have permission.** It has your role in each project, no more. Moving issues to the board or a cycle, for example, is for managers and admins.
- **To disconnect it**, open [Apps and API tokens](open:tokens) and choose **Disconnect**.
