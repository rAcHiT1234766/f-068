import { useEffect, useRef, useState } from "react";
import type { Preview } from "./api.ts";

type Alternative = { transcript: string };
type Heard = { isFinal: boolean; 0: Alternative };
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    ((e: { resultIndex: number; results: ArrayLike<Heard> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type Engine = new () => Recognition;
const global = globalThis as unknown as {
  SpeechRecognition?: Engine;
  webkitSpeechRecognition?: Engine;
  speechSynthesis?: SpeechSynthesis;
};
/** Browser speech recognition, when available. Firefox has none, so typing stays the default. */
export const engine =
  global.SpeechRecognition ?? global.webkitSpeechRecognition;
export const canSpeak = Boolean(global.speechSynthesis);
/** A spoken approval never places an order: checkout needs the Confirm control or a typed reply. */
export const approval =
  /^\s*(yes|yeah|yep|yup|haan|han|ha|ok|okay|sure|confirm|place|go ahead|do it)\b/i;
const join = (before: string, heard: string) =>
  (before.trim() ? before.trimEnd() + " " : "") + heard.trim();

export function stopSpeaking() {
  if (canSpeak) speechSynthesis.cancel();
}
export function speak(text: string) {
  if (!canSpeak || !text.trim()) return;
  stopSpeaking();
  const utterance = new SpeechSynthesisUtterance(
    // "₹1,272," must read "1,272 rupees," without swallowing the trailing comma.
    text.replace(/₹\s?(\d+(?:,\d+)*)/g, "$1 rupees"),
  );
  utterance.lang = "en-IN";
  speechSynthesis.speak(utterance);
}
/** The quantities, total and time a user must hear before confirming. */
export function readBack(p: Preview) {
  return (
    p.items.map((i) => `${i.quantity} ${i.name}`).join(", ") +
    `. Total ₹${p.total}, about ${p.eta_minutes} minutes. Tap Confirm to place the order.`
  );
}
/**
 * Dictation writes into the composer only. Interim words appear as they are heard, and
 * sending stays a separate action the user takes after reading or editing the text.
 */
export function useDictation(
  write: (text: string) => void,
  report: (message: string) => void,
) {
  const [listening, setListening] = useState(false);
  const active = useRef<Recognition | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function start(before: string) {
    if (!engine || active.current) return;
    // Never transcribe Genie's own read-aloud.
    stopSpeaking();
    const r = new engine();
    r.lang = "en-IN";
    r.interimResults = true;
    r.continuous = false;
    let final = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const heard = e.results[i];
        if (heard.isFinal) final += heard[0].transcript;
        else interim += heard[0].transcript;
      }
      write(join(before, final + interim));
    };
    r.onerror = (e) =>
      report(
        e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "Microphone access is blocked. You can keep typing."
          : e.error === "no-speech"
            ? "I didn’t hear anything. Try again or type instead."
            : e.error === "aborted"
              ? ""
              : "Voice input stopped. You can keep typing.",
      );
    r.onend = () => {
      active.current = null;
      setListening(false);
    };
    active.current = r;
    setListening(true);
    try {
      r.start();
    } catch {
      active.current = null;
      setListening(false);
      report("Voice input could not start. You can keep typing.");
    }
  }
  return { listening, start, stop: () => active.current?.stop() };
}
