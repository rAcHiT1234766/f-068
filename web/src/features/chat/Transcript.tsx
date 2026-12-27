import { ChevronDown } from "lucide-react";
import type { Message } from "../../../../shared/contracts.ts";
import { money } from "../../lib/format.ts";
import { Steps } from "./Steps.tsx";
import { spokenReply, lang } from "./messages.ts";
import type { VoiceControls } from "./useVoiceControls.tsx";

export function Transcript({
  messages,
  voice,
}: {
  messages: Message[];
  voice: Pick<VoiceControls, "listen" | "playing" | "stopSpeaking">;
}) {
  const { listen, playing, stopSpeaking } = voice;
  if (!messages.length) return null;
  return (
    <details
      className="transcript"
      onToggle={(e) => {
        if (!e.currentTarget.open && playing.startsWith("history-"))
          stopSpeaking();
      }}
    >
      <summary>
        Conversation history <ChevronDown size={16} aria-hidden />
      </summary>
      {messages.map((m, k) => (
        <div className={"msg " + m.role} key={k}>
          <div className="reply-controls">
            <strong>{m.role === "user" ? "You" : "Genie"}</strong>
            {m.role === "assistant" &&
              listen(
                "history-" + k,
                spokenReply(m),
                "Genie’s reply " + Math.ceil((k + 1) / 2),
              )}
          </div>
          <p lang={lang(m.text)}>{m.text}</p>
          {m.items?.map((i) => (
            <p key={i.dish_id}>
              {i.name} · {i.restaurant.name} · {money(i.line_total)}
            </p>
          ))}
          {m.trace && <Steps trace={m.trace} />}
        </div>
      ))}
    </details>
  );
}
