import { useId, useState, type ComponentProps } from "react";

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

/** Show the first invalid field and keep its explanation in the page. */
export function useFieldError() {
  const id = useId();
  const inputId = (name: string) => id + "-" + name;
  const [issue, set] = useState<{ name: string; message: string }>();
  function validate(form: HTMLFormElement, fixes: Record<string, string>) {
    const inputs = Array.from(form.querySelectorAll("input"));
    const field = inputs.find((input) => !input.validity.valid);
    if (!field) {
      set(undefined);
      return true;
    }
    const details = field.closest("details");
    if (details) details.open = true;
    set({
      name: field.name,
      message: fixes[field.name] ?? field.validationMessage,
    });
    requestAnimationFrame(() => {
      field.focus({ preventScroll: true });
      (field.closest(".field") ?? field).scrollIntoView({ block: "nearest" });
    });
    return false;
  }
  return {
    validate,
    inputId,
    clear: () => set(undefined),
    field: (name: string, hint?: string) => ({
      name,
      id: inputId(name),
      "aria-invalid": issue?.name === name || undefined,
      "aria-describedby": issue?.name === name ? id : hint,
    }),
    message: (name: string) =>
      issue?.name === name && (
        <small className="field-error" role="alert" id={id}>
          {issue.message}
        </small>
      ),
  };
}
