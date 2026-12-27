import { useEffect, useRef, useState, useId } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import type { Profile } from "../../../../shared/contracts.ts";
import { defaults, request } from "../../lib/api.ts";
import { Action } from "../../components/ui/Action.tsx";
import { useFieldError } from "../../hooks/useFieldError.tsx";
import { type SummarySetting, Appearance } from "../preferences/Appearance.tsx";
import { ProfileFields } from "../preferences/ProfileFields.tsx";

export function Account({
  current,
  saved,
  titleId,
  summary,
}: {
  current?: Profile;
  saved: (p: Profile) => void;
  titleId?: string;
  summary?: SummarySetting;
}) {
  const [p, set] = useState(current ?? defaults);
  const [create, mode] = useState(false);
  const [visible, showPassword] = useState(false);
  const errors = useFieldError();
  const passwordId = errors.inputId("password");
  const [busy, loading] = useState(false);
  const [error, fail] = useState("");
  const hint = useId(),
    problem = useId();
  const Title = current ? "h2" : "h1";
  // On a form switch, move focus to the first visible heading or field.
  const heading = useRef<HTMLHeadingElement>(null),
    email = useRef<HTMLInputElement>(null),
    switched = useRef(false);
  useEffect(() => {
    if (switched.current) (create ? heading : email).current?.focus();
  }, [create]);
  const switchAccount = (
    <Action
      type="button"
      className="switch"
      disabled={busy}
      reason="Wait for the account request to finish before switching forms."
      onClick={() => {
        switched.current = true;
        errors.clear();
        showPassword(false);
        mode(!create);
        fail("");
      }}
    >
      {create ? "Already have an account? " : "New here? "}
      <span>{create ? "Sign in" : "Create an account"}</span>
    </Action>
  );
  return (
    <form
      className={!current && create ? "account signup" : "account"}
      aria-describedby={error ? problem : undefined}
      noValidate
      onInput={() => {
        errors.clear();
        fail("");
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          !errors.validate(e.currentTarget, {
            email: "Enter a complete email address, such as name@example.com.",
            password: "Enter a password with at least 10 characters.",
            budget: "Enter a whole amount between ₹1 and ₹1,00,000.",
            lat:
              p.lat === null
                ? "Enter latitude too, or clear longitude to use the city estimate."
                : "Enter a latitude from −90 to 90.",
            lng:
              p.lng === null
                ? "Enter longitude too, or clear latitude to use the city estimate."
                : "Enter a longitude from −180 to 180.",
          })
        )
          return;
        // A device-only change should preserve the conversation and active review.
        if (current && JSON.stringify(p) === JSON.stringify(current)) {
          saved(current);
          return;
        }
        const form = new FormData(e.currentTarget);
        const credentials = {
          email: form.get("email"),
          password: form.get("password"),
        };
        loading(true);
        fail("");
        try {
          if (current) await request("profile", p, "PUT");
          else if (create)
            await request("auth/signup", { ...credentials, profile: p });
          else await request("auth/login", credentials);
          saved(await request("profile"));
        } catch (e) {
          fail((e as Error).message);
        } finally {
          loading(false);
        }
      }}
    >
      <div className="account-head">
        <Title id={titleId} ref={heading} tabIndex={current ? undefined : -1}>
          {current
            ? "Your preferences"
            : create
              ? "Create your account"
              : "Sign in to Twiggy"}
        </Title>
        {!current && create && switchAccount}
      </div>
      <div className="account-fields">
        {!current && (
          <fieldset className="account-creds">
            <legend className="sr-only">Account</legend>
            <div className="field">
              <label htmlFor={errors.inputId("email")} className="label">
                Email
              </label>
              <div className="credential">
                {!create && <Mail size={18} aria-hidden />}
                <input
                  ref={email}
                  autoComplete="username"
                  type="email"
                  {...errors.field("email")}
                  maxLength={254}
                  required
                />
              </div>
              {errors.message("email")}
            </div>
            <div className="field">
              <label className="label" htmlFor={passwordId}>
                Password
              </label>
              <div className="credential password-field">
                {!create && <LockKeyhole size={18} aria-hidden />}
                <input
                  key={create ? "new" : "current"}
                  type={visible ? "text" : "password"}
                  {...errors.field("password", create ? hint : undefined)}
                  minLength={10}
                  maxLength={200}
                  autoComplete={create ? "new-password" : "current-password"}
                  required
                />
                <button
                  type="button"
                  aria-label={visible ? "Hide password" : "Show password"}
                  aria-controls={passwordId}
                  onClick={() => showPassword(!visible)}
                >
                  {visible ? (
                    <EyeOff size={19} aria-hidden />
                  ) : (
                    <Eye size={19} aria-hidden />
                  )}
                </button>
              </div>
              {errors.message("password") ||
                (create && <small id={hint}>At least 10 characters.</small>)}
            </div>
          </fieldset>
        )}
        {(current || create) && (
          <ProfileFields
            profile={p}
            set={set}
            editing={!!current}
            errors={errors}
          />
        )}
        {current && <Appearance summary={summary} />}
      </div>
      <div className="account-actions">
        {error && (
          <p role="alert" id={problem} className="alert">
            {error}
          </p>
        )}
        {current && (
          <button
            type="button"
            className="text jump-appearance"
            onClick={(e) => {
              const theme =
                e.currentTarget.form?.querySelector<HTMLInputElement>(
                  'input[name="theme"]:checked',
                );
              theme?.focus({ preventScroll: true });
              theme?.closest("fieldset")?.scrollIntoView({ block: "nearest" });
            }}
          >
            Appearance
          </button>
        )}
        <Action
          disabled={busy}
          reason="Wait for the account request to finish."
          className="primary"
        >
          {busy
            ? "Please wait…"
            : current
              ? "Save preferences"
              : create
                ? "Create account"
                : "Sign in"}
          {!current && !busy && <ArrowRight size={19} aria-hidden />}
        </Action>
        {!current && !create && switchAccount}
      </div>
    </form>
  );
}
