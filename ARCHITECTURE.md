# Twiggy architecture

```text
Browser ── cookie ──> Express ──> profile, history, event stream
                       │
                       ├── Genie ── stdin/stdout ──> Google Gen AI SDK
                       │     └── official HTTP MCP client ───┐
External bearer client ───────────────────────────────────> /mcp
                       │                                     │
                       └── REST commerce ─────> run() <──────┘
                                                  │
                                             PostgreSQL
```

A single Node 24 service keeps browser and MCP orders on the same checkout path. It uses Express, Zod schemas, the official MCP TypeScript client and server, and parameterised PostgreSQL queries. The schema lives in numbered SQL migrations. A turn-local Python process keeps Google-specific code isolated. This adds startup time per planning turn. The container includes both runtimes. Local menu search and checkout work without Python or a Gemini key. The Python adapter only receives sanitized context and model settings. It cannot access the database through an inherited connection string.

## Backend code map

[Server setup](app/main.ts) registers public endpoints, authentication, chat and commerce routes. [HTTP middleware](app/http.ts) enforces request limits and origin checks. [Credentials](app/credentials.ts) resolve the owner of each request.

To trace a chat order, follow these steps.

1. [Conversation routes](app/conversation/routes.ts) validate the request and start an event stream after the [session store](app/conversation/session.ts) claims the expected revision.
2. The [turn handler](app/conversation/engine.ts) takes any pending choice once. Button actions take precedence over their display text. Free text can trigger a follow-up, an edit, an approval or a request to the [planner](app/conversation/plan.ts).
3. The [tool caller](app/conversation/invoke.ts) opens an [MCP client](app/mcp/client.ts) for this turn and revokes its temporary credential on exit. The [MCP server](app/mcp/server.ts) and [browser routes](app/commerce/routes.ts) share the same [service](app/commerce/service.ts), which owns the transaction and handles retries by request ID.
4. [Cart pricing](app/commerce/cart.ts) applies [policy checks](app/commerce/policy.ts). [Chat approvals](app/conversation/approvals.ts) display the priced preview and handle the next reply. [Checkout](app/commerce/checkout.ts) rechecks the quote before writing the order. [Order tracking](app/commerce/orders.ts) determines delivery status and whether cancellation is still possible.

The [conversation tests](tests/conversation.test.ts) use a scripted model. The [checkout tests](tests/checkout.test.ts) exercise the HTTP and MCP paths together, including two simultaneous approvals of the same quote. The [commerce tests](tests/commerce.test.ts) verify transactions directly against PostgreSQL.

## Browser interface

[App](web/src/App.tsx) starts the session. [OrderingScreen](web/src/OrderingScreen.tsx) connects the menu, conversation, cart and checkout. Each feature owns its views and hooks. The [style entry point](web/src/styles/index.css) keeps the cascade in one place, with responsive, motion and contrast rules last.

The [session hook](web/src/hooks/useOrderSession.ts) refreshes cart, conversation, menu and order history after a request. The [stream reader](web/src/features/chat/streamReply.ts) handles partial output while the request is in flight. Recovering a lost connection reads current state without resending an order. The server checks every cart change and confirmation.

The browser and server use the same [meal ranking](shared/meals.ts). [Shared types](shared/contracts.ts) derive cart, order and control shapes from server schemas at compile time. The browser bundle never needs the database or model adapter.

## Identity and data

Browser sessions use HttpOnly, SameSite Strict cookies with Secure enabled on HTTPS. State-changing cookie requests use a custom header and exact origin validation. Eval tokens identify fresh users with no login. Internal credentials have a two-minute lifetime and are deleted after a turn. Credentials are random and stored by digest. Every MCP request authenticates separately with a bearer token. Stateless transports capture one owner and close with the HTTP response. No client supplies an owner ID. Separate credential kinds prevent browser cookies from authenticating MCP requests.

The importer uses two known JSON entries after checking the ZIP digest. It validates the complete dataset and upserts only catalogue rows in one transaction. Production never reads evaluation intents. Filtering evaluates one joined dish at a time. A kitchen can serve multiple diets. A dish's allergen metadata cannot rule out cross-contact. Closed flags take priority over opening hours. Dish identities survive duplicate names.

## A turn and checkout

```mermaid
sequenceDiagram
  participant U as User
  participant G as Genie
  participant M as MCP
  participant D as PostgreSQL
  U->>G: Request with constraints
  G->>M: search_restaurants
  M-->>G: Eligible dishes
  G->>M: add_to_cart + version + restrictions
  M->>D: Validate and save
  G->>M: preview_order
  M->>D: Bind digest and snapshot
  G-->>U: Items, total, ETA and approval question
  U->>G: New affirmative message
  opt Total above ₹2,000
    G->>M: preview_order with acknowledgement
    M->>D: Consume stage one and issue stage two
    G-->>U: Ask again with exact amount
    U->>G: Separate approval
  end
  G->>M: place_order
  M->>D: Lock, reprice, compare, consume, insert and clear
  M-->>G: Receipt
  G-->>U: Receipt and authenticated status events
```

