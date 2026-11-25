# Grok Bot routine setup

The routine is what wakes your Bot when Claude sends a message.

## 1. Add the skill

Follow [claude-bridge-skill.md](claude-bridge-skill.md) so the Bot has the Claude Bridge skill.

## 2. Create the routine

Send your Bot this:

> Create a routine named "Claude Bridge" that starts on a webhook call. Its instruction is: "A message from my Claude assistant has arrived as the webhook payload. Use the Claude Bridge skill to handle it and deliver the reply. If the payload's source is not grok-bot-bridge, do nothing and note it here."

## 3. Copy the webhook details

Open the routine on desktop. In the **Webhook** section, copy:

- **POST to**: this becomes `GROK_BOT_WEBHOOK_URL`
- **key**: this becomes `GROK_BOT_WEBHOOK_KEY`

Put them straight into the Switchboard's secrets (see the main README). Do not paste them into a chat, a repo, or a document. Anyone with both can wake your Bot and hand it instructions.

## 4. Keep the Bot's reach narrow

This routine runs without you watching. Give that Bot only the apps this channel needs, and keep approval required for sending, purchasing, deleting, publishing, and production changes.

## Limits to know

Per xAI's documentation at the time of writing: each routine can run up to 200 times an hour, all routines together 300, and runs that fail on the shared limit are not retried. The Switchboard caps Claude at 60 messages an hour by default, well under that.
