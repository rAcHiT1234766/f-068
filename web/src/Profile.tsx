import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  LogOut,
  Monitor,
  Moon,
  Star,
  Sun,
} from "lucide-react";
import { defaults, request } from "./api.ts";
import { Diet, Spice } from "./parts.tsx";
import { chooseTheme, savedTheme, type Theme } from "./theme.ts";
import type { Profile } from "../../app/validation.ts";

/** A worked example, drawn with the app's own parts. The dish and its
    facts are real catalogue data (D2114, Bengaluru, city estimate). */
export function Sample() {
  return (
    <figure className="sample">
      <figcaption id="sample-title" className="eyebrow">
        Example order
      </figcaption>
      <p className="sample-user">
        <span className="sr-only">You: </span>300 ke andar kuch teekha veg
        dikhao, moongfali nahi
      </p>
      <div className="sample-reply">
        <p className="who">Genie</p>
        <ul className="sample-checks" aria-label="Checked against your rules">
          {["Vegetarian", "No peanut", "Up to ₹300", "Spice 4+"].map((t) => (
            <li key={t}>
              <Check size={14} strokeWidth={3} aria-hidden />
              {t}
            </li>
          ))}
        </ul>
        <div className="sample-dish">
          <div>
            <p className="dish-name">
              <Diet type="veg" />
              <span>Mysore Masala Dosa (Regular)</span>
            </p>
            <p className="dish-place">Sweet Corner 85 · South Indian</p>
            <ul className="facts">
              <li>
                <Star
                  size={15}
                  aria-hidden
                  fill="currentColor"
                  className="star"
                />
                <span className="sr-only">Rated</span> 4.7
              </li>
              <li>
                <Clock3 size={15} aria-hidden /> 19 min
              </li>
              <li>
                <Spice level={4} />
              </li>
            </ul>
          </div>
          <p className="price">₹272</p>
        </div>
        <div className="sample-confirm">
          <p>₹272 ka yeh order place karun?</p>
          <span className="sample-button" aria-hidden>
            <Check size={16} strokeWidth={2.6} /> Confirm ₹272
          </span>
        </div>
      </div>
      <p className="sample-note">Nothing is placed until you press Confirm.</p>
    </figure>
  );
}

const themes = [
  ["system", "System", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
] as const;
/** Kept on this device and applied at once, unlike the saved profile. */
function Appearance() {
  const [theme, set] = useState<Theme>(savedTheme);
  return (
    <fieldset>
      <legend>Appearance</legend>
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
            <Icon size={18} aria-hidden />
            {label}
          </label>
        ))}
      </div>
      <small>Changes right away, on this device only.</small>
    </fieldset>
  );
}

