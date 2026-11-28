// Browser speech: recognition for push-to-talk, synthesis for spoken results.
// Recognition is not available everywhere (notably some installed iPhone web apps), so every
// caller must cope with `speechRecognitionSupported() === false` and with runtime errors.

interface SRAlternative {
  transcript: string;
}
interface SRResult {
  isFinal: boolean;
  [index: number]: SRAlternative;
}
interface SREvent {
  results: { length: number; [index: number]: SRResult };
}
interface SRErrorEvent {
  error: string;
}
interface SRLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: SRErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SRCtor = new () => SRLike;

function recognitionCtor(): SRCtor | null {
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const speechRecognitionSupported = (): boolean => recognitionCtor() !== null;

export function isIosStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = nav.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  return ios && standalone;
}

const ERRORS: Record<string, string> = {
  "not-allowed":
    "Microphone access was denied. Allow the microphone for this site in your browser settings, or type the task.",
  "service-not-allowed":
    "Speech recognition is blocked on this device. Type the task, or use the dictation mic on your keyboard.",
  "audio-capture": "No microphone was found.",
  network: "The speech service could not be reached. Type the task instead.",
  "no-speech": "I didn't hear anything. Hold the button and speak.",
  "language-not-supported": "This language isn't supported for speech recognition here.",
};

export const UNSUPPORTED_MESSAGE =
  "Voice input isn't supported in this browser. Type the task, or use the dictation mic on your keyboard.";

export interface RecognizerHandlers {
  /** Live transcript: what is settled so far, and what is still being guessed. */
  onText(finalText: string, interim: string): void;
  /** Recognition stopped. `text` is empty when it ended because of an error. */
  onEnd(text: string): void;
  onError(message: string): void;
}

export class Recognizer {
  private rec: SRLike | null = null;
  private latest = "";
  private failed = false;
  private readonly handlers: RecognizerHandlers;

  constructor(handlers: RecognizerHandlers) {
    this.handlers = handlers;
  }

  get active(): boolean {
    return this.rec !== null;
  }

  start(): boolean {
    if (this.rec) return true;
    const Ctor = recognitionCtor();
    if (!Ctor) {
      this.handlers.onError(UNSUPPORTED_MESSAGE);
      return false;
    }
    const rec = new Ctor();
    rec.lang = navigator.language || "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    this.latest = "";
    this.failed = false;
    rec.onresult = (e) => {
      let settled = "";
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        const piece = r[0]?.transcript ?? "";
        if (r.isFinal) settled += piece;
        else interim += piece;
      }
      settled = settled.replace(/\s+/g, " ").trim();
      interim = interim.replace(/\s+/g, " ").trim();
      this.latest = `${settled} ${interim}`.trim();
      this.handlers.onText(settled, interim);
    };
    rec.onerror = (e) => {
      if (e.error === "aborted") return;
      this.failed = e.error !== "no-speech";
      this.handlers.onError(ERRORS[e.error] ?? `Speech recognition failed (${e.error}).`);
    };
    rec.onend = () => {
      if (this.rec === rec) this.rec = null;
      this.handlers.onEnd(this.failed ? "" : this.latest);
    };
    try {
      rec.start();
    } catch {
      this.handlers.onError("Could not start the microphone. Try again, or type the task.");
      return false;
    }
    this.rec = rec;
    return true;
  }

  stop(): void {
    try {
      this.rec?.stop();
    } catch {
      /* already stopped */
    }
  }

  abort(): void {
    const rec = this.rec;
    this.rec = null;
    if (!rec) return;
    rec.onend = null;
    rec.onresult = null;
    try {
      rec.abort();
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------- spoken results

let unlocked = false;

export const speechSynthesisSupported = (): boolean =>
  typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

/** Phones only allow speech after a tap. Call this from the first user gesture. */
export function unlockSpeech(): void {
  if (unlocked || !speechSynthesisSupported()) return;
  try {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    window.speechSynthesis.speak(u);
    unlocked = true;
  } catch {
    /* stays locked; the toggle still works after the next tap */
  }
}

export function speak(text: string): void {
  if (!speechSynthesisSupported() || !text.trim()) return;
  try {
    const u = new SpeechSynthesisUtterance(text.slice(0, 600));
    u.rate = 1.02;
    window.speechSynthesis.speak(u);
  } catch {
    /* ignore */
  }
}

export function stopSpeaking(): void {
  try {
    if (speechSynthesisSupported()) window.speechSynthesis.cancel();
  } catch {
    /* ignore */
  }
}
