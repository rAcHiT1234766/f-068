import { ArrowUp, Mic, Square } from "lucide-react";
import { Action } from "../../components/ui/Action.tsx";
import { engine } from "./voice.ts";
import type { OrderSession } from "../../hooks/useOrderSession.ts";
import type { VoiceControls } from "./useVoiceControls.tsx";

export function Composer({
  state,
  voice,
  send,
}: {
  state: Pick<OrderSession, "session" | "locked" | "fail" | "abort">;
  voice: Pick<VoiceControls, "dictation" | "voiced" | "compose" | "draft">;
  send: () => void;
}) {
  const { session, locked, fail, abort } = state;
  const { dictation, voiced, compose, draft } = voice;
  return (
    <div className="composer">
      <div className="query-field">
        <label htmlFor="composer">Message Genie</label>
        <textarea
          id="composer"
          aria-label="Message Genie"
          rows={1}
          placeholder="Dosa under ₹300"
          maxLength={1500}
          value={draft}
          onChange={(e) => {
            voiced.current = false;
            compose(e.target.value);
          }}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              send();
            }
          }}
        />
      </div>
      <div className="tools">
        {engine && (
          <Action
            aria-label={
              dictation.listening ? "Stop listening" : "Speak to Genie"
            }
            aria-pressed={dictation.listening}
            title={dictation.listening ? "Stop listening" : "Speak to Genie"}
            className={"icon" + (dictation.listening ? " listening" : "")}
            disabled={locked}
            reason={
              !session
                ? "Wait for your session to load. If it fails, choose Refresh."
                : undefined
            }
            onClick={() =>
              dictation.listening
                ? dictation.stop()
                : (fail(""), dictation.start(draft))
            }
          >
            <Mic size={20} aria-hidden />
          </Action>
        )}
        {abort.current ? (
          <button
            className="icon send"
            aria-label="Stop response"
            onClick={() => abort.current?.abort()}
          >
            <Square size={16} fill="currentColor" aria-hidden />
          </button>
        ) : (
          <Action
            aria-label="Send message"
            className="send primary"
            disabled={locked || !draft.trim()}
            reason={
              !session
                ? "Wait for Genie to connect."
                : !draft.trim()
                  ? "Type or dictate a message before sending."
                  : undefined
            }
            onClick={send}
          >
            <ArrowUp size={20} aria-hidden />
          </Action>
        )}
      </div>
    </div>
  );
}
