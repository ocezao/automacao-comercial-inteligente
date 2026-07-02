# WhatsApp AI Agent for n8n — with lead capture and human handoff

A production-shaped, MIT-licensed n8n workflow template that turns a WhatsApp Business number into an AI agent: it answers customer questions with an LLM, remembers the conversation per sender, hands off to a human when asked (or when the AI is unsure), and logs every new lead — all inside n8n, no external SaaS bot platform.

Built and maintained by [Automaziot AI](https://automaziot.ai/en), an Israeli agency that ships [WhatsApp AI agents](https://automaziot.ai/en/services/whatsapp-agent) for small businesses in production. This template is the generic, reusable skeleton of that architecture.

## What it does

- **WhatsApp Business Cloud API webhook** (Meta) — including the `hub.challenge` GET verification handled in the same workflow (one webhook node + an IF branch, the pattern real community templates use).
- **AI agent with memory** — n8n's LangChain Agent node + Window Buffer Memory keyed on the WhatsApp sender ID, so each customer gets their own conversation context. Works with OpenAI or any OpenAI-compatible API (set the Base URL in the credential).
- **Language-aware** — the system prompt instructs the agent to answer in the customer's language (tested prompt handles Hebrew/English switching).
- **Human handoff** — triggers on customer keywords (`agent`, `human`, `נציג`, …) *or* when the AI itself signals low confidence via a `HANDOFF_NEEDED` marker (stripped before the customer sees anything). Ships with a disabled-by-default Slack notification node you can point anywhere.
- **Lead capture** — appends sender, extracted name, first message, and timestamp to Google Sheets; swapping Sheets for any CRM webhook is a one-node change (documented).
- **Non-text safety** — images/audio/stickers get a polite "text only" reply instead of crashing the flow.

## Quick start

1. Import `whatsapp-ai-agent-lead-capture.json` into n8n (v1.3+).
2. Create the 4 credentials (WhatsApp token via HTTP Header Auth, OpenAI-compatible key, Google Sheets, optional Slack).
3. Configure your Meta app's webhook to the workflow's production URL with your verify token.
4. Edit the system prompt in the **AI Agent** node — the placeholder marks exactly what to change.

Full walkthrough — Meta app setup, webhook verification mechanics, credential details, CRM swap, memory caveats: **[docs/SETUP.md](docs/SETUP.md)**.

## Architecture

```
WhatsApp Webhook (GET+POST)
 ├─ GET  → verify hub.challenge → respond
 └─ POST → ack → has message? → text?
                                 ├─ no  → polite text-only reply
                                 └─ yes → AI Agent (chat model + per-sender memory)
                                           ├─ handoff needed? → notify team (disabled by default) + handoff reply
                                           └─ normal → send AI reply via Cloud API
                                          → log lead to Google Sheets / your CRM
```

23 nodes (18 functional + 5 documentation sticky notes). Validated with n8n's workflow validator (0 errors) and load-tested against a live n8n v1.x instance.

## Honest limitations (read before production)

- Free-form replies only work inside WhatsApp's **24-hour customer service window**; outside it you need approved template messages (not included here).
- Graph API version is pinned (`v22.0` at publish time) — Meta deprecates versions on a schedule; bump the URL in **Send WhatsApp Reply**.
- New WhatsApp Business numbers have messaging tier limits.
- The template was validated structurally and against a live n8n instance, but your Meta app, token scopes, and phone-number setup are yours to test end-to-end.

## Why we open-sourced this

Most "WhatsApp bot" content stops at hello-world. The gap between that and something a business can actually run — verification handling, per-sender memory, handoff, lead logging, non-text safety — is exactly the part nobody publishes. This is that part.

Questions or a use case that doesn't fit? Open an issue. If you need this built, customized, and connected to your CRM/ads stack as a done-for-you service: [automaziot.ai](https://automaziot.ai/en/services/whatsapp-agent).

## License

[MIT](LICENSE) © 2026 Automaziot AI
