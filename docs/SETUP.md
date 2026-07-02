# Setup notes — WhatsApp AI Agent with lead capture (n8n)

Technical setup only. Plain facts, no marketing copy (that's a separate README). Every claim below was
either verified against n8n-mcp's live node schemas, or checked against the workflow actually being
created/validated/deleted on a real n8n instance. Anything I could NOT verify end-to-end (I don't have a
live Meta Business account, WhatsApp number, or Google Sheet to test against) is flagged explicitly as
**"verify on your instance"**.

## 1. What's in `workflow.json`

18 functional nodes + 5 sticky notes, one Webhook trigger, one AI Agent (LangChain) with a Chat Model and
Window Buffer Memory sub-node, two `IF` branches for verification/routing, an HTTP Request node that calls
the WhatsApp Cloud API directly, a Slack notification node (disabled by default), and a Google Sheets
append node for lead capture. Import it via n8n's UI: **Workflows → Add workflow → (⋯ menu) → Import from
File**, or **Import from URL** if hosting the raw JSON on GitHub.

The workflow imports inactive. You must review every placeholder below, attach credentials, and activate it
yourself.

## 2. Meta app + WhatsApp Cloud API — one-time setup

1. Go to [developers.facebook.com](https://developers.facebook.com/) → create an App → add the **WhatsApp**
   product.
2. Under WhatsApp → API Setup you get a **temporary access token** (24h) and a **test phone number** for
   free — good enough to build and test this workflow before you request your own business number.
3. Generate a **permanent token**: create a System User in Meta Business Settings, assign it to your WhatsApp
   Business Account with `whatsapp_business_messaging` + `whatsapp_business_management` permissions, and
   generate a token with no expiry (or a long-lived one you rotate).
4. Note your **Phone Number ID** (shown on the API Setup page) — this is different from the actual phone
   number, and different again from the number the *customer* messages you from. The workflow reads
   the phone_number_id out of every incoming webhook payload automatically (`metadata.phone_number_id`), so
   you don't hardcode it, but you'll need it to send a first test message from the Meta dashboard.

## 3. Webhook subscription + the `hub.challenge` verification (how it actually works)

Meta's webhook contract (documented at
`developers.facebook.com/docs/graph-api/webhooks/getting-started`) requires ONE endpoint that answers both:

- **GET** — sent once when you click "Verify and Save" in the Meta dashboard, and again if you ever
  re-verify. Query params: `hub.mode=subscribe`, `hub.verify_token=<whatever you configured>`,
  `hub.challenge=<random string>`. You must echo `hub.challenge` back as **plain text** with HTTP 200, but
  ONLY if `hub.verify_token` matches what you set in the Meta dashboard — otherwise return 403.
- **POST** — every actual event (messages, statuses, template quality updates, etc.) after that.

I checked how real published n8n templates handle this (several Facebook Messenger / WhatsApp Cloud API
community templates use the exact same shape) and the common pattern is: **one Webhook node with "Allow
Multiple HTTP Methods" (GET + POST) enabled, plus an `IF` node that branches on `hub.mode`** — not a second
workflow. That's what this template does:

- `WhatsApp Webhook` — path `whatsapp-webhook`, HTTP methods GET+POST, "Respond" = "Using 'Respond to
  Webhook' Node".
- `Is Verification Request? (GET)` — `{{ $json.query['hub.mode'] }}` equals `subscribe` → true only on the
  GET verification call (POST bodies don't carry that query string).
- `Verify Token Correct?` — compares `{{ $json.query['hub.verify_token'] }}` to a literal string
  **`REPLACE_WITH_YOUR_VERIFY_TOKEN`** hardcoded in that node. **Edit this value to match exactly what you
  type into the Meta dashboard's "Verify token" field** (pick any string — it's a shared secret you invent,
  not something Meta gives you).
- On match → `Respond - Return Challenge` echoes `hub.challenge` back as text, HTTP 200.
- On mismatch → `Respond - Verification Failed` returns HTTP 403.
- Any POST → `Respond - Ack Received` fires immediately (Meta expects a fast 200 on every POST or it will
  retry/flag the webhook as unhealthy), then the workflow keeps processing in the background.

Your public webhook URL (visible on the node once you open it in n8n, or via n8n's "Production URL") goes
into Meta's dashboard under WhatsApp → Configuration → Webhook, together with your chosen verify token.
Subscribe to at least the **`messages`** webhook field.

**Verify on your instance:** n8n Cloud vs. self-hosted give different base URLs for the webhook
(`https://<your-instance>.app.n8n.cloud/webhook/whatsapp-webhook` vs. your own domain). Also confirm your
n8n instance is reachable over HTTPS on the public internet — Meta requires TLS and will not call a
plain-HTTP or localhost endpoint.

## 4. n8n credentials to create

| Node | Credential type | What to put in it |
|---|---|---|
| `OpenAI Chat Model` | n8n's built-in **OpenAi** credential | Your API key. If you're NOT using real OpenAI (Azure OpenAI, OpenRouter, a self-hosted OpenAI-compatible endpoint like vLLM/Ollama's OpenAI-compat mode), set the credential's **Base URL** field to that endpoint — n8n's OpenAI Chat Model node (v1.3+) reads the Base URL from the *credential*, not from a node parameter. The `model` field on the node is a plain string placeholder (`gpt-4o-mini`) — replace it with whatever model ID your endpoint serves. |
| `Send WhatsApp Reply` (HTTP Request) | **Header Auth** (generic credential, not a dedicated WhatsApp credential type) | Name: `Authorization`, Value: `Bearer <your permanent WhatsApp Cloud API token from step 2>`. Using generic Header Auth (rather than n8n's WhatsApp-specific credential) keeps this portable to any n8n instance without needing Meta App Review as an n8n "tech provider". |
| `Log Lead to Google Sheets` | **Google Sheets OAuth2** (n8n's built-in) | Standard Google OAuth — connect the Google account that owns the destination spreadsheet. |
| `Notify Team - Human Handoff` (Slack) | **Slack API** | Only needed if you enable this node (see §7). |

## 5. Google Sheet setup

1. Create a spreadsheet with a sheet/tab named **`Leads`** (or rename the `sheetName` field in the node to
   match yours) with header row: `timestamp | sender_wa_id | name | first_message`.
2. In the `Log Lead to Google Sheets` node, set `documentId` (the value placeholder
   `REPLACE_WITH_GOOGLE_SHEET_ID` — either paste the ID from the sheet's URL, or once your Google credential
   is attached, use the node's "From list" picker instead, which also fills in `cachedResultName`
   automatically).
3. Behavior as shipped: it **appends a new row on every real text conversation turn** (not a strict
   one-row-per-lead upsert) — this keeps the template simple and dependency-free. If you want exactly one
   row per lead:
   - Switch `operation` from **Append Row** to **Append or Update Row**, and set the matching column to
     `sender_wa_id`.
   - Be aware this will over-write `first_message` on every subsequent turn (upsert replaces the whole
     row) — if you want to KEEP the true first message, add a Google Sheets "Get Row(s)" lookup by
     `sender_wa_id` before this node and only run the append when no row is found (an extra `IF` on the
     lookup's item count).

## 6. Swapping Google Sheets for a real CRM

The `Prepare AI Reply Text` node already assembles a clean, flat object (`senderId`, `senderName`,
`messageText`, `timestamp`, `replyText`) right before the lead gets logged — this is the hand-off point.
To use your own CRM instead of Google Sheets:

- Delete `Log Lead to Google Sheets`.
- Add your CRM's native n8n node (HubSpot, Pipedrive, Airtable, Supabase, etc.) OR a plain **HTTP Request**
  node pointed at your CRM's webhook/API, and connect it from `Prepare AI Reply Text`'s output (the same
  spot the Google Sheets node was fed from).
- Map `senderId` → phone/contact-id field, `senderName` → name field, `messageText` → note/first-touch
  field, `timestamp` → created-at field.

## 7. Human handoff — how it's triggered, and enabling the notification

Two independent triggers, either fires the handoff branch:

1. **Keyword match** on the customer's own message — checked in the `Needs Human Handoff?` node's
   expression, a case-insensitive word-boundary regex: `/\b(agent|human|representative|advisor|manager|נציג|אדם)\b/i`.
   Edit this list to match your language(s)/vocabulary.
2. **AI self-flag** — the SYSTEM_PROMPT instructs the model to end its reply with the literal token
   `HANDOFF_NEEDED` on its own line whenever it isn't confident it can help. The `Prepare AI Reply Text` node
   strips that token out (regex `/\s*HANDOFF_NEEDED\s*$/i`) before the text is ever sent to the customer, so
   they never see it. This is a lightweight heuristic, not a real confidence score — if you need something
   more rigorous, replace it with a dedicated classification step (a second, smaller LLM call, or a
   Guardrails/output-parser node) that runs on the incoming message before the main agent responds.

`Notify Team - Human Handoff` (Slack) is **disabled by default** (the node's `disabled: true` flag) so the
imported workflow runs with zero external notification dependency. To enable it:

1. Attach a Slack API credential (see §4).
2. Set `channelId` (currently `REPLACE_WITH_CHANNEL_ID` / `REPLACE_WITH_CHANNEL_NAME` placeholders) via the
   node's channel picker.
3. Toggle the node's disabled switch off (right-click → Enable, or the toggle in the node's top bar).
4. Or delete it and wire in any other target instead — a Microsoft Teams webhook, a Discord webhook, or a
   plain HTTP Request to any internal alerting endpoint. The upstream `Needs Human Handoff?` node's "true"
   output is the attachment point regardless of what you put there.

Either way, the customer-facing reply is unaffected — the handoff notification and the reply-to-customer
are two separate parallel actions off the same `Needs Human Handoff?` decision, both re-converging at
`Prepare AI Reply Text` → `Send WhatsApp Reply`.

## 8. Customizing the system prompt

Open the `AI Agent` node → Options → **System Message**. It's pre-filled with a block clearly marked
`SYSTEM_PROMPT (EDIT THIS BLOCK before going live)` followed by a `--- CUSTOMIZE BELOW ---` section with
four placeholders to fill in: business name, description, hours, and an FAQ bullet list. The instructions
above that (answer honestly, collect name+need, always reply in the customer's language, stay short, use
the `HANDOFF_NEEDED` token) are the mechanics the rest of the workflow depends on — keep those unless you
also update the corresponding `IF`/`Set` node expressions that reference them.

## 9. Memory

`Window Buffer Memory (per WhatsApp sender)` is n8n's built-in **Simple Memory** node
(`@n8n/n8n-nodes-langchain.memoryBufferWindow`) — in-memory only, no external database, keyed on
`{{ $('Extract Message Data').item.json.senderId }}` (the customer's WhatsApp ID), context window = 20
messages. This means conversation memory is **lost on n8n restart/redeploy** and does not scale beyond a
single n8n instance holding it in RAM. For anything beyond a demo/small deployment, swap this node for
Postgres Chat Memory or Redis Chat Memory (same `ai_memory` connection point into the AI Agent) so history
survives restarts.

## 10. Non-text messages

`Is Text Message?` routes anything where `messageType !== 'text'` (images, audio, video, documents,
locations, stickers, contacts, interactive replies, etc.) straight to a fixed reply ("Thanks for your
message! Right now I can only read text messages here...") without invoking the AI Agent at all — so no
LLM cost is spent on message types the assistant can't read. Edit `Prepare Text-Only Reply`'s `replyText`
field to change the wording or translate it (it's a single static string, not language-detected, since
there's no text to detect a language from).

## 11. Things I could NOT verify end-to-end (flag and check yourself)

- **Live message round-trip** — I validated the workflow's structure, connections, and expressions (via
  n8n-mcp's `validate_workflow`, 0 errors) and created/validated/deleted it as an inactive workflow on a
  real n8n instance, confirming n8n accepts and stores every node/parameter exactly as authored. I did
  **not** send a real WhatsApp message through it end-to-end (that needs a live Meta App + phone number +
  publicly reachable webhook + real OpenAI credential, none of which exist for this throwaway test
  workflow). Test this yourself once credentials are attached.
- **Exact Graph API version** — the HTTP Request node calls `graph.facebook.com/v22.0/...`. Meta deprecates
  API versions on a schedule; check developers.facebook.com/docs/graph-api/changelog for the current
  version before going live and bump the URL if v22.0 has aged out.
- **WhatsApp 24-hour session window** — Cloud API only allows free-form replies within 24h of the
  customer's last message; outside that window you must use a pre-approved message template. This
  workflow only sends free-form text replies — it will fail (Meta returns an error) if you try to
  message a customer outside that window through this flow. Not something this template handles.
- **Rate limits / Meta's messaging tier** — new WhatsApp Business numbers start on a low daily
  conversation tier that scales up with quality/volume. Not testable without a real account.
