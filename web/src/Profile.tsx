import { useState } from "react";
import { Check, MapPin, Leaf, ArrowRight, LogOut } from "lucide-react";
import { defaults, request } from "./api.ts";
import type { Profile } from "../../app/validation.ts";

export function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 40 40" aria-hidden>
        <rect width="40" height="40" rx="13" fill="currentColor" />
        <path
          fill="none"
          stroke="white"
          strokeWidth="3.6"
          strokeLinecap="round"
          d="M10 18h20M19 11v14c0 6 8 6 9 1"
        />
        <path fill="white" d="M23 14Q23 7 32 8Q31 15 23 14" />
      </svg>
      twiggy
    </div>
  );
}
export function Account({
  current,
  saved,
  logout,
}: {
  current?: Profile;
  saved: (p: Profile) => void;
  logout?: () => void;
}) {
  const [p, set] = useState(current ?? defaults);
  const [create, mode] = useState(!current);
  const [busy, loading] = useState(false);
  const [error, fail] = useState("");
  return (
    <form
      className="account"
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
      {!current && <Logo />}
      <h1>
        {current
          ? "Your preferences"
          : create
            ? "What do you like?"
            : "Welcome back"}
      </h1>
      {!current && (
        <>
          <p>
            {create
              ? "Create an account for simulated orders. Use a sample address."
              : "Sign in to see your cart and orders."}
          </p>
          <label>
            Email
            <input
              autoComplete="email"
              type="email"
              name="email"
              placeholder="you@example.com"
              required
            />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              minLength={10}
              maxLength={200}
              placeholder="10 characters or more"
              autoComplete={create ? "new-password" : "current-password"}
              required
            />
          </label>
        </>
      )}
      {(current || create) && (
        <>
          <div className="pair">
            <label>
              <MapPin size={15} /> City
              <select
                value={p.city}
                onChange={(e) =>
                  set({
                    ...p,
                    city: e.target.value as Profile["city"],
                    lat: null,
                    lng: null,
                  })
                }
              >
                {[
                  "Bengaluru",
                  "Mumbai",
                  "Delhi",
                  "Chennai",
                  "Hyderabad",
                  "Pune",
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              <Leaf size={15} /> Diet
              <select
                value={p.diet}
                onChange={(e) =>
                  set({ ...p, diet: e.target.value as Profile["diet"] })
                }
              >
                {Object.entries({
                  veg: "Vegetarian",
                  nonveg: "Non-veg",
                  eggetarian: "Eggetarian",
                  jain: "Jain",
                }).map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="pair">
            <label>
              Address label
              <input
                placeholder="Home (optional)"
                maxLength={150}
                value={p.address}
                onChange={(e) => set({ ...p, address: e.target.value })}
              />
            </label>
            <label>
              Budget (₹)
              <input
                type="number"
                min="1"
                max="100000"
                required
                value={p.budget || ""}
                onChange={(e) => set({ ...p, budget: Number(e.target.value) })}
              />
            </label>
          </div>
          {current && (
            <details>
              <summary>Delivery coordinates (optional)</summary>
              <div className="pair">
                {(["lat", "lng"] as const).map((k) => (
                  <label key={k}>
                    {k === "lat" ? "Latitude" : "Longitude"}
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
            </details>
          )}
          <fieldset>
            <legend>Exclude allergens</legend>
            <div className="allergens">
              {(
                [
                  "peanut",
                  "tree_nut",
                  "gluten",
                  "dairy",
                  "egg",
                  "soy",
                  "shellfish",
                ] as const
              ).map((a) => (
                <button
                  type="button"
                  key={a}
                  aria-pressed={p.allergens.includes(a)}
                  onClick={() =>
                    set({
                      ...p,
                      allergens: p.allergens.includes(a)
                        ? p.allergens.filter((t) => t !== a)
                        : [...p.allergens, a],
                    })
                  }
                >
                  {p.allergens.includes(a) && <Check size={13} />}
                  {a.replace("_", " ")}
                </button>
              ))}
            </div>
          </fieldset>
          <small>
            Menu listings can’t rule out cross-contact. Without coordinates, ETA
            uses the city average.
          </small>
          {current && (
            <label>
              <input
                type="checkbox"
                checked={p.personalization}
                onChange={(e) =>
                  set({ ...p, personalization: e.target.checked })
                }
              />{" "}
              Use delivered orders for recommendations
            </label>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="primary">
        {busy
          ? "Please wait…"
          : current
            ? "Save preferences"
            : create
              ? "Create account"
              : "Sign in"}
        <ArrowRight size={18} />
      </button>
      {current ? (
        <button type="button" onClick={logout}>
          <LogOut size={16} /> Sign out
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            mode(!create);
            fail("");
          }}
        >
          {create ? "Already have an account? Sign in" : "Create an account"}
        </button>
      )}
    </form>
  );
}