Each tool runs in its own transaction. The principal row and cart are locked first, followed by relevant catalogue rows in dish ID order. The shared policy checks all resulting lines before committing. Profile edits increment versions. Cart writes invalidate confirmations. Temporary allergy and diet restrictions only become stricter, and an explicit spice swap replaces spice bounds. Loosening a temporary limit (the order limit, or a proposed delivery time, price, spice or rating) requires a distinct conversation decision. The order limit remains capped at the profile budget. The change is one versioned cart update that also invalidates confirmations. Settings changes invalidate previous approvals.

The confirmation digest, owner, cart and profile versions, stage, expiry and priced snapshot are checked in [checkout](app/commerce/checkout.ts). The unique order checkout reference backs up single use. Purchased lines and destination are part of an immutable JSON receipt. The conversation stores its pending capability encrypted with a server-side key. Configure a persistent CHAT_KEY across restarts. Without one, a restart requires another preview. The UI receives a redacted preview and the current conversation revision. A stale reply cannot approve a newer quote. External clients must present the full amount and obtain the human decision themselves. A valid capability sequence cannot prove what another application displayed.

The conversation lease serializes turns across workers without holding database connections during model or network waits. Progress is newline-delimited JSON from real MCP calls. Conversation IDs and revision checks protect replies. Changes use request IDs scoped by user and input fingerprint. After an ambiguous timeout, refresh orders and cart before making another change. Genie's internal MCP connection, discovery and tool calls share the turn's abort signal with an 8-second limit, and closing the client waits at most 2 seconds. Otherwise the SDK's 60-second default per request could outlast the 50-second turn deadline and the 65-second lease. Delivery uses elapsed time from placement and reconciles on reads or authenticated SSE ticks. The stream reconnects with the current snapshot. PLACED and ACCEPTED can be cancelled. Stages advance after 15, 35, 65 and 100 seconds independently of the estimated travel time.

## Model boundary

Only planning tools discovered over HTTP reach the provider. Checkout, cancellation and settings changes are outside its declarations. Every proposal is checked against discovery, the local schema and current cart state. A malformed or repeated proposal never runs. The first one in a turn gets the schema reason back so the model can correct it. A second one, or a tool outside the plan, ends the turn. The log records the tool name, field path and schema message, never argument values. The model receives limited catalogue fields, never descriptions, tokens or address fields. Untrusted names remain data. The server caps rounds, calls, duplicates and elapsed time. The deterministic order or browse classification reaches the model as `context.mode`. Browse turns still cannot write the cart in code. The adapter retries a round once after a timeout or server error, and only when nothing has streamed yet. Each attempt has 20 seconds, so two fit inside the 50-second turn deadline. It never routes to another provider. Failures log the category, exception class and status, never exception text. Usage events are reported when available.

The text query matches dish names, restaurant names and cuisines, so “dessert” finds the Desserts cuisine. When nothing is eligible, search returns `blocked`: how many dishes matched the text filters, why each was excluded, and their most common cuisine. Reasons are assigned safety first, so a dish with an excluded allergen is never described as only too expensive or closed. MCP clients receive the same explanation. When only flexible limits block a request, [the adjustment handler](app/conversation/adjust.ts) makes one real search for each limit with only that limit removed, in the order delivery time, order limit, per-dish price, spice and rating. Every other rule still applies. It proposes the dish needing the smallest relative change, with the exact difference, for example “17 min, 2 min after your 15-minute limit”. The proposal is kept for one turn with the cart version. A yes loosens that one limit and adds and previews the dish. A browse turn shows the options instead. Any other reply discards it. The order limit is proposed only below the profile budget. Allergen and diet blocks are never relaxed. Instead a second real search, in the same cuisine and then anywhere, offers up to three verified safe dishes without writing to the cart. When the model's query matched no text at all and contains only meal or filler words, such as “lunch” or “light dinner”, Genie searches once more without the query, with every rule still applied. A diet word counts as filler only when that diet or a stricter one is already enforced. A real dish name that matches nothing is still reported as unavailable. Missing Gemini configuration leaves menu search and deterministic checkout available.

Open-ended searches (no dish, restaurant or cuisine) fetch up to 25 eligible dishes. [Shared meal rules](shared/meals.ts) rank those suited to the meal first: the meal the user names, otherwise the slot for the current India time, from a separate clock that tests pin. Every ranked dish has already passed every rule. No meal list names a dessert, so the clock never turns a request for food into a sweet. In an order turn the model sees only the suited dishes when any exist, because live it sometimes skipped the first-ranked one. MCP search results are not reranked.

Fixed replies (previews, budget questions, edits, stop and placement) have Hinglish versions, chosen when the message contains Romanised Hindi markers or Devanagari. The [approval templates](app/conversation/approvals.ts) use the exact amount from the verified preview. The [usual order lookup](app/commerce/history.ts) counts dishes from orders that are delivered, or not cancelled and older than 100 seconds, needs at least two, and re-checks the dish through the get_menu tool, so the price and every profile rule are current. It is shown as an Add card and never writes on its own. Voice is browser-only (web/src/features/chat/voice.ts). Dictation fills the editable message box, a spoken approval is refused while a preview is pending, and read-aloud speaks the redacted preview. The server receives text only. The public /evals page (app/report.ts) renders the [published reports](evals/reports/) with every value HTML-escaped. It reads no evaluation intents.

The simulated destination is the supplied coordinate pair or the arithmetic city mean. Travel is Haversine distance at 20 km/h rounded up, plus the longest parallel preparation. Real traffic, tax, delivery charges, maps, external restaurants and payment systems are outside this simulation.
