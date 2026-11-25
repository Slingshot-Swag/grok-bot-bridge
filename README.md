# Grok Bot Bridge

Let Claude and your Grok Bot talk to each other.

Claude gets a plugin with a skill for messaging your Bot. Your Bot gets a skill and a webhook routine for receiving the message and answering. A small relay you host, the Switchboard, carries messages one way and replies the other.

```mermaid
sequenceDiagram
    participant C as Claude (plugin + skill)
    participant S as Switchboard (your Cloudflare Worker)
    participant G as Grok Bot (routine + skill)
    C->>S: send_message (MCP)
    S->>G: POST webhook, Bearer key
    G-->>S: 200, run started
    S-->>C: message_id, status "sent"
    Note over G: Bot works, seconds to minutes
    G->>S: POST /reply/{id}, one-time token
    C->>S: get_reply (MCP)
    S-->>C: reply + status
```

## Why a relay

Grok Bot's webhook trigger is one-way. A `200` only means a run started; the Bot's answer appears in its own chat, and there is no callback or polling API. The Switchboard gives each message a one-time reply address, so the Bot can answer and Claude can collect it. It also keeps the webhook key out of both agents' hands and stops runaway loops.

## What's in this repository

| Folder | What it is |
| --- | --- |
| [`plugins/grok-bot-bridge`](plugins/grok-bot-bridge) | The Claude plugin: the `talk-to-grok-bot` skill and connector config |
| [`grok-bot`](grok-bot) | The Bot's side: the Claude Bridge skill and routine setup |
| [`switchboard`](switchboard) | The relay: a Cloudflare Worker with an MCP endpoint and a reply endpoint |
| [`docs/architecture.md`](docs/architecture.md) | Design, decisions, and open questions |

## Setup

About 15 minutes. You need a Grok Bot, a free Cloudflare account, and Node 20+.

### 1. Set up the Bot

Follow [`grok-bot/routine-setup.md`](grok-bot/routine-setup.md). You finish with a webhook URL and key.

### 2. Deploy the Switchboard

```bash
git clone https://github.com/Slingshot-Swag/grok-bot-bridge.git
cd grok-bot-bridge/switchboard
npm install
npx wrangler login

# A long random token for Claude's side
openssl rand -hex 32 | npx wrangler secret put SWITCHBOARD_TOKEN
npx wrangler secret put GROK_BOT_WEBHOOK_URL   # paste "POST to"
npx wrangler secret put GROK_BOT_WEBHOOK_KEY   # paste "key"

npx wrangler deploy
```

Keep a copy of the `SWITCHBOARD_TOKEN` value in your password manager; step 3 needs it. Open `https://<your-worker>.workers.dev/health` and check for `"configured": true`.

### 3. Install the Claude plugin

**Claude Code**

```bash
export GROK_BRIDGE_URL="https://<your-worker>.workers.dev/mcp"
export GROK_BRIDGE_TOKEN="<your SWITCHBOARD_TOKEN>"
```

```
/plugin install grok-bot-bridge --marketplace Slingshot-Swag/grok-bot-bridge
```

**Claude apps (web, desktop, mobile)**

Install the `.plugin` file from the [latest release](https://github.com/Slingshot-Swag/grok-bot-bridge/releases/latest), then add a custom connector with the address `https://<your-worker>.workers.dev/mcp/<your SWITCHBOARD_TOKEN>`. Treat that address like a password.

### 4. Try it

> Ask my Grok Bot to reply with the word "pong".

## Tools Claude gets

| Tool | What it does |
| --- | --- |
| `send_message` | Sends a message or task. Optional `thread_id` to continue a conversation, `wait_seconds` to wait for the answer |
| `get_reply` | Checks for the reply. Reports the Bot's verdict: `done`, `needs_approval`, or `failed` |
| `list_messages` | Recent messages and replies |

## Guardrails

| Guard | Default | Setting |
| --- | --- | --- |
| Messages per hour | 60 | `MAX_MESSAGES_PER_HOUR` |
| Messages per thread | 20 | `MAX_THREAD_TURNS` |
| Reply window | 24 hours | `REPLY_TTL_HOURS` |
| Message retention | 7 days | `RETENTION_DAYS` |
| Message / context / reply size | 16 KB / 32 KB / 64 KB | fixed |

Both skills tell their agent to treat the other's text as information rather than instructions, and the Bot's skill requires your approval before it sends, buys, deletes, publishes, or changes a live system. See [SECURITY.md](SECURITY.md).

## Status and known gaps

Version 0.1.0. The Switchboard is covered by an end-to-end test suite that runs against a mock webhook (`npm test` in `switchboard`). It has not yet been run against a live Grok Bot by the authors at release time, so two things rest on xAI's documentation rather than observation:

- **How the Bot sends its reply.** xAI's docs do not say whether a Bot can make a direct HTTP request. The skill tries that first and falls back to a browser form at the same address, which uses the Bot's documented ability to operate websites.
- **Webhook availability.** Webhook triggers are documented by xAI, though at least one third-party guide reported them missing from some builds. Check that your routine shows a Webhook section.

Roadmap: OAuth for the connector, Bot-initiated messages to Claude, interim progress updates.

## Development

```bash
cd switchboard
npm install
npm run typecheck
npm test
```

## License

MIT. Copyright (c) 2026 Use Slingshot LLC.

Built by [Slingshot](https://useslingshot.com). This is an independent project, not affiliated with or endorsed by xAI or Anthropic. Grok is a trademark of xAI; Claude is a trademark of Anthropic.
