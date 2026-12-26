import { useId, type ReactNode } from "react";
import { Clock3, Check, MapPin } from "lucide-react";
import type { Preview } from "../../../../shared/contracts.ts";
import { money, source, formatTime } from "../../lib/format.ts";
import { Action } from "../../components/ui/Action.tsx";
import { Diet } from "../../components/ui/Diet.tsx";
import { CheckoutProgress } from "./CheckoutProgress.tsx";

export function Quote({
  preview,
  loading,
  decide,
  edit,
  listen,
}: {
  preview: Preview;
  loading: boolean;
  decide: (yes: boolean) => void;
  edit: () => void;
  listen: ReactNode;
}) {
  const id = useId();
  const second = preview.stage === 2;
  const twice = preview.total > 2000 && preview.stage === 1;
  return (
    <article className="quote" tabIndex={-1} aria-labelledby={id}>
      <CheckoutProgress
        step={second ? "confirm" : "review"}
        highValue={twice || second}
      />
      <div className="summary">
        <header>
          <div className="review-head">
            <p className="eyebrow">
              {second ? "Final confirmation" : "Review your order"}
            </p>
            <div className="reply-controls">
              {listen}
              <Action className="text" disabled={loading} onClick={edit}>
                Edit cart
              </Action>
            </div>
          </div>
          <h3 id={id}>{preview.items[0].restaurant.name}</h3>
        </header>
        <ul className="bill">
          {preview.items.map((i) => (
            <li key={i.dish_id}>
              <span className="what">
                <Diet type={i.veg_type} />
                <span>
                  {i.quantity} × {i.name}
                </span>
              </span>
              <span className="leader" aria-hidden />
              <span className="amount">{money(i.line_total)}</span>
            </li>
          ))}
        </ul>
        <dl className="sums">
          <div>
            <dt>Delivery and taxes</dt>
            <dd>{money(preview.fees)}</dd>
          </div>
          <div className="total">
            <dt>Total</dt>
            <dd>{money(preview.total)}</dd>
          </div>
        </dl>
        <p className="meta">
          <span>
            <MapPin size={15} aria-hidden /> {preview.destination} (
            {source(preview.location_source)})
          </span>
          <span>
            <Clock3 size={15} aria-hidden /> about {preview.eta_minutes} min
          </span>
        </p>
      </div>
      <div className="approval">
        {(twice || second) && (
          <p className="note warn">
            Orders above ₹2,000 are confirmed twice, so you see the amount again
            before anything is placed.
          </p>
        )}
        <p className="ask">{preview.question}</p>
        <div className="actions">
          <Action disabled={loading} onClick={() => decide(false)}>
            Decline
          </Action>
          <Action
            disabled={loading}
            className="primary"
            onClick={() => decide(true)}
          >
            <Check size={18} aria-hidden />
            {twice ? "Continue" : "Confirm"} {money(preview.total)}
          </Action>
        </div>
        <p className="fine">
          Price held until {formatTime(preview.expires_at)}. Simulated order:
          nothing is charged.
        </p>
      </div>
    </article>
  );
}
