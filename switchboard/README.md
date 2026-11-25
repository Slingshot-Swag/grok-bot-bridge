# Switchboard

The relay between Claude and a Grok Bot. See the [main README](../README.md) for setup and [architecture](../docs/architecture.md) for design.

| Route | Caller | Purpose |
| --- | --- | --- |
| `POST /mcp` | Claude, `Authorization: Bearer <SWITCHBOARD_TOKEN>` | MCP endpoint |
| `POST /mcp/<SWITCHBOARD_TOKEN>` | Claude apps that cannot send a header | MCP endpoint |
| `POST /reply/<message_id>` | Grok Bot, one-time token | Deliver a reply |
| `GET /reply/<message_id>?token=…` | Grok Bot, in a browser | Reply form |
| `GET /health` | Anyone | Liveness and config check |

Secrets: `SWITCHBOARD_TOKEN` (24+ characters), `GROK_BOT_WEBHOOK_URL`, `GROK_BOT_WEBHOOK_KEY`.

Optional vars: `PUBLIC_BASE_URL`, `OWNER_LABEL`, `MAX_MESSAGES_PER_HOUR`, `MAX_THREAD_TURNS`, `REPLY_TTL_HOURS`, `RETENTION_DAYS`.

Local development: copy the three secrets into `.dev.vars`, then `npm run dev`.
