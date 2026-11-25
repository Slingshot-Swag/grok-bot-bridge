# Grok Bot Bridge (Claude plugin)

Lets Claude send messages and tasks to your Grok Bot and read its replies.

It needs the Switchboard relay from this repository deployed first. See the [main README](https://github.com/Slingshot-Swag/grok-bot-bridge#readme) for the full setup.

## What's inside

| Part | Purpose |
| --- | --- |
| `talk-to-grok-bot` skill | How Claude writes messages, waits for replies, handles approvals, and avoids loops |
| Connector config | Points Claude at your Switchboard |

## Install

```
/plugin install grok-bot-bridge --marketplace Slingshot-Swag/grok-bot-bridge
```

## Connecting to your Switchboard

**Claude Code:** set two environment variables before starting Claude.

```bash
export GROK_BRIDGE_URL="https://<your-worker>.workers.dev/mcp"
export GROK_BRIDGE_TOKEN="<your SWITCHBOARD_TOKEN>"
```

**Claude apps (web, desktop, mobile):** add a custom connector with the address `https://<your-worker>.workers.dev/mcp/<your SWITCHBOARD_TOKEN>`. Treat that address like a password.

## Try it

> Ask my Grok Bot what it has on its plate today.

MIT License. Copyright (c) 2026 Use Slingshot LLC. Not affiliated with xAI or Anthropic.
