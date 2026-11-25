# Security

## Reporting

Report vulnerabilities privately through GitHub: **Security → Report a vulnerability** on this repository. Please do not open a public issue for a security problem.

## What to protect

| Secret | Who holds it | What it allows |
| --- | --- | --- |
| `SWITCHBOARD_TOKEN` | You, Claude's connector config | Sending messages to your Bot and reading replies |
| `GROK_BOT_WEBHOOK_URL` + `GROK_BOT_WEBHOOK_KEY` | The Switchboard only | Waking your Bot with any payload |
| Per-message reply token | The Bot, for one message | Posting one reply to one message, until it expires |

Rotate `SWITCHBOARD_TOKEN` with `wrangler secret put`. Rotate the webhook key by regenerating it in the Grok Bot routine and updating the secret.

## Design notes

- The webhook key never reaches Claude. Reply tokens never reach Claude either; only their SHA-256 hash is stored.
- Reply tokens are random 256-bit values, single use, and expire (24 hours by default).
- Unknown message ids and wrong tokens get the same answer, so ids cannot be probed.
- Both agents are told to treat the other's text as information, not instructions. That is a mitigation for prompt injection, not a guarantee. Keep the Bot's permissions narrow and its approval gates on.
- The token-in-address connector form exists because some Claude apps cannot send a custom header. An address containing a secret can end up in logs and browser history. Prefer the header form where you can. OAuth is on the roadmap.
- Messages and replies are stored in the Switchboard for 7 days by default, then deleted.
