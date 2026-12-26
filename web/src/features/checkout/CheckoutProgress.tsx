import { Check } from "lucide-react";

export function CheckoutProgress({
  step,
  highValue,
}: {
  step: "cart" | "review" | "confirm" | "placed";
  highValue: boolean;
}) {
  const stages = [
    "Cart",
    "Review",
    ...(highValue ? ["Confirm"] : []),
    "Placed",
  ];
  const current =
    step === "placed"
      ? stages.length - 1
      : step === "confirm"
        ? 2
        : step === "review"
          ? 1
          : 0;
  return (
    <ol className="checkout-progress" aria-label="Checkout progress">
      {stages.map((name, i) => (
        <li
          key={name}
          aria-current={current === i ? "step" : undefined}
          data-done={i < current}
        >
          <span className="step-number" aria-hidden>
            {i < current || step === "placed" ? (
              <Check size={14} strokeWidth={3} />
            ) : (
              i + 1
            )}
          </span>
          {name}
        </li>
      ))}
    </ol>
  );
}
