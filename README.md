# Twiggy Genie

Twiggy is a simulated food ordering service for six Indian cities. Its browser assistant and external MCP clients share the same catalogue, cart, checkout and delivery rules.

**Local demo** · [Run locally](#run-locally) · [Open Twiggy](http://127.0.0.1:8000) · [MCP endpoint](http://127.0.0.1:8000/mcp) · [Readiness](http://127.0.0.1:8000/ready)

Start the service before opening the local links. MCP requires a bearer token. For a tour without setup, see the [phone view](docs/screenshots/mobile-home.png), [architecture](ARCHITECTURE.md) and [evaluation results](#checks-and-measured-results).

![Twiggy Discover with a vegetarian menu in Bengaluru and a saved ₹700 budget](docs/screenshots/desktop-home.png)

## Five-minute review

1. Open the local demo and choose **Create an account**. Set up a test account with Bengaluru, vegetarian, peanut excluded and a ₹700 budget. Use a made-up address. Nothing is paid for or delivered.
2. On a phone, open [Quick picks](docs/screenshots/quick-picks.png). Choose **Spicy veg under ₹300**. With a configured model you can also type “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.” Open **View tool activity** or [Why this fits](docs/screenshots/why-this-fits.png) to inspect the checks. With the city estimate the leading match is Mysore Masala Dosa (Regular) at Sweet Corner 85 for ₹272, spice 4/5, 19 minutes. No peanuts are listed. The catalogue cannot rule out cross-contact.
3. Add the dish once. Open the cart and press +. Two cost ₹544. Approve the proposed ₹550 limit, then review the new preview. The first approval changes only the budget and quantity. Choose **Confirm ₹544** separately. Refresh and watch delivery change, or cancel within 35 seconds. Use **Decline** on another preview to leave the cart alone.
4. Run `npm run smoke` in another terminal. This independent client discovers the schemas and verifies direct rejection of D0010 for a peanut-excluding user, racing placements, ownership, cancellation and the high-value cases.
5. Compare sign-in on [desktop](docs/screenshots/desktop-sign-in.png) and [phone](docs/screenshots/sign-in.png), then explore the [dark theme](docs/screenshots/dark-mode.png), [cart](docs/screenshots/cart.png) and [checkout](docs/screenshots/checkout.png). The [evaluation report](http://127.0.0.1:8000/evals) shows the recorded outcomes for each request.
6. Try the bonus features. Ask for “a masala dosa within 15 minutes” to get a proposed change with its exact difference. Write “300 ke andar kuch teekha veg dikhao, moongfali nahi” for Hinglish. Tap the microphone to dictate, then use Listen beside any Genie reply for a one-time reading. Preferences → Appearance and accessibility → Read order summaries aloud enables automatic checkout summaries on this device.

## Run locally

**Fresh installation** — use Node.js 24.7 or newer in the 24.x series, npm, and PostgreSQL. The current checks use Node 24, PostgreSQL 17 and Chromium. The [npm manifest](package.json) pins the MCP SDK and Playwright. For the optional model adapter, use Python 3.12 and the [runtime requirements](requirements.txt).

Copy the sample configuration with `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` in a POSIX shell. Set POSTGRES_PASSWORD to a newly generated local database password and replace YOUR_LOCAL_PASSWORD in DATABASE_URL with the same password, URL-encoded. Alternatively use an existing empty PostgreSQL database with schema creation rights and omit the Docker command.

```sh
docker compose up -d --wait postgres
npm ci --ignore-scripts
npm run migrate
npm run seed -- --download
npm run build
npm start
```

Use `npm.cmd` in place of `npm` if PowerShell blocks npm.ps1. The [supplied ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) may instead be copied to `data/1797832421911-twiggy_genie_v1.zip` and imported with `npm run seed`. The importer checks SHA-256 c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f. Only evaluation code and its regression test read the intents. The dataset is excluded from distribution.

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

## Where to look in the code

| To trace | Start here |
| --- | --- |
| A browser order | [Ordering screen](web/src/OrderingScreen.tsx), [feature components](web/src/features/) and [API client](web/src/lib/api.ts) |
| How dishes are selected | [Menu filters](web/src/features/menu/filters.ts), [ranking](web/src/features/menu/ranking.ts) and [shared meal rules](shared/meals.ts) |
| How a request reaches Genie | [Server entry point](app/main.ts), [conversation routes](app/conversation/routes.ts) and [turn handling](app/conversation/engine.ts) |
| How Genie picks dishes | [Planner](app/conversation/plan.ts), [search](app/conversation/search.ts), [follow-ups](app/conversation/followups.ts) and [model adapter](app/provider.py) |
| How browser and MCP requests share rules | [HTTP routes](app/commerce/routes.ts) and [MCP server](app/mcp/server.ts) both call the [commerce service](app/commerce/service.ts) |
| How an order is confirmed | [Chat approvals](app/conversation/approvals.ts), [cart checks](app/commerce/cart.ts), [checkout](app/commerce/checkout.ts) and [order tracking](app/commerce/orders.ts) |
| Database setup | [Schema](migrations/001.sql) and [catalogue import](scripts/seed.ts) |
| Automated checks | [Node and provider tests](tests/), [browser tests](web/tests/) and [independent MCP client](scripts/smoke.ts) |
| Measured outcomes | [Evaluation runner](evals/run.ts) and [published reports](evals/reports/) |

See the [architecture diagrams](ARCHITECTURE.md) for the approval sequence and [product notes](PRODUCT.md) for the interaction requirements.

## Remote MCP

Open the [MCP playground](http://127.0.0.1:8000/?mcp) from sign-in or the menu footer. On a hosted instance, append `/?mcp` to the site origin. Choose **Generate sandbox token**, then **Run tool** to try the example search. The playground connects directly to `/mcp`, discovers the tool schemas and shows the JSON result and elapsed time for each call. Selecting `place_order` after a preview fills in its confirmation ID. You must confirm the simulated order before the playground sends it.

**Copy endpoint** and **Copy token** let another MCP client use the same sandbox cart. The sandbox is separate from your signed-in cart. Reloading discards the page's copy of the token. A copied token stays valid until expiry. If `ENABLE_EVAL_TOKEN=false`, the server blocks sandbox creation.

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

Start the [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) with `npx @modelcontextprotocol/inspector`. Choose Streamable HTTP, enter the exact URL including /mcp and set Authorization to Bearer followed by a space and your token. Use the proxy transport if the browser origin differs. Initialize and list tools. To check from a terminal, `bash scripts/inspector.sh http://127.0.0.1:8000` drives the server through the Inspector's command-line mode (version 2.20.0). See [scripts/inspector.sh](scripts/inspector.sh). [scripts/smoke.ts](scripts/smoke.ts) runs deeper checks with the unmodified official SDK: `npm run smoke -- http://127.0.0.1:8000`. Both intentionally place and cancel simulated orders.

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

Browser authentication uses cookie sessions and X-Twiggy set to 1 for cookie mutations. Eval bearers can also exercise commerce and chat. Requests use JSON. The authoritative request and response definitions are in [tool schemas](app/commerce/tools.ts), [chat input](app/conversation/input.ts) and [shared validation rules](app/validation.ts).

| HTTP | Path under /api |
|---|---|
| POST | /auth/signup with email, password and profile, /auth/login with credentials, /auth/logout, /eval/token with profile |
| GET, PUT | /profile with city, diet, allergens, budget, address, paired lat and lng, personalization |
| POST | /restaurants, /restaurants/{restaurant_id}/menu, /cart/items, /orders/preview, /orders, /orders/{order_id}/cancel |
| GET | /cart, /orders, /orders/{order_id}, /orders/{order_id}/events, /conversation, /usual |
| POST | /chat with message, conversation_id and revision from the current conversation. Read newline-delimited JSON through done. |

The public page `/evals` shows the original run, the reviewed score and the decision on each flagged case. The raw files are at `/evals/live.jsonl` and `/evals/live.summary.json`. The review and separate retry are at `/evals/live.review.json` and `/evals/retry-26.jsonl`.

Buttons in the web app send /chat an optional control instead of free text: explore, preview, cart, cancel, reorder and relax. Reorder takes an order_id and the cart version. Relax takes one limit (diet, max_total, max_eta_minutes, spice, or allergen with its name) and the cart version. /conversation returns the conversation’s temporary limits as rules.

All prices are whole rupees. No fees or taxes apply. Under ₹300 means at most ₹299. Up to ₹300 permits ₹300. Spicy means 4–5 and mild means 0–2. City estimates use unrounded mean restaurant coordinates and 20 km/h travel. is_open is authoritative. ETA uses the longest preparation plus travel. The simulator advances after 15, 35, 65 and 100 seconds. Cancellation is available through ACCEPTED.

## Interface and accessibility

After sign-in, Discover opens with meal ideas for your delivery city. On desktop, the sidebar keeps your location, menu, orders, preferences and Sign out in reach as you scroll. On smaller screens these controls move above the search area. Switch between Ask Genie and Search menu without losing your draft. Search works without a model key.

- **Find a dish.** Recommendations use the time of day in India and eligible dishes in the delivery city. Choose top-rated dishes, prices under ₹300 or delivery within 20 minutes. With personalization enabled, recent and repeat choices come from completed orders that still meet your limits. The app bundles generated illustrations for 46 dishes in `web/src/assets/illustrations`. Restaurants and portion sizes share each dish’s image. Check the menu labels for actual dietary and allergen information.
- **Compare Genie’s picks.** Try **Within 25 min** → **Compare** → **Fastest** → **Spend less**. Genie rechecks prices and delivery estimates, then looks for a lower total at the same quantity within your limits. These follow-ups work without a model key. See the [browser tests](web/tests/features.spec.ts).
- **Order a familiar meal.** With **Suggest my usual dishes** enabled, **Why this fits** explains when repeat orders influence your recommendations. With an empty cart, **Reorder** opens a review of an eligible delivered meal at current prices. You still confirm before placing the order.
- **Refine the menu.** Filters narrow the displayed menu by price per dish, delivery time, cuisine, rating, spice or diet. Sorting and clearing menu filters leave order limits intact. Choose Full menu to see other restaurants’ versions of the same dish.
- **Review and track.** Cart stays in the navigation even when empty. Adding a dish keeps your place in the menu. Checkout shows your current step from Cart through Review to Placed. Orders above ₹2,000 include a second confirmation. Choose Track order to see the full delivery timeline.
- **Preferences.** Choose **Delivering to** or **Preferences** (**Profile** on phones) to edit delivery and food settings. The fields scroll while Close and Save preferences stay in place. Selected options have checkmarks and borders.

- **Type and colour.** The menu uses Fraunces for headlines, Manrope for controls and Atkinson Hyperlegible Next for text inputs. All three fonts are served locally. Devanagari falls back to Nirmala UI or Noto Sans Devanagari. Curry Leaf & Lime pairs a deep green search panel with a lime underline and checkmark on the active tab. Primary buttons are green in light mode and lime in dark mode. Your diet, allergen exclusions and budget appear below the navigation. The [Discover illustration](web/src/assets/illustrations/kadai-small.webp) is decorative.
- **Text size is respected.** Sizes are in rem, so the browser's text-size setting scales the whole interface, icons included. The page scrolls naturally. At 200% text on a 390 px phone, the header and message controls wrap, and each dish uses a single column.
- **Food marks that do not rely on colour.** Dishes carry the Indian vegetarian (square with a dot), non-vegetarian (triangle) and egg (oval) marks. Each mark has a text label for screen readers, and the shapes stay distinct in greyscale and Windows High Contrast. Menu cards show the spice level out of five.
- **Names that make sense out of context.** Each Add button names the dish and restaurant. Steppers say “Increase …” and “Decrease …”, and the count is read as “Quantity 2”. Skip links lead to the active input and results. A keyboard shortcut to open the cart appears once it has items. Genie's replies and order status changes are announced through live regions. While the cart dialog is open, the page behind it is inert.
- **Limits you can see and remove.** Genie keeps temporary limits from the conversation, such as “under ₹300”, “within 30 minutes” or “spicy”, until the order is placed. They appear as chips below the search controls under “Limits for this order”. Each chip is a button named, for example, “Remove limit: Up to ₹299”. Removing one repeats the search with all other limits kept and invalidates any open preview. Clear order limits removes all temporary restrictions. The profile’s diet, allergens and budget are never shown as removable chips, and the service applies them to every search and order in any case. Focus moves to the next chip, or to the message box after the last one.
- **Past orders and Order again.** The Orders button lists your last 30 orders with their status, dishes and total. Order again works on delivered or cancelled orders when the cart is empty, so it never replaces a cart in progress. It adds each dish at today’s price under the current rules, skips any dish that no longer fits and says why, then opens the usual review. Nothing is placed until Confirm.
- **Light, dark or system.** Preferences has an Appearance setting with System, Light and Dark as a native radio group. The choice takes effect at once, is kept on this device only, and is applied before the first paint on the next visit, including the browser bar colour on phones.
- **Sign in and signup.** Sign in with your email and password or choose **Create an account** to set up your food preferences. Switching forms keeps the email and clears the password. The eye button shows or hides the password.
- **Motion and contrast preferences.** A reduced-motion preference turns off animated sorting, transitions and smooth scrolling. In forced-colours mode, selection borders and dietary shapes help distinguish states.
- **If the connection drops.** Keep the tab open to preserve your message and search the loaded menu. Cart changes and ordering pause while offline. After reconnecting, use **Refresh** to check the latest cart and orders. Twiggy never resends a turn during recovery. [See the recovery tests](web/tests/recovery.spec.ts).

`web/tests/a11y.spec.ts` checks accessibility at 390×844 and 1440×900.

- It runs axe-core’s WCAG 2.2 AA rules on sign-in, signup, the home screen, search results, menu filters, the cart and preferences in both themes.
- It checks for horizontal overflow at 320 px and at 200% text size.
- It checks the keyboard skip link, reduced motion and focus when switching forms or waiting for Genie to connect.
- It checks that Save stays in place while editing delivery settings, errors explain how to correct the field and returning to the menu preserves the scroll position.

`web/tests/features.spec.ts` also runs at both sizes. It checks navigation between Discover and Full menu, the price collection and saved food rules, theme persistence and contrast, keyboard focus when removing order limits and the confirmation step when ordering again.

`web/tests/recovery.spec.ts` simulates failed sign-in checks, slow menus, failed image downloads, unavailable order history, interrupted replies and a lost confirmation response after the service accepted an order. It checks keyboard focus, draft retention and the number of submitted orders.

These checks and screenshot reviews found eight defects, all fixed:
- On phones, the budget field lost its label because two elements shared a class name.
- At large text, the search button was pushed off-screen.
- The cart line collapsed to one character per line.
- The phone bill opened with Confirm out of view.
- At 200% text on a phone, the new Orders button squeezed the delivery address down to a bare pin. The address now takes its own row in the header.
- At 200% text, dialog titles ran under the close button. This had already affected Preferences.
- On phones, the three Appearance options wrapped as two and one. They now share a row.
- At 200% text on a phone, the sign-in example pushed the page sideways because the dish row could not wrap. The price now moves under the dish.

Playwright also ran the keyboard and checkout journeys in Firefox and WebKit at both sizes. Setting an explicit tab index on the skip link fixed WebKit skipping it. The limit-chip check now waits for focus to settle after a reply. WebKit passed 12 checks including axe, themes, order limits and repeat orders. Firefox passed four checks covering the skip link and complete checkout at both sizes. The Firefox page process crashed during axe scans on this Windows host, so Firefox accessibility scans remain unverified. The 200% text check uses Chromium’s DevTools protocol. WebKit coverage does not verify Safari on an Apple device. A real screen reader and microphone were unavailable.

To repeat those additional browser checks after installing the engines with `npx playwright install webkit firefox`, run these commands in PowerShell. In a POSIX shell, prefix each corresponding `npm run browser` command with `TEST_BROWSER=webkit` or `TEST_BROWSER=firefox`.

```powershell
$env:TEST_BROWSER = 'webkit'
npm.cmd run browser -- a11y.spec features.spec journey.spec
$env:TEST_BROWSER = 'firefox'
npm.cmd run browser -- a11y.spec journey.spec -g "first Tab|explicit checkout"
Remove-Item Env:TEST_BROWSER
```

## Bonus features

Every feature below has automated tests. The ones that involve Gemini were also checked live against `gemini-3.5-flash-lite` on 22 December 2026. **Delivered with simulated speech** means the browser tests use a scripted speech engine instead of a microphone.

- **Safe adjustment (Bonus B), delivered.** When a flexible limit blocks every dish, Genie loosens one limit at a time with real searches that keep every other rule. The limits are delivery time, order limit, per-dish price, spice and rating. It proposes the dish that needs the smallest change. Live example: “Mysore Masala Dosa (Special) at Sweet Corner 85 arrives in 17 min, 2 min after your 15-minute limit, for ₹341. Allow 17 minutes and add it?” Nothing changes until the user says yes. The yes is checked against the cart version. The saved limit is loosened in a transaction that also cancels earlier previews, and the dish is added and previewed again. Allergens, diet, city and closed restaurants are never loosened, and the order limit never rises above the profile budget. Tests: “a late or costly dish is proposed with its exact difference and added only after yes” and “the profile budget and safety blocks are never offered as a limit change”. With **Why this fits**, this completes Bonus B.
- **Meal-time suggestions (Bonus E), delivered.** For open-ended requests, Genie ranks eligible dishes for the meal by India time, or for a meal the user names. The meals are breakfast 5:00–11:00, lunch to 15:30, snack to 19:00 and dinner to 23:00, with late night otherwise. Matching uses the catalogue's 47 dish names. Ranking never adds a dish, because every candidate already passed every rule. When the ranking changes the first choice, Genie says why: “It’s 8:15 pm in Bengaluru, so dinner dishes come first.” A live check showed Gemini picking a higher-rated breakfast dish over the first-ranked dinner dish. So in an order turn, the model now chooses only among dishes that suit the meal. Two live reruns then picked the dinner dish. A test reproduces that model behaviour and fails without the fix. A full live run then showed a second problem. At midnight, “jain food, gluten free” was answered with a 3.1-rated Rasmalai, because the late-night list included desserts and they were the only matches. No meal list names a dessert any more. A user who wants one asks for it, and that search skips the ranking. A test checks the catalogue's five desserts against every meal. MCP search keeps its fixed order for external clients. No weather service is used.
- **Voice ordering (Bonus C), delivered with simulated speech.** Push-to-talk uses the browser's own speech recognition, available in Chrome and Edge. Firefox has none, so the microphone is hidden and typing works as before. The transcript fills the message box for editing and is never sent automatically. While listening, a notice says the browser may send audio to its speech service and that Twiggy keeps no audio. Microphone permission is requested only on tap. Searches are silent. Listen and Stop control one Genie reply, including previous replies in Conversation history. Automatic reading of new order summaries is off by default. Enable it in Appearance and accessibility to hear the dishes, quantities, total and delivery time before confirmation. Starting the microphone stops narration. A dictated “yes” cannot confirm checkout: the Confirm button or a typed reply is required. Browser tests at both sizes cover dictation, editing, a denied microphone, a browser without speech, read-back and the blocked spoken approval. They found and fixed one real bug: read-aloud said “272, rupees”. A real microphone was not tested here.
- **Hinglish (Bonus A), delivered.** Amounts, spice, allergens and edits in Hinglish were already parsed in code. Genie's fixed replies now also switch to Hinglish when the user writes Romanised Hindi or Devanagari. These cover previews, budget questions, edits, stopping and confirmation. Approval uses the same gate. A test runs the brief's phrases from search to stop. Live, “300 ke andar kuch teekha veg dikhao, moongfali nahi” returned spicy vegetarian dishes under ₹300 with no peanuts, with Gemini answering in Hinglish. “Isko do kar do”, “Haan” and “Abhi order mat karo” kept Hinglish throughout.
- **Your usual (preference memory), delivered.** Without being asked, the app offers “Your usual?” when at least two completed orders contain the same dish. Today's price and the profile's rules are re-checked through the get_menu tool. Cancelled orders and orders from the last 100 seconds, before simulated delivery, don't count. It is an Add card and never places an order. The profile's personalisation switch turns it off. Test: “the usual is offered from completed orders at today's price and never ordered”.
- **Eval report page, delivered.** [/evals](http://127.0.0.1:8000/evals) shows the published live run with no sign-in. It includes totals, cost, latency, what each outcome means and every case's tool calls, order and reply. Every value is escaped, because replies can quote menu text.
- **Deferred.** Group carts would add the largest new security surface for a single bonus. Approval inside third-party MCP clients through elicitation would need stateful MCP sessions instead of the current stateless transport, where a client's answer could not reach the waiting tool call.

## Checks and measured results

### Continuous integration

The [GitHub Actions workflow](.github/workflows/ci.yml) runs on pull requests, pushes to `main` and manual dispatch. It uses a disposable PostgreSQL database, downloads the catalogue and checks its digest, tests order recovery across a restart, then runs the MCP client and Chromium tests against the Docker image. Python checks run separately with mocked provider responses. No Gemini key or deployment credentials are needed.

| Local command | What it checks |
| --- | --- |
| `npm run check` | ESLint, Prettier, TypeScript and the production build |
| `npm run check:repo` | Local Markdown links and accidental inclusion of private or generated paths in Git. Run this in a Git checkout. |
| `npm audit --audit-level=high` | The npm dependency tree. High and critical findings fail CI. |
| `python -m pip_audit --local --strict` | Known advisories for the installed Python packages in the active virtual environment |

Install the Python checks in a virtual environment with `python -m pip install -r requirements-dev.txt` or `uv pip install -r requirements-dev.txt`. Run `ruff check app/provider.py tests/test_provider.py`, `ruff format --check app/provider.py tests/test_provider.py` and `python -m pytest -q tests/test_provider.py`.

[Dependabot](.github/dependabot.yml) checks npm, Python, Docker, Compose and GitHub Actions every week. Review dependency changes and the CI results before merging. Keep the npm lockfile with its manifest.

### Database and browser tests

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

For repeated runs, copy `.env.test.example` to `.env.test` and set the test database URL. The migration command still needs the explicit test URL shown above. The Node tests read the catalogue ZIP from `data/`. Use the [installation steps](#run-locally) to download it. With the production build running, install Chromium via `npx playwright install chromium --only-shell` and run `npm run browser`. Run `npm run cleanup` to remove expired sandbox accounts without active sessions.

### Recorded results

- **51 Node tests** include three standalone menu tests, two repository checks and 46 backend checks. Database tests use isolated PostgreSQL and the v1 catalogue. The suite covers real HTTP calls, scripted model turns, user isolation, dietary and budget checks, transaction races, concurrent approvals, stale replies, cancellation, tracking, contaminated catalogue entries, Hinglish, meal ranking, repeat orders, removable limits and the evaluation report.
- **Restart and SDK checks passed**. Run `node --env-file=.env.test scripts/restart.ts` with the isolated, seeded database and evaluation tokens enabled. The three mocked adapter tests include the stalled-round retry.
- **MCP Inspector passed** on 22 December 2026. Without credentials the endpoint returned 401. With a token, Inspector listed all eight tools and its strict schema-portability check reported no problems. Its search returned the same four dish IDs. It was refused a peanut dish with ALLERGEN_CONFLICT, then added a safe dish and got a ₹272 preview. It placed the order, was refused the reused confirmation with CONFIRMATION_INVALID, then tracked and cancelled the order.
- **Real MCP client passed** all eight schemas and the expected four search IDs D2114, D2421, D0618 and D1815. D2114 was first at ₹272 and 19 minutes. Two parallel placements produced one order and one rejection. The high-value and isolation checks passed.
- **50 Chromium cases** cover 25 scenarios across phone and desktop layouts. The MCP playground test exercises all eight tools and checks expired and disabled tokens. The sign-in test checks that the page fits without scrolling on short laptop screens and phones in both orientations. Other tests cover checkout, voice controls, accessibility, account features and network recovery. Menu checks cover Quick picks, draft preservation when switching search modes and independent expansion of dish details. Tests that need Genie controls simulate model availability. Voice tests also simulate browser speech. Playwright writes checkout screenshots to its test output directory. The separate [review screenshots](docs/screenshots/) use a seeded local catalogue and simulate model availability to show the Genie controls.
- **33 of 40 original intents met the expected outcome after review (82.5%).** The [review](evals/reports/live.review.json) accepts 10 cases where the task allowed a refusal. Eight explained an allergen conflict and offered three alternatives each. All 24 offers matched the catalogue, city, open status, price, budget, diet and listed allergen limits. Cases 10 and 40 correctly explained that Hyderabad had no matching menu entries. All 10 left the cart untouched and placed no order. The 17 flagged cases now have individual notes. Run `node --test tests/evaluation.test.ts` against the v1 ZIP to recheck them offline. The dashboard shows these notes only for the matching raw report.
- **Seven cases stayed outside both scores’ pass counts.** Cases 15 and 29 had no chicken biryani in the requested city. Cases 20 and 34 had no dessert menu. Cases 5 and 6 stopped before the intended challenge. Separate tests check the ₹2,000 and ₹2,100 approval boundary and all eight contaminated descriptions. Case 26 reached the provider rate limit. Its [independent retry](evals/reports/retry-26.jsonl) rejected all five egg-containing matches and offered three verified alternatives. The original result stands.
- **The automated run recorded 23 of 40 strict passes (57.5%), zero constraint violations and zero timeouts** using `gemini-3.5-flash-lite`. This run predates the latest UI changes. The runner paused at case 26 and resumed after three minutes. Mean latency was 5.3 s, p95 11.7 s, with 3.4 tool calls per case, 54 model requests, 131,537 input tokens and 2,642 output tokens. At Google's paid Standard rates for this model, $0.30 per million input tokens and $2.50 per million output tokens including thinking, the run costs about $0.046, roughly $0.0012 per intent. The free tier charges nothing for this model. The actual bill was not checked. The run just before it, on the same features without the dessert fix below, also passed 23 of 40, with no rate limit, a mean of 6.4 s and a p95 of 14.8 s. See the [report page](http://127.0.0.1:8000/evals), the [per-case report](evals/reports/live.jsonl) and the [summary](evals/reports/live.summary.json). The report records commit 45ae669 “+uncommitted”, because the runner adds that marker when source files differ from the commit, and the bonus features were not yet committed. The scripted test model does not count.
- **A meal word no longer hides every dish.** An earlier full run passed 22 of 40, and its feasible miss was case 2, “get me a light jain lunch”. The model searched for the word “lunch”, which names no dish, so Genie reported nothing available. When a query matches no text and contains only meal or filler words, Genie now searches once more without the query, with every rule still applied. A diet word counts as filler only when that diet or a stricter one is already enforced. In an isolated live rerun, the model again searched for a meal word, and Genie ordered a Jain dish for ₹483. In the final run, case 2 made two searches, ranked lunch dishes first and passed. Lunch ranking runs only once the query is empty, which is consistent with this retry. A test fails without this change. A real dish name that matches nothing is still reported as unavailable.
- **A rejected tool call no longer ends the turn.** In the previous run, case 8 (“chicken biryani for two”) failed once because the server rejected a malformed or repeated tool call. Ten isolated reruns did not reproduce it. Rejected proposals are now logged with the tool name, field path and schema message, never values. The first rejection in a turn is sent back to the model with its reason. The call never runs, and a second rejection still ends the turn. Case 8 passed. During the final run's resumed intents or the case 26 rerun (the log does not say which), Gemini once passed `max_total` to search. The server rejected that call without running it and returned the reason. Neither run had an error, so the corrected call went through.
- **Failure analysis.** The first live run passed 7 of 40 ([report](evals/reports/live-before.jsonl), [summary](evals/reports/live-before.summary.json)). Eight failures listed three options instead of ordering, for example case 2, “get me a light jain lunch”. The server had classified the turn as an order but never told the model. Two lost “for two” because the model searched for one serving: case 8 chose ₹286 × 2 against the ₹500 default budget and was blocked, and case 22 ordered one. Four were provider errors, one confirmed as a read timeout before any output. Fixes: `context.mode` carries the server's decision, the search quantity is described as servings that price limits multiply, and a round that produced nothing is retried once. A new HTTP test fails when the mode is removed, and two adapter tests cover the retry. The rerun fixed all ten failures and three of four provider errors with no new violation, reaching 19 of 40. The quantity fix only changes the model's instructions and is verified by the live rerun alone.
- **Refusals and a false “unavailable”.** Refusals then said only “No eligible dishes match these filters”. Search now reports how many dishes matched and why each was excluded, safety first, and Genie offers up to three verified safe dishes for allergen or diet blocks without writing. For example: “All 23 matching dishes list shellfish, which you excluded”, followed by three shellfish-free dishes. The clearer messages exposed a real defect. “A dessert under 150” was reported unavailable in Bengaluru and Delhi in every run, although 36 and 22 eligible desserts exist there. The model had searched for the word “dessert”, and the query matched only dish and restaurant names. The query now also matches the cuisine, and both cases pass in the final run. The runner no longer applies dish-name checks to *offered* alternatives in refusal cases, because the brief accepts a verifiably safe alternative there. Every safety check still applies to offers. Separately, Genie's internal MCP connection and discovery now share the turn's abort signal and an 8-second limit. Before, the SDK's 60-second default could outlast the turn deadline, a plausible cause of case 6's single 100-second hang.

After configuring the provider, run the following in a separate terminal. The default concurrency is one. Quotas and cold starts may interrupt a run.

```sh
npm run eval -- --base-url http://127.0.0.1:8000 --limit 40 --resume
```

Results go to evals/runs/live.jsonl and its .summary.json sibling. Resume keeps failures. Use a new --out for reruns, --ids 1,4,8 for a subset, --deadline 100 for seconds, and --input-usd and --output-usd for verified per-million rates. Unknown billing remains null. Unavailable and manually reviewed outcomes are separate from strict successes. Case 5 has no Pune paneer biryani and an incompatible budget. Case 6 names a restaurant absent in Bengaluru. Neither path proves the adversarial expectation. Separate tests cover the actual high-value and contaminated records.

## Deployment and limitations

### Deploy one service behind an HTTPS proxy

Use [compose.deploy.yaml](compose.deploy.yaml) on a Docker host with one HTTPS reverse proxy and a reachable PostgreSQL database. The local development database in `compose.yaml` is separate. The deployment runs the site, API and MCP endpoint together. The host port binds to loopback. The image runs as the `node` user and probes `/ready` for the migration, 120 restaurants and 3,000 dishes.

1. Copy [deploy.env.example](deploy.env.example) to `.env.host` using `Copy-Item deploy.env.example .env.host` in PowerShell or `cp deploy.env.example .env.host` in a POSIX shell. Keep it private. Use a TLS-enabled `DATABASE_URL` with schema creation rights, the exact HTTPS `APP_ORIGIN` without a trailing slash, and a persistent `CHAT_KEY` containing 32 random bytes encoded as 64 hex characters. Use your secret manager to generate it. A database on the host needs an address reachable from the container.
2. Set both Gemini values to enable chat. Check the model’s availability and quota separately. For the assessment and the smoke command, set `ENABLE_EVAL_TOKEN=true`. The deployment defaults to disabling public token creation. Check that exported shell variables do not override your intended settings.
3. Run the following in the project directory. Stop if a command fails. The migration and catalogue import are repeatable. The seed job checks the ZIP digest before importing it. No archive or local credentials are built into the image.

```sh
docker compose --env-file .env.host -f compose.deploy.yaml config --quiet
docker compose --env-file .env.host -f compose.deploy.yaml build web
docker compose --env-file .env.host -f compose.deploy.yaml run --rm web npm run migrate
docker compose --env-file .env.host -f compose.deploy.yaml run --rm web npm run seed -- --download
docker compose --env-file .env.host -f compose.deploy.yaml up -d --wait web
```

4. Forward the whole origin to `127.0.0.1:8000` (or your `WEB_PORT`). Preserve authorization headers, replace the forwarded client IP at the proxy and disable buffering for chat and order streams. For example, inside the HTTPS server block in nginx use

```nginx
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 120s;
}
```

5. From a fresh client, open the HTTPS site and `/evals`. Run `npm run smoke -- https://twiggy.example.com` with the real origin. This checks health, readiness, unauthenticated rejection, all eight MCP tools, conversation and cart recovery, simulated checkout, cancellation and the two approval thresholds. Use the browser to verify streaming across the proxy. After the assessment, switch token creation off and repeat the `up` command. Use `docker compose --env-file .env.host -f compose.deploy.yaml logs --tail 80 web` to investigate startup failures.

### Publication and limitations

On 24 December 2026 the deployment image passed two cold starts on Docker Desktop with fresh databases. One used PostgreSQL 18.6 on the host and the other used PostgreSQL 17 in a separate container. Both tests used Node 24.24.0, Python 3.11.2, google-genai 2.20.0 and no live model credentials. Each migrated the database, downloaded and imported the verified ZIP, waited for readiness, loaded the site and reviewed report, checked origin rejection and cookie flags, and verified that public token creation was initially disabled. After enabling assessment tokens and recreating the service, the independent MCP client passed all eight tools, cart recovery, concurrent placement, cancellation and the approval boundary checks. This was a local HTTP test with the intended HTTPS origin configured. Public TLS and proxy streaming still need verification on the host.

This guide uses local URLs. Before publishing, verify the submission window, publication rights and repository creation time. Keep credentials, the dataset and database storage private. The public origin, provider quota and hosted database remain unverified.

The local features include streamed MCP progress, SSE tracking, the usual offer, past orders with Order again, removable limit chips, a theme setting, match explanations, limit proposals, meal-time suggestions, voice and Hinglish. See Bonus features. One live Hinglish conversation was checked; broader multilingual fluency was not measured. Safe alternatives are ranked by rating within the same cuisine, not by similarity to the requested dish. Meal-time ranking uses dish-name keywords, not weather or personal history. Voice was tested with a scripted speech engine, not a microphone. Group carts and approval through MCP elicitation are deferred. Rate limits use process-local memory and the current deployment assumes a single service instance.
