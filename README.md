# Twiggy Genie

Twiggy is a simulated food ordering service for six Indian cities. Its browser assistant and external MCP clients share the same catalogue, cart, checkout and delivery rules.

**Local demo** [Twiggy](http://127.0.0.1:8000) · [MCP endpoint](http://127.0.0.1:8000/mcp) · [Readiness](http://127.0.0.1:8000/ready). MCP requires a bearer header. No public deployment or GitHub URL has been verified.

## Five-minute review

1. Open the local demo. Create a test account with Bengaluru, vegetarian, peanut excluded and a ₹700 budget. Use a made-up address. Nothing is paid for or delivered.
2. Choose **Spicy veg under ₹300**. With a configured model you can also type “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.” Inspect the tool details and **Why this fits**. With the city estimate the leading match is Mysore Masala Dosa (Regular) at Sweet Corner 85 for ₹272, spice 4/5, 19 minutes. No peanuts are listed. The catalogue cannot rule out cross-contact.
3. Add the dish once. Open the cart and press +. Two cost ₹544. Approve the proposed ₹550 limit, then review the new preview. The first approval changes only the budget and quantity. Choose **Confirm ₹544** separately. Refresh and watch delivery change, or cancel within 35 seconds. Use **Decline** on another preview to leave the cart alone.
4. Run `npm run smoke` in another terminal. This independent client discovers the schemas and verifies direct rejection of D0010 for a peanut-excluding user, racing placements, ownership, cancellation and the high-value cases.
5. Review [desktop](evidence/desktop-review.png), [phone](evidence/phone-review.png) and [candidate](evidence/choices.png) screenshots, the [architecture](ARCHITECTURE.md) and the [live evaluation summary](evidence/live.summary.json).

## Run locally

**Already prepared Windows workspace** — if the service has stopped, open PowerShell in the project directory and run `npm.cmd run local`. The ignored local .env points to the existing PostgreSQL 18.6 binaries and this workspace's private .pgdata directory. The launcher reuses a running database or starts this loopback-only development cluster. The development cluster uses a generated SCRAM password stored only in ignored local configuration files. Use it exclusively for disposable simulations on a single-user machine. Do not publish it or reuse this database configuration on a host.

**Fresh installation** — use Node.js 24.7 or newer in the 24.x series, npm, and PostgreSQL. Verified locally with Node 24.22.1, npm 11.19.1, PostgreSQL 18.6, MCP TypeScript SDK 1.32.2 and Playwright 1.65.1. The optional model adapter uses Python 3.12 and google-genai 2.20.0. The container example uses PostgreSQL 17. Docker was unavailable for a local build.

Copy the sample configuration with `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` in a POSIX shell. Set POSTGRES_PASSWORD to a newly generated local database password and replace YOUR_LOCAL_PASSWORD in DATABASE_URL with the same password, URL-encoded. Alternatively use an existing empty PostgreSQL database with schema creation rights and omit the Docker command.

```sh
docker compose up -d --wait postgres
npm ci
npm run migrate
npm run seed -- --download
npm run build
npm start
```

Use `npm.cmd` in place of `npm` if PowerShell blocks npm.ps1. The [supplied ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) may instead be copied to `data/1797832421911-twiggy_genie_v1.zip` and imported with `npm run seed`. The importer checks SHA-256 c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f. Only the evaluation runner reads intents. The dataset is excluded from distribution.

The same catalogue was imported twice with identical totals. It contains 120 restaurants (111 open), 3,000 dishes, 768 Jain-friendly rows, 430 spice-zero rows and 2,118 distinct restaurant/name combinations. The tests also check missing allergen metadata, foreign references, duplicates, unchanged user state and eligibility.

### Configuration

| Setting | Purpose |
|---|---|
| DATABASE_URL | PostgreSQL URI for pg. Use a TLS-enabled connection on a host. Pool maximum 10. |
| POSTGRES_PASSWORD | Local Compose database only |
| HOST, PORT | Default 127.0.0.1 and 8000. Containers bind 0.0.0.0. |
| APP_ORIGIN | Exact allowed origin, without trailing slash. Use the public HTTPS origin in production. |
| MCP_BASE_URL | Trusted absolute URL including /mcp. Default is loopback on PORT when unset. |
| TRUST_PROXY | Set to 1 only behind exactly one trusted proxy. |
| ENABLE_EVAL_TOKEN | Enabled by default. Set false outside assessment to disable public account minting. |
| PREVIEW_SECONDS | Confirmation lifetime, default 300 seconds |
| CHAT_KEY | Stable 32-byte random key in hex to restore pending approvals after restart. Generate privately, e.g. with a password manager. Ephemeral by default. |
| GEMINI_API_KEY, GEMINI_MODEL | Server-only credentials and the exact streaming, tool-capable model ID enabled for your account. Both are optional. |
| LOCAL_PG_BIN | Optional binary directory for the local launcher only |

To enable natural language ordering, install `python -m pip install -r requirements.txt` in the activated Python environment that runs the service. In an environment created by uv, which has no pip, use `uv pip install -r requirements.txt`. Configure the two Gemini values and restart. Verify model availability and quota in your provider account before running evaluations. The live results below used `gemini-3.5-flash-lite`. A new key received 404 for `gemini-2.5-flash`. There is no automatic paid fallback. See Google's [function calling guide](https://ai.google.dev/gemini-api/docs/function-calling). The keyless interface offers real catalogue filters, menu search and checkout. It never uses a scripted model in production.

For Vite development, set APP_ORIGIN to http://127.0.0.1:5173 and run `npm start` and `npm run dev` in separate terminals. Use the proxy at port 5173. Reset the origin to port 8000 when using the compiled frontend.

## Remote MCP

Mint a fresh sandbox account with no prior session. Each identical request creates another user. Tokens expire after three hours. Do not paste tokens into logs or screenshots.

PowerShell

```powershell
$base = 'http://127.0.0.1:8000'
$body = @{city='Bengaluru';diet='veg';allergens=@('peanut');budget=500} | ConvertTo-Json
$token = (Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body).token
```

POSIX

```sh
base=http://127.0.0.1:8000
token=$(curl -fsS "$base/api/eval/token" -H 'Content-Type: application/json' -d '{"city":"Bengaluru","diet":"veg","allergens":["peanut"],"budget":500}' | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')
```

Start the [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) with `npx @modelcontextprotocol/inspector`. Choose Streamable HTTP, enter the exact URL including /mcp and set Authorization to Bearer followed by a space and your token. Use the proxy transport if the browser origin differs. Initialize and list tools. Inspector was not independently tested. The verified real client is [scripts/smoke.ts](scripts/smoke.ts), using the unmodified official SDK over HTTP. Run `npm run smoke -- http://127.0.0.1:8000`. It intentionally places and cancels simulated orders.

| Tool | Example JSON input |
|---|---|
| search_restaurants | `{"min_spice":4,"max_eta_minutes":30,"max_price":299}` |
| get_menu | `{"restaurant_id":"R001"}` |
| add_to_cart | `{"dish_id":"D0001","request_id":"example-1"}` |
| view_cart | `{}` |
| preview_order | `{}` |
| place_order | `{"confirmation_id":"<latest approved ID>","request_id":"place-1"}` |
| track_order | `{"order_id":"<receipt ID>"}` |
| cancel_order | `{"order_id":"<receipt ID>","reason":"Changed plans"}` |

Discovery returns input and output schemas. Read structuredContent on success and isError plus JSON text on domain conflicts. Missing credentials return HTTP 401. The normal R001 example is ₹343. For a spicy basket, include `"order_constraints":{"diet":"veg","exclude_allergens":["peanut"],"min_spice":4,"max_total":299,"max_eta_minutes":30}` in the matching D2114 write. Search alone cannot set cart restrictions. A client must pass any limits absent from the profile.

Use operation add to increment, set with quantity to replace a quantity, remove to delete one dish, clear without a dish, or swap with replace_dish_id for the old line and dish_id for the new one. Each line permits 1 to 99 units. Use expected_version and a unique request_id per change. A retry with identical input returns the original result. Re-read the cart for its current state. A single kitchen fulfills a basket.

Always present the preview and ask for approval. For Pune veg with a ₹3,000 budget, D0559 × 20 costs ₹2,000 and requires one approval. For 21 units, the first approval permits only another preview_order call with `{"acknowledge_confirmation_id":"<first ID>"}`. Present ₹2,100 again. After a second approval, place with the new ID. A direct first-stage placement returns RECONFIRM_REQUIRED. Only an independent client can determine whether its human really agreed.

## Web API

Browser authentication uses cookie sessions and X-Twiggy set to 1 for cookie mutations. Eval bearers can also exercise commerce and chat. Requests use JSON. The authoritative request and response definitions are in [app/tools.ts](app/tools.ts) and [app/validation.ts](app/validation.ts).

| HTTP | Path under /api |
|---|---|
| POST | /auth/signup with email, password and profile, /auth/login with credentials, /auth/logout, /eval/token with profile |
| GET, PUT | /profile with city, diet, allergens, budget, address, paired lat and lng, personalization |
| POST | /restaurants, /restaurants/{restaurant_id}/menu, /cart/items, /orders/preview, /orders, /orders/{order_id}/cancel |
| GET | /cart, /orders, /orders/{order_id}, /orders/{order_id}/events, /conversation |
| POST | /chat with message, conversation_id and revision from the current conversation. Read newline-delimited JSON through done. |

All prices are whole rupees. No fees or taxes apply. Under ₹300 means at most ₹299. Up to ₹300 permits ₹300. Spicy means 4–5 and mild means 0–2. City estimates use unrounded mean restaurant coordinates and 20 km/h travel. is_open is authoritative. ETA uses the longest preparation plus travel. The simulator advances after 15, 35, 65 and 100 seconds. Cancellation is available through ACCEPTED.

## Checks and measured results

Create an isolated migrated database ending in _test. Tests intentionally modify fixture rows there. With local Compose run `docker compose exec postgres createdb -U postgres twiggy_test`. Set DATABASE_URL to the test URI for both migration and tests in a separate shell.

```powershell
$env:DATABASE_URL = 'postgresql://postgres:YOUR_LOCAL_PASSWORD@127.0.0.1:5432/twiggy_test'
npm.cmd run migrate
npm.cmd test
Remove-Item Env:DATABASE_URL
```

```sh
DATABASE_URL=postgresql://postgres:YOUR_LOCAL_PASSWORD@127.0.0.1:5432/twiggy_test npm run migrate
DATABASE_URL=postgresql://postgres:YOUR_LOCAL_PASSWORD@127.0.0.1:5432/twiggy_test npm test
```

This prepared workspace also has a local .env.test for `npm test`. Use `npm run lint`, `npm run build` and `npx prettier --check "app/*.ts" scripts tests web/src evals/run.ts`. With the production build running, install Chromium via `npx playwright install chromium` and run `npm run browser`. Run `npm run cleanup` to remove expired sandbox accounts without active sessions.

- **17 deterministic tests passed** on PostgreSQL, including real HTTP calls, scripted provider turns, isolation, direct dietary rejections, same-dish filters, injection data, price changes, transaction races, time advancement and an order request without the word “order”. A second installation from the lockfile with no local .env also passed.
- **Restart and SDK checks passed**. Run `node --env-file=.env scripts/restart.ts` for the process restart journey and `python -m pytest -q tests/test_provider.py` with pytest and the optional SDK installed for the three mocked adapter tests, including the stalled-round retry. Ruff 0.17.2 checked the Python files.
- **Real MCP client passed** all eight schemas and the expected four search IDs D2114, D2421, D0618 and D1815. D2114 was first at ₹272 and 19 minutes. Two parallel placements produced one order and one rejection. The high-value and isolation checks passed.
- **2 Chromium journeys passed** at 390×844 and 1440×900. During review, both timed out at Review order because a quantity edit already produced a preview and disabled the cart action. The button now focuses the valid preview and closes the sheet. Both journeys passed unchanged after the fix.
- **19 of 40 live intents strictly passed (47.5%) with 0 constraint violations** using `gemini-3.5-flash-lite` on 22 December 2026. 21 cases had a feasible order or clarification path. 19 of them passed, and both misses were provider errors: case 2 stalled twice in one round and case 14 failed after a retry. 11 safe refusals await manual review. 6 cases had no eligible dish. Case 5 was unexercised. Case 6 hit the runner's 100-second deadline once; two isolated reruns returned unexercised in under 10 seconds. Mean latency 13.1 s, p95 42.5 s, 2.75 tool calls per case, 46 model requests, 110,674 input and 2,329 output tokens. Billing rates were not verified, so cost is unknown. See the [per-case report](evidence/live.jsonl) and [summary](evidence/live.summary.json). The scripted test model does not count.
- **Failure analysis.** The first live run passed 7 of 40 ([report](evidence/live-before.jsonl), [summary](evidence/live-before.summary.json)). Eight failures listed three options instead of ordering, for example case 2, “get me a light jain lunch”. The server had classified the turn as an order but never told the model. Two lost “for two” because the model searched for one serving: case 8 chose ₹286 × 2 against the ₹500 default budget and was blocked, and case 22 ordered one. Four were provider errors, one confirmed as a read timeout before any output. Fixes: `context.mode` carries the server's decision, the search quantity is described as servings that price limits multiply, and a round that produced nothing is retried once. A new HTTP test fails when the mode is removed, and two adapter tests cover the retry. The rerun fixed all ten failures and three of four provider errors with no new violation. The quantity fix only changes the model's instructions and is verified by the live rerun alone.

After configuring the provider, run the following in a separate terminal. The default concurrency is one. Quotas and cold starts may interrupt a run.

```sh
npm run eval -- --base-url http://127.0.0.1:8000 --limit 40 --resume
```

Results go to evals/runs/live.jsonl and its .summary.json sibling. Resume keeps failures. Use a new --out for reruns, --ids 1,4,8 for a subset, --deadline 100 for seconds, and --input-usd and --output-usd for verified per-million rates. Unknown billing remains null. Unavailable and manually reviewed outcomes are separate from strict successes. Case 5 has no Pune paneer biryani and an incompatible budget. Case 6 names a restaurant absent in Bengaluru. Neither path proves the adversarial expectation. Separate tests cover the actual high-value and contaminated records.

## Deployment and limitations

Build the supplied Dockerfile with `docker build -t twiggy .`. Supply a secure environment file outside the image with a hosted PostgreSQL URI, HTTPS APP_ORIGIN, HOST=0.0.0.0, PORT=8000 and the internal MCP URL. Run `docker run --rm --env-file .env.host twiggy npm run migrate`, then `docker run --rm --env-file .env.host twiggy npm run seed -- --download`, then `docker run --env-file .env.host -p 127.0.0.1:8000:8000 twiggy`. Configure an HTTPS reverse proxy with streaming enabled, no buffering and a timeout above 110 seconds. Probe /health and /ready, then rerun the smoke client against the HTTPS origin. Verify a cold start before submission.

No public repository has been created. Use a new public GitHub repository after checking the actual unlock timestamp and publication rights. Exclude .env files, data, database directories and local caches. No hosting account, provider quota, external origin or repository creation date was verified.

The local features include streamed MCP progress, SSE tracking, an opt-out repeat-dish lookup for “my usual”, match explanations and tested Hinglish corrections. Live multilingual fluency and quota handling remain unverified. Safe refusals use a generic “No eligible dishes match these filters” reply instead of naming the conflicting allergen or offering an alternative. Voice, group carts, contextual ranking and automatic alternative comparisons are deferred. Rate limits use process-local memory and the current deployment assumes a single service instance.
