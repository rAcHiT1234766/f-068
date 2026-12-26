import { useEffect, useRef, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import type { Preview } from "../../../../shared/contracts.ts";
import { Action } from "../../components/ui/Action.tsx";
import { canSpeak, useNarration, readBack, useDictation } from "./voice.ts";
import type { OrderSession } from "../../hooks/useOrderSession.ts";

export function useVoiceControls(
  { loading, fail, error }: Pick<OrderSession, "loading" | "fail" | "error">,
  preview: Preview | undefined,
) {
  const [draft, compose] = useState("");
  // True while the composer holds dictated text the user has not typed over.
  const voiced = useRef(false);
  const {
    enabled,
    change: setSummary,
    playing,
    play,
    stop: stopSpeaking,
  } = useNarration();
  const pendingRead = useRef<string | undefined>(undefined);
  const dictation = useDictation(
    (text) => {
      voiced.current = true;
      compose(text);
    },
    (message) => message && fail(message),
    stopSpeaking,
  );
  function listen(id: string, text: string, label: string) {
    if (!canSpeak || !text.trim()) return null;
    const active = playing === id;
    return (
      <Action
        type="button"
        className="listen"
        aria-label={active ? "Stop reading " + label : "Listen to " + label}
        aria-pressed={active}
        disabled={loading || dictation.listening}
        reason={
          dictation.listening
            ? "Stop the microphone before playing a reply."
            : undefined
        }
        onClick={() => (active ? stopSpeaking() : play(id, text))}
      >
        {active ? (
          <Square size={15} fill="currentColor" aria-hidden />
        ) : (
          <Volume2 size={17} aria-hidden />
        )}
        {active ? "Stop" : "Listen"}
      </Action>
    );
  }
  // Speak only a newly requested review once it matches the refreshed cart.
  // Restoring the page, editing preferences and ordinary searches stay quiet.
  useEffect(() => {
    if (loading || !pendingRead.current) return;
    const requested = pendingRead.current;
    pendingRead.current = undefined;
    if (
      enabled &&
      preview?.expires_at === requested &&
      !error &&
      !dictation.listening &&
      !document.querySelector("dialog[open]")
    )
      play("review", readBack(preview));
  }, [preview, loading, enabled, error, dictation.listening, play]);
  useEffect(() => {
    if (!preview && playing === "review") stopSpeaking();
  }, [preview, playing, stopSpeaking]);
  function stopVoice() {
    stopSpeaking();
    dictation.stop();
  }
  return {
    draft,
    compose,
    voiced,
    dictation,
    enabled,
    setSummary,
    playing,
    listen,
    stopSpeaking,
    stopVoice,
    pendingRead,
  };
}
export type VoiceControls = ReturnType<typeof useVoiceControls>;
