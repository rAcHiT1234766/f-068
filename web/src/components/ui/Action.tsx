import type { ComponentProps } from "react";

/** Use the same explanation for assistive technology and the hover hint. */
export function Action({
  reason,
  ...props
}: ComponentProps<"button"> & { reason?: string }) {
  const why = props.disabled
    ? (reason ?? "Wait for the current update to finish.")
    : undefined;
  return (
    <button {...props} title={why ?? props.title} aria-description={why} />
  );
}