export function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 40 40" aria-hidden>
        <rect width="40" height="40" rx="12" fill="currentColor" />
        <path
          fill="none"
          stroke="var(--on-brand)"
          strokeWidth="3.6"
          strokeLinecap="round"
          d="M10 18h20M19 11v14c0 6 8 6 9 1"
        />
        <path fill="var(--on-brand)" d="M23 14Q23 7 32 8Q31 15 23 14" />
      </svg>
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
  logout,
  titleId,
}: {
  current?: Profile;
  saved: (p: Profile) => void;
  logout?: () => void;
  titleId?: string;
}) {
  const [p, set] = useState(current ?? defaults);
  const [create, mode] = useState(!current);
  const [busy, loading] = useState(false);
  const [error, fail] = useState("");
  const hint = useId(),
    problem = useId();
  const Title = current ? "h2" : "h1";
  // Switching between sign-in and sign-up replaces the form above the
  // button, so focus (and the scroll position) moves to the new heading.
  const heading = useRef<HTMLHeadingElement>(null),
    switched = useRef(false);
  useEffect(() => {
    if (switched.current) heading.current?.focus();
  }, [create]);
  return (
    <form
      className={!current && create ? "account signup" : "account"}
      aria-describedby={error ? problem : undefined}
      onSubmit={async (e) => {
        e.preventDefault();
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
              : "Welcome back"}
        </Title>
        <p>
          {current
            ? "Genie applies these to every search, suggestion and order."
            : create
              ? "Takes a minute. Use a made-up address: orders are simulated."
              : "Sign in to see your cart and orders."}
        </p>
      </div>
      {!current && (
        <fieldset className="account-creds">
          <legend className="sr-only">Account</legend>
          <label className="field">
            <span className="label">Email</span>
            <input
              autoComplete="email"
              type="email"
              name="email"
              placeholder="you@example.com"
              required
            />
          </label>
          <label className="field">
            <span className="label">Password</span>
            <input
              type="password"
              name="password"
              minLength={create ? 10 : undefined}
              maxLength={200}
              aria-describedby={create ? hint : undefined}
              autoComplete={create ? "new-password" : "current-password"}
              required
            />
            {create && <small id={hint}>At least 10 characters.</small>}
          </label>
        </fieldset>
      )}
      {(current || create) && (
        <fieldset>
          <legend>
            {current ? "Delivery and diet" : "Your food preferences"}
          </legend>
          <div className="pair">
            <Select
              label="City"
              value={p.city}
              options={cities.map((c) => [c, c])}
              onChange={(v) =>
                set({ ...p, city: v as Profile["city"], lat: null, lng: null })
              }
            />
            <Select
              label="Diet"
              value={p.diet}
              options={Object.entries(dietNames)}
              onChange={(v) => set({ ...p, diet: v as Profile["diet"] })}
            />
          </div>
          <div className="pair">
            <label className="field">
              <span className="label">Address label</span>
              <input
                placeholder="Home (optional)"
                maxLength={150}
                value={p.address}
                onChange={(e) => set({ ...p, address: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Budget per order (₹)</span>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="100000"
                required
                value={p.budget || ""}
                onChange={(e) => set({ ...p, budget: Number(e.target.value) })}
              />
            </label>
          </div>
          {current && (
            <details className="coords">
              <summary>Delivery coordinates (optional)</summary>
              <div className="pair">
                {(["lat", "lng"] as const).map((k) => (
                  <label className="field" key={k}>
                    <span className="label">
                      {k === "lat" ? "Latitude" : "Longitude"}
                    </span>
                    <input
                      type="number"
                      step="any"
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
                  </label>
                ))}
              </div>
              <small>
                Without coordinates, delivery time uses the city average.
              </small>
            </details>
          )}
        </fieldset>
      )}
      {(current || create) && (
        <fieldset>
          <legend>Never show dishes containing</legend>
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
        <label className="check">
          <input
            type="checkbox"
            checked={p.personalization}
            onChange={(e) => set({ ...p, personalization: e.target.checked })}
          />
          <span>
            Suggest my usual dishes
            <small>
              Uses your delivered orders. Nothing is ordered for you.
            </small>
          </span>
        </label>
      )}
      {current && <Appearance />}
      {error && (
        <p role="alert" id={problem} className="alert">
          {error}
        </p>
      )}
      <div className="account-actions">
        <button disabled={busy} className="primary">
          {busy
            ? "Please wait…"
            : current
              ? "Save preferences"
              : create
                ? "Create account"
                : "Sign in"}
          {!busy && <ArrowRight size={18} aria-hidden />}
        </button>
        {current ? (
          <button type="button" className="quiet" onClick={logout}>
            <LogOut size={17} aria-hidden /> Sign out
          </button>
        ) : (
          <button
            type="button"
            className="switch"
            onClick={() => {
              switched.current = true;
              mode(!create);
              fail("");
            }}
          >
            {create ? "Already have an account? " : "New here? "}
            <span>{create ? "Sign in" : "Create an account"}</span>
          </button>
        )}
      </div>
    </form>
  );
}
