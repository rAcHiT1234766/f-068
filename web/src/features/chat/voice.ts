import { useCallback, useEffect, useRef, useState } from "react";
import type { Preview } from "../../../../shared/contracts.ts";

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
export const canSpeak =
  Boolean(global.speechSynthesis) &&
  typeof SpeechSynthesisUtterance !== "undefined";
/** A spoken approval never places an order: checkout needs the Confirm control or a typed reply. */
export const approval =
  /^\s*(yes|yeah|yep|yup|haan|han|ha|ok|okay|sure|confirm|place|go ahead|do it)\b/i;
const join = (before: string, heard: string) =>
  (before.trim() ? before.trimEnd() + " " : "") + heard.trim();

// The former all-replies toggle does not opt anyone into automatic checkout audio.
const summaryKey = "twiggy-read-order-summary";
export function useNarration() {
  const [enabled, setEnabled] = useState(() => {
    try {
      return canSpeak && localStorage.getItem(summaryKey) === "1";
    } catch {
      return false;
    }
  });
  const [playing, setPlaying] = useState("");
  const active = useRef<SpeechSynthesisUtterance | null>(null);
  const stop = useCallback(() => {
    if (!active.current) return;
    active.current = null;
    setPlaying("");
    speechSynthesis.cancel();
  }, []);
  useEffect(() => stop, [stop]);

  function change(on: boolean) {
    setEnabled(on);
    if (!on) stop();
    try {
      localStorage.setItem(summaryKey, on ? "1" : "0");
    } catch {
      /* Keep the choice for this session if storage is unavailable. */
    }
  }
  const play = useCallback(
    (id: string, text: string) => {
      if (!canSpeak || !text.trim()) return;
      stop();
      const utterance = new SpeechSynthesisUtterance(
        text
          .replace(
            /₹\s?(\d+(?:,\d+)*)/g,
            (_, amount: string) =>
              amount.replaceAll(",", "") +
              (amount === "1" ? " rupee" : " rupees"),
          )
          .replace(/\b(\d+) min\b/g, "$1 minutes"),
      );
      utterance.lang = /[ऀ-ॿ]/.test(text) ? "hi-IN" : "en-IN";
      const finished = () => {
        // A cancelled utterance can finish after its replacement started.
        if (active.current !== utterance) return;
        active.current = null;
        setPlaying("");
      };
      utterance.onend = utterance.onerror = finished;
      active.current = utterance;
      setPlaying(id);
      try {
        speechSynthesis.speak(utterance);
      } catch {
        finished();
      }
    },
    [stop],
  );
  return { enabled, change, playing, play, stop };
}

/** Announce the next available action, including the two-stage checkout. */
export function readBack(p: Preview) {
  return (
    p.items.map((i) => `${i.quantity} ${i.name}`).join(", ") +
    `. Total ₹${p.total}, about ${p.eta_minutes} minutes. ` +
    (p.total > 2000 && p.stage === 1
      ? "Tap Continue for final confirmation."
      : "Tap Confirm to place the order.")
  );
}
/**
 * Dictation writes into the composer only. Interim words appear as they are heard, and
 * sending stays a separate action the user takes after reading or editing the text.
 */
export function useDictation(
  write: (text: string) => void,
  report: (message: string) => void,
  stopSpeaking: () => void,
) {
  const [listening, setListening] = useState(false);
  const active = useRef<Recognition | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function start(before: string) {
    if (!engine || active.current) return;
    // Never transcribe Genie's own read-aloud.
    stopSpeaking();
    const r = new engine();
    r.lang = /[ऀ-ॿ]/.test(before) ? "hi-IN" : "en-IN";
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      if (active.current !== r) return;
      // The browser supplies the entire transcript again when it corrects
      // an interim phrase. Keep word boundaries without repeating a segment.
      const transcript = Array.from(e.results, (part) =>
        part[0].transcript.trim(),
      )
        .filter(Boolean)
        .join(" ")
        .replace(/\s+([,.!?।])/g, "$1");
      write(join(before, transcript));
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
