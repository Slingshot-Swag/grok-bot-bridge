# Architecture

## Goal

Two-way, task-oriented conversation between a person's Claude and their Grok Bot, with a human able to stay in control of both.

## Constraints that shaped it

1. **Grok Bot's webhook is fire-and-forget.** A `200` means a run started. There is no response body, run id, callback, or polling API. The answer lands in the Bot's chat.
2. **Claude runs in several places.** Claude Code on a laptop can call any URL. Claude's hosted sessions can only reach the outside world through connectors. A design that needs `curl` works in one and not the other.
3. **Secrets should not sit in an agent's context.** Anyone holding the webhook URL and key can wake the Bot with arbitrary instructions.
4. **Each agent's output is untrusted input to the other.** Two agents exchanging free text is a prompt-injection channel in both directions, and a loop risk.

## Components

```mermaid
flowchart LR
    subgraph Claude side
      SK[talk-to-grok-bot skill]
      CN[Connector]
    end
    subgraph Switchboard
      MCP[/mcp: MCP endpoint/]
      RP[/reply/id: reply endpoint/]
      DB[(SQLite in a Durable Object)]
    end
    subgraph Grok Bot side
      RT[Webhook routine]
      GS[Claude Bridge skill]
    end
    SK --> CN --> MCP
    MCP --> DB
    MCP -- webhook + key --> RT --> GS
    GS -- one-time token --> RP --> DB
```

### Claude plugin

A skill and a connector definition. The skill carries the judgment: what may be shared, how to write a self-contained task, how long to wait, how to treat the reply, when to stop. The connector carries the mechanics.

### Switchboard

One Cloudflare Worker, one SQLite-backed Durable Object, no other dependencies.

- `POST /mcp` (or `/mcp/<token>`): a stateless MCP server over Streamable HTTP with three tools.
- `POST /reply/<message_id>`: accepts the Bot's answer as JSON or a form post.
- `GET /reply/<message_id>?token=…`: a plain HTML form, for a Bot that can browse but not POST.
- `GET /health`

### Grok Bot side

A webhook routine wakes the Bot and hands it the payload. The Claude Bridge skill tells it how to read the payload, do the work, pick a status, and deliver the reply.

## Message lifecycle

1. Claude calls `send_message`. The Switchboard checks size, hourly rate, and thread length, then stores the message with the hash of a fresh reply token.
2. The Switchboard POSTs the payload to the webhook. Non-2xx marks the message `delivery_failed` and returns a hint. The webhook URL and key never appear in a tool result.
3. The payload includes the last six turns of the thread, because each webhook call may start a fresh Bot run.
4. The Bot replies to the one-time address with `done`, `needs_approval`, or `failed`.
5. Claude calls `get_reply`, optionally long-polling up to 50 seconds per call.

### Webhook payload

```json
{
  "source": "grok-bot-bridge",
  "version": 1,
  "message_id": "msg_…",
  "thread_id": "thr_…",
  "sent_at": "2026-11-24T23:43:00.000Z",
  "from": "Claude, on behalf of your owner",
  "message": "…",
  "context": "…",
  "history": [{ "sent_at": "…", "claude": "…", "grok_bot": "…" }],
  "reply": {
    "url": "https://<worker>/reply/msg_…",
    "authorization": "Bearer <one-time token>",
    "body": { "reply": "…", "status": "done | needs_approval | failed" },
    "browser_url": "https://<worker>/reply/msg_…?token=<one-time token>",
    "expires_at": "…",
    "single_use": true
  }
}
```

## Decisions

| Decision | Chosen | Why | Rejected |
| --- | --- | --- | --- |
| Return path | Hosted relay with one-time reply addresses | Works from every Claude surface; no shared third app needed | Slack thread as mailbox (needs Slack on both sides); fire-and-forget (no conversation) |
| Claude's interface | MCP connector | The only route hosted Claude sessions have to an outside service; keeps the key server-side | A skill that shells out to `curl` |
| Hosting | Cloudflare Worker + Durable Object | One command to deploy, free tier, strongly consistent storage with nothing to provision | KV (eventual consistency makes polling flaky); a VM |
| MCP implementation | Hand-written JSON-RPC, stateless | Three tools; no SDK version to track | Full SDK with sessions and streaming |
| Reply auth | Per-message random token, hashed at rest, single use, expiring | A leaked token exposes one reply slot for a day | Reusing the main token (would let the Bot read and send) |
| Bot's reply method | HTTP POST, with a browser form fallback | xAI does not document outbound HTTP for Bots; browsing is documented | Assuming POST works |
| Loop control | Hard caps in the relay plus rules in both skills | Skills are advice; caps are enforcement | Skill rules alone |
| Connector auth | Bearer header, or token in the address | Some Claude apps cannot send custom headers | OAuth (planned; more moving parts than v0.1 needs) |

## Open questions

- Does a Grok Bot make direct HTTP requests, or will every reply go through the browser form? First live run answers this.
- Should the Bot be able to start a conversation with Claude? That needs something on Claude's side to wake up, such as a scheduled task that checks an inbox tool.
- Interim progress updates for long runs.
