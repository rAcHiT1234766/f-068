import { db } from "./db.ts";
import type { Invoke } from "./turns.ts";
import type { Limits } from "./validation.ts";
import type { Item } from "./tools.ts";
export async function usual(
  owner: string,
  invoke: Invoke,
  rules: Limits,
): Promise<Item | undefined> {
  const { rows } = await db.query(
    `
 WITH recent AS (SELECT receipt,placed_at FROM orders WHERE owner=$1
 AND (status='DELIVERED' OR (status<>'CANCELLED' AND placed_at<=now()-interval '100 seconds'))
 ORDER BY placed_at DESC LIMIT 30)
 SELECT item->>'dish_id' id, item->>'restaurant_id' restaurant_id
 FROM recent, jsonb_array_elements(receipt->'items') item
 GROUP BY 1,2 HAVING count(*)>=2
 ORDER BY count(*) DESC,max(placed_at) DESC,1 LIMIT 3`,
    [owner],
  );
  for (const row of rows) {
    const menu = await invoke("get_menu", {
      restaurant_id: row.restaurant_id,
      limit: 25,
      order_constraints: rules,
    });
    const eligible = menu.items.find((i) => i.dish_id === row.id);
    if (eligible) return eligible;
  }
}
