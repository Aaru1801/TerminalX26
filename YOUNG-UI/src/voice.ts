import { useCallback, useEffect, useRef, useState } from "react";

/*
 * Voice input.
 * TODO(voiceOS): when we confirm how voiceOS hooks in, plug its speech-to-text in here
 * (same shape: start / stop / interim transcript / onFinal). The Web Speech API below is the
 * required fallback and must keep working for the demo.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRec = any;

export function usePushToTalk(onFinal: (text: string) => void) {
  const SR: AnyRec =
    typeof window !== "undefined"
      ? (window as AnyRec).SpeechRecognition || (window as AnyRec).webkitSpeechRecognition
      : null;
  const supported = !!SR;
  const recRef = useRef<AnyRec>(null);
  const latest = useRef("");
  const finalCb = useRef(onFinal);
  finalCb.current = onFinal;
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(() => {
    if (!SR || recRef.current) return;
    const rec = new SR();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    latest.current = "";
    setTranscript("");
    setError(null);
    rec.onresult = (e: AnyRec) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      latest.current = text.trim();
      setTranscript(latest.current);
    };
    rec.onerror = (e: AnyRec) => {
      if (e.error !== "no-speech" && e.error !== "aborted") setError(e.error);
    };
    rec.onend = () => {
      recRef.current = null;
      setListening(false);
      const text = latest.current.trim();
      if (text) finalCb.current(text);
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      recRef.current = null;
    }
  }, [SR]);

  const stop = useCallback(() => {
    recRef.current?.stop();
  }, []);

  useEffect(() => () => recRef.current?.abort?.(), []);

  return { supported, listening, transcript, error, start, stop };
}

/** Spoken replies (voiceOS voice reply can replace this; speechSynthesis is the fallback). */
export function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}
