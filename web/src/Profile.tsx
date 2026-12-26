import { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Monitor,
  Moon,
  Sun,
} from "lucide-react";
import { defaults, request } from "./api.ts";
import { Action, useFieldError } from "./controls.tsx";
import { chooseTheme, savedTheme, type Theme } from "./theme.ts";
import type { Profile } from "../../app/validation.ts";

const themes = [
  ["system", "System", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
] as const;
type SummarySetting = { enabled: boolean; change: (on: boolean) => void };
/** Device preferences take effect immediately. */
function Appearance({ summary }: { summary?: SummarySetting }) {
  const [theme, set] = useState<Theme>(savedTheme);
  const summaryHint = useId();
  return (
    <fieldset>
      <legend>Appearance and accessibility</legend>
      <div className="segments">
        {themes.map(([value, label, Icon]) => (
          <label key={value} className="segment">
            <input
              type="radio"
              name="theme"
              value={value}
              checked={theme === value}
              onChange={() => {
                set(value);
                chooseTheme(value);
              }}
            />
            {theme === value ? (
              <Check size={18} strokeWidth={2.7} aria-hidden />
            ) : (
              <Icon size={18} aria-hidden />
            )}
            {label}
          </label>
        ))}
      </div>
      <small>
        Display and voice settings apply immediately on this device.
      </small>
      {summary && (
        <label className="check">
          <input
            type="checkbox"
            aria-label="Read order summaries aloud"
            aria-describedby={summaryHint}
            checked={summary.enabled}
            onChange={(e) => summary.change(e.target.checked)}
          />
          <span>
            Read order summaries aloud
            <small id={summaryHint}>
              Hear the total and delivery time before you confirm.
            </small>
          </span>
        </label>
      )}
    </fieldset>
  );
}

export function Bowl() {
  return (
    <svg className="bowl" viewBox="0 0 46 42" aria-hidden>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="2.9"
        strokeLinecap="round"
      >
        <path d="M14 14c-5-5 5-6 0-10M23 14c-5-5 5-7 0-12M32 14c-5-5 5-6 0-10" />
        <path d="M3 19h40M15 39h16" />
      </g>
      <path fill="currentColor" d="M4 20h38c-1 9-8 17-19 17S5 29 4 20Z" />
      <path
        d="M15 25q8 10 16 0"
        fill="none"
        stroke="var(--bg)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function Logo() {
  return (
    <div className="logo">
      <Bowl />
      <span>twiggy</span>
    </div>
  );
}
const cities = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Chennai",
  "Hyderabad",
  "Pune",
] as const;
const dietNames = {
  veg: "Vegetarian",
  nonveg: "Non-vegetarian",
  eggetarian: "Eggetarian",
  jain: "Jain",
} as const;
const allergens = [
  "peanut",
  "tree_nut",
  "gluten",
  "dairy",
  "egg",
  "soy",
  "shellfish",
] as const;
function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <span className="select">
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
        <ChevronDown size={18} aria-hidden />
      </span>
    </label>
  );
}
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
  const cityField = (
    <Select
      label="City"
      value={p.city}
      options={cities.map((c) => [c, c])}
      onChange={(v) =>
        set({ ...p, city: v as Profile["city"], lat: null, lng: null })
      }
    />
  );
  const dietField = (
    <Select
      label="Diet"
      value={p.diet}
      options={Object.entries(dietNames)}
      onChange={(v) => set({ ...p, diet: v as Profile["diet"] })}
    />
  );
  const addressField = (
    <label className="field">
      <span className="label">Address label</span>
      <input
        placeholder="Home (optional)"
        maxLength={150}
        value={p.address}
        onChange={(e) => set({ ...p, address: e.target.value })}
      />
    </label>
  );
  const budgetField = (
    <div className="field">
      <label htmlFor={errors.inputId("budget")} className="label">
        Budget per order (₹)
      </label>
      <input
        type="number"
        {...errors.field("budget")}
        inputMode="numeric"
        min="1"
        max="100000"
        required
        value={p.budget || ""}
        onChange={(e) => set({ ...p, budget: Number(e.target.value) })}
      />
      {errors.message("budget")}
    </div>
  );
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
              <input
                ref={email}
                autoComplete="username"
                type="email"
                {...errors.field("email")}
                maxLength={254}
                required
              />
              {errors.message("email")}
            </div>
            <div className="field">
              <label className="label" htmlFor={passwordId}>
                Password
              </label>
              <div className="password-field">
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
          <fieldset>
            <legend>{current ? "Delivery" : "Your food preferences"}</legend>
            <div className="pair">
              {cityField}
              {current ? addressField : dietField}
            </div>
            {!current && (
              <div className="pair">
                {addressField}
                {budgetField}
              </div>
            )}
            {current && (
              <details className="coords">
                <summary>Delivery coordinates (optional)</summary>
                <div className="pair">
                  {(["lat", "lng"] as const).map((k) => (
                    <div className="field" key={k}>
                      <label htmlFor={errors.inputId(k)} className="label">
                        {k === "lat" ? "Latitude" : "Longitude"}
                      </label>
                      <input
                        type="number"
                        step="any"
                        {...errors.field(k)}
                        min={k === "lat" ? -90 : -180}
                        max={k === "lat" ? 90 : 180}
                        required={p[k === "lat" ? "lng" : "lat"] !== null}
                        value={p[k] ?? ""}
                        onChange={(e) =>
                          set({
                            ...p,
                            [k]:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          })
                        }
                      />
                      {errors.message(k)}
                    </div>
                  ))}
                </div>
                <small>Leave both blank for the city estimate.</small>
              </details>
            )}
          </fieldset>
        )}
        {current && (
          <fieldset>
            <legend>Food preferences</legend>
            <div className="pair">
              {dietField}
              {budgetField}
            </div>
          </fieldset>
        )}
        {(current || create) && (
          <fieldset>
            <legend>
              {current ? "Allergen exclusions" : "Never show dishes containing"}
            </legend>
            <div className="chips">
              {allergens.map((a) => {
                const on = p.allergens.includes(a);
                return (
                  <button
                    type="button"
                    key={a}
                    aria-pressed={on}
                    onClick={() =>
                      set({
                        ...p,
                        allergens: on
                          ? p.allergens.filter((t) => t !== a)
                          : [...p.allergens, a],
                      })
                    }
                  >
                    {on && <Check size={15} strokeWidth={2.6} aria-hidden />}
                    {a.replace("_", " ")}
                  </button>
                );
              })}
            </div>
            <small>
              Menus list allergens but can’t rule out cross-contact in the
              kitchen.
            </small>
          </fieldset>
        )}
        {current && (
          <fieldset>
            <legend>Personalization</legend>
            <label className="check">
              <input
                type="checkbox"
                checked={p.personalization}
                onChange={(e) =>
                  set({ ...p, personalization: e.target.checked })
                }
              />
              <span>
                Suggest my usual dishes
                <small>
                  Use delivered orders to suggest familiar dishes, cuisines and
                  meals to reorder.
                </small>
              </span>
            </label>
          </fieldset>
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
        </Action>
        {!current && !create && switchAccount}
      </div>
    </form>
  );
}
