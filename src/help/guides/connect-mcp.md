---
title: Connect any MCP tool
topic: Apps and APIs
order: 3
summary: Claude Code, an editor, or any other tool that speaks MCP.
keywords: claude code cursor vs code mcp.json api token bearer agent playwright qa
---
MCP is how AI tools talk to other software. Any tool that takes a remote MCP server can work in Elevance Work, using an API token to act as you.

## Make a token

1. Open [Apps and API tokens](open:tokens), also in the account menu.
2. Name the token after where you'll use it, such as "My laptop".
3. Choose what it reaches:
   - **Everything**: issues, releases, tests, and your own todos and notes
   - **Tests**: test cases and runs only
   - Either can be **read only**
4. Choose **Make token** and copy it. It's shown only once.

Put it in your shell profile, such as `~/.zshrc`, then open a new terminal:

```In your shell profile
export EL_WORK_TOKEN=elw_your_token
```

**A token is as good as your sign-in.** Never put it in a repository or a chat message. If it gets out, revoke it in the same place and it stops at once.

## Claude Code

Save this as `.mcp.json` in your repository. It's safe to commit: the token itself stays in your shell.

```.mcp.json
{{mcpConfig}}
```

Start Claude Code in that folder, approve the server when it asks, and type `/mcp` to check that **el-work** is connected.

## Other tools

Look for "add a remote MCP server" in your tool's settings and give it these:

| Setting | Value |
|---|---|
| Transport | Streamable HTTP (or just HTTP) |
| Address | `{{connector}}` |
| Header | `Authorization: Bearer` and your token |

If your tool signs in with OAuth instead, give it only the address. It opens Elevance Work for you to approve.

## If something goes wrong

- **401, or it asks you to connect.** The token is missing, mistyped, expired or revoked. Check that `echo $EL_WORK_TOKEN` prints it in the same terminal.
- **"API tokens for everything aren't set up yet."** A workspace admin has a setting to finish. Tokens for **Tests** work meanwhile.
- **A tool you expect is missing.** A token sees only what it was made for. Make another with more access.
