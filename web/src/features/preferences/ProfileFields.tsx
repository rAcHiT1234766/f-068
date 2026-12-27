import { Check, ChevronDown } from "lucide-react";
import type { Profile } from "../../../../shared/contracts.ts";
import type { useFieldError } from "../../hooks/useFieldError.tsx";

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

// Sign-up and the preferences dialog edit the same fields with different layouts.
export function ProfileFields({
  profile: p,
  set,
  editing,
  errors,
}: {
  profile: Profile;
  set: (value: Profile) => void;
  editing: boolean;
  errors: ReturnType<typeof useFieldError>;
}) {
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

  return (
    <>
      <fieldset>
        <legend>{editing ? "Delivery" : "Your food preferences"}</legend>
        <div className="pair">
          {cityField}
          {editing ? addressField : dietField}
        </div>
        {!editing && (
          <div className="pair">
            {addressField}
            {budgetField}
          </div>
        )}
        {editing && (
          <details className="coords">
            <summary>
              Delivery coordinates (optional){" "}
              <ChevronDown size={16} aria-hidden />
            </summary>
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
                          e.target.value === "" ? null : Number(e.target.value),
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
      {editing && (
        <fieldset>
          <legend>Food preferences</legend>
          <div className="pair">
            {dietField}
            {budgetField}
          </div>
        </fieldset>
      )}
      <fieldset>
        <legend>
          {editing ? "Allergen exclusions" : "Never show dishes containing"}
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
          Menus list allergens but can’t rule out cross-contact in the kitchen.
        </small>
      </fieldset>
      {editing && (
        <fieldset>
          <legend>Personalization</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={p.personalization}
              onChange={(e) => set({ ...p, personalization: e.target.checked })}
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
    </>
  );
}
