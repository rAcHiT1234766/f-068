import { useState, type RefObject } from "react";
import { X } from "lucide-react";
import type { Profile } from "../../../../shared/contracts.ts";
import type { SummarySetting } from "./Appearance.tsx";
import { Account } from "../auth/Account.tsx";
import { canSpeak } from "../chat/voice.ts";

export function PreferencesDialog({
  dialog,
  profile: p,
  summary,
  save,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  profile: Profile;
  summary: SummarySetting;
  save: (v: Profile) => void;
}) {
  const [prefsKey, resetPreferences] = useState(0);

  return (
    <dialog
      ref={dialog}
      className="preferences"
      aria-labelledby="prefs-title"
      onClose={() => resetPreferences((k) => k + 1)}
    >
      <button
        aria-label="Close preferences"
        className="dismiss"
        onClick={() => dialog.current?.close()}
      >
        <X size={20} aria-hidden />
      </button>
      <Account
        key={prefsKey}
        current={p}
        titleId="prefs-title"
        summary={canSpeak ? summary : undefined}
        saved={(v) => {
          dialog.current?.close();
          if (v === p) return;
          save(v);
        }}
      />
    </dialog>
  );
}
