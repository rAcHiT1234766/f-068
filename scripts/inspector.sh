#!/usr/bin/env bash
# Drive the official MCP Inspector CLI through Twiggy's checkout flow.
# Usage: bash scripts/inspector.sh [base-url]   (places and cancels a simulated order)
set -u
BASE=${1:-http://127.0.0.1:8000}
INSP="npx -y @modelcontextprotocol/inspector@2.20.0 --cli $BASE/mcp --transport http"
TOKEN=$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"city":"Bengaluru","diet":"veg","allergens":["peanut"],"budget":500}' |
  node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')
call() { $INSP --header "Authorization: Bearer $TOKEN" "$@" 2>&1 | sed "s/$TOKEN/<token>/g"; }
# Print one expression over the tool result, or the domain error for isError results.
show() {
  node -e '
    const s = require("fs").readFileSync(0, "utf8");
    const j = JSON.parse(s.lastIndexOf("\n{") > 0 ? s.slice(0, s.lastIndexOf("\n{")) : s);
    const r = j.structuredContent ?? JSON.parse(j.content[0].text);
    console.log(j.isError ? "rejected " + r.code : eval(process.argv[1]));
  ' "$1"
}
echo "No credentials: HTTP $(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/mcp" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')"
echo "Tools: $(call --method tools/list --strict | node -pe '
  JSON.parse(require("fs").readFileSync(0, "utf8")).tools.map((t) => t.name).join(", ")')"
echo "Search: $(call --method tools/call --tool-name search_restaurants \
  --tool-arg min_spice=4 max_eta_minutes=30 max_price=299 |
  show 'r.items.map((i) => i.dish_id + " ₹" + i.line_total).join(", ")')"
echo "Add D0010 (peanut): $(call --method tools/call --tool-name add_to_cart \
  --tool-arg dish_id=D0010 request_id=insp-peanut | show '"added"')"
echo "Add D2114: $(call --method tools/call --tool-name add_to_cart \
  --tool-arg dish_id=D2114 request_id=insp-add | show '"total ₹" + r.total')"
PREVIEW=$(call --method tools/call --tool-name preview_order)
CID=$(show 'r.confirmation_id' <<<"$PREVIEW")
echo "Preview: $(show '"stage " + r.stage + ", " + r.question' <<<"$PREVIEW")"
ORDER=$(call --method tools/call --tool-name place_order \
  --tool-arg confirmation_id="$CID" request_id=insp-place)
OID=$(show 'r.order_id' <<<"$ORDER")
echo "Place: $(show 'r.status + " ₹" + r.total' <<<"$ORDER")"
echo "Replay confirmation: $(call --method tools/call --tool-name place_order \
  --tool-arg confirmation_id="$CID" request_id=insp-replay | show 'r.status')"
echo "Track: $(call --method tools/call --tool-name track_order \
  --tool-arg order_id="$OID" | show 'r.status')"
echo "Cancel: $(call --method tools/call --tool-name cancel_order \
  --tool-arg order_id="$OID" "reason=Inspector check" | show 'r.status')"
