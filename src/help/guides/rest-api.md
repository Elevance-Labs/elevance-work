---
title: Use the REST API
topic: Apps and APIs
order: 4
summary: Read and change issues from a script, with plain HTTP and JSON.
keywords: http curl json script automation endpoint token integration developer
---
Everything the AI tools can do, a script can do over HTTP. It acts as you, with your role in each project. It can't delete anything or change settings.

## Your first request

Make a token in [Apps and API tokens](open:tokens), with **Everything** as its access, and put it in your shell:

```Your token
export EL_WORK_TOKEN=elw_your_token
```

Then ask who you are and what you can see:

```First request
curl -X POST {{api}}/v1/get_workspace \
  -H "Authorization: Bearer $EL_WORK_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{}'
```

The answer has your name, your projects with your role in each, the people, and the issue types.

## How it works

- Every call is a `POST` to `/v1/` and a tool's name, reads included.
- The body is a JSON object of that tool's arguments.
- People, statuses, releases and projects go by name or key, never by an internal id. `"me"` is you.
- Dates are `YYYY-MM-DD`. Descriptions and comments are Markdown.

This lists every tool with the arguments it takes. It needs no token:

```List the tools
curl {{api}}/v1/tools
```

## Find issues

```My open issues in WEB
curl -X POST {{api}}/v1/search_issues \
  -H "Authorization: Bearer $EL_WORK_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"projects": ["WEB"], "owners": ["me"], "state": "open", "limit": 50}'
```

A page has at most 100 issues. When there are more, the answer has a `next_offset`: send it back as `offset` for the next page.

## Create and change issues

```Create an issue
curl -X POST {{api}}/v1/create_issues \
  -H "Authorization: Bearer $EL_WORK_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"project": "WEB", "issues": [{"title": "Fix the footer links", "type": "Bug", "priority": "high"}]}'
```

```Change an issue
curl -X POST {{api}}/v1/update_issues \
  -H "Authorization: Bearer $EL_WORK_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"issues": [{"key": "WEB-12", "owner": "me", "due_date": "2027-01-29"}]}'
```

One call takes up to 50 issues. Some can be saved while others are refused, so check `errors` in the answer even when the call succeeds.

## All the tools

| For | Read | Write |
|---|---|---|
| Set-up | `get_workspace`, `get_project` | |
| Issues | `search_issues`, `get_issue` | `create_issues`, `update_issues`, `move_issues`, `link_issues`, `add_comment` |
| Releases and cycles | `list_releases`, `get_release` | `save_release`, `update_cycle` |
| Saved filters | `list_filters` | `save_filter` |
| Your todos | `list_todos`, `list_todo_lists` | `save_todos`, `save_todo_list` |
| Your notes | `list_notes`, `get_note` | `save_note` |
| Tests | `list_test_cases`, `list_runs`, `get_run` | `save_test_cases`, `set_automation`, `start_run`, `record_results`, `finish_run` |

## Errors

An error's body is `{"error": "…"}`, and says what to do in words.

| Code | Meaning |
|---|---|
| 400 | Something in the body is wrong. The message names it. |
| 401 | No token, or it's mistyped, expired or revoked. |
| 403 | Your role, or the token's access, doesn't allow it. |
| 404 | There's no such thing, or you can't see it. |
| 503 | Tokens for everything aren't set up yet. Ask a workspace admin. |

## Keep the token safe

- Keep it in the environment or your secret store, never in code.
- Call the API from a script or a server, not from a web page, where anyone could read the token.
- Give a token only the access it needs, and an expiry.
- For a pipeline that publishes test runs, use the project's own CI token: project **Settings**, then **Tests**.
