import type { Item } from "../../../../shared/contracts.ts";
import { money } from "../../lib/format.ts";

export function Comparison({
  items,
  inspect,
}: {
  items: Item[];
  inspect: (id: string) => void;
}) {
  return (
    <table className="pick-comparison">
      <caption>Choose a dish to see its details</caption>
      <thead>
        <tr>
          <th scope="col">Dish</th>
          <th scope="col">Total</th>
          <th scope="col">Time</th>
          <th scope="col">Rating</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.dish_id}>
            <th scope="row">
              <button onClick={() => inspect(item.dish_id)}>
                {item.quantity > 1 && item.quantity + " × "}
                {item.name}
                <small>{item.restaurant.name}</small>
              </button>
            </th>
            <td>{money(item.line_total)}</td>
            <td>{item.eta_minutes} min</td>
            <td>
              {item.rating.toFixed(1)}
              <span className="sr-only"> out of 5</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
