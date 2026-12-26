import { useState, useId } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { type Theme, savedTheme, chooseTheme } from "../../lib/theme.ts";

const themes = [
  ["system", "System", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
] as const;
export type SummarySetting = {
  enabled: boolean;
  change: (on: boolean) => void;
};
/** Device preferences take effect immediately. */
export function Appearance({ summary }: { summary?: SummarySetting }) {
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
