// Voice in (Web Speech API, the fallback that always works) and voice out (speechSynthesis).
// voiceOS hook: anything that posts {type: 'conduit.say', text} to this window becomes a voice task.

import { useCallback, useEffect, useRef, useState } from 'react';

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onspeechstart: (() => void) | null;
};

// Phones let only one thing use the mic at a time. A second stream for the sphere's meter
// leaves the recogniser deaf, so on phones the sphere follows speech events instead.
const PHONE =
  typeof navigator !== 'undefined' &&
  (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

const VOICE_ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it for this site in your browser settings, or type instead.',
  'service-not-allowed': PHONE && /iPhone|iPad|Macintosh/.test(navigator.userAgent)
    ? 'Speech is off on this iPhone. Turn on Settings › Siri › "Siri & Dictation", or type instead.'
    : 'This browser blocked speech recognition. Try Chrome, or type instead.',
  'audio-capture': 'No microphone found. Check that nothing else is using it, or type instead.',
  network: 'Speech recognition needs an internet connection. Try again, or type instead.',
  'no-speech': "I didn't hear anything. Tap the mic and talk, or type instead.",
};

const Ctor: (new () => Recognition) | undefined =
  typeof window !== 'undefined'
    ? ((window as unknown as Record<string, unknown>).SpeechRecognition as new () => Recognition) ??
      ((window as unknown as Record<string, unknown>).webkitSpeechRecognition as new () => Recognition)
    : undefined;

// ---- mic level, 0..1, read every frame by the sphere (no React state, no re-renders)
export const level = { current: 0 };
let meter: { stream: MediaStream; ctx: AudioContext; raf: number } | null = null;
let fake: { raf: number; bump: number } | null = null;

/** Phones: a speech event just happened, so make the sphere jump. */
function nudgeLevel() {
  if (fake) fake.bump = 0.75;
}

function startLevel() {
  if (PHONE) {
    if (fake) return;
    fake = { raf: 0, bump: 0 };
    const tick = () => {
      if (!fake) return;
      fake.bump *= 0.93;
      const idle = 0.08 + 0.05 * Math.sin(performance.now() / 200);
      level.current += (Math.max(fake.bump, idle) - level.current) * 0.25;
      fake.raf = requestAnimationFrame(tick);
    };
    fake.raf = requestAnimationFrame(tick);
    return;
  }
  if (meter || !navigator.mediaDevices?.getUserMedia) return;
  navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((stream) => {
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += ((buf[i] - 128) / 128) ** 2;
        const rms = Math.min(1, Math.sqrt(sum / buf.length) * 4);
        level.current += (rms - level.current) * 0.3;
        if (meter) meter.raf = requestAnimationFrame(tick);
      };
      meter = { stream, ctx, raf: requestAnimationFrame(tick) };
    })
    .catch(() => {
      /* the recogniser reports permission problems */
    });
}

function stopLevel() {
  if (fake) {
    cancelAnimationFrame(fake.raf);
    fake = null;
    level.current = 0;
  }
  if (!meter) return;
  cancelAnimationFrame(meter.raf);
  meter.stream.getTracks().forEach((t) => t.stop());
  meter.ctx.close();
  meter = null;
  level.current = 0;
}

export function useListen(onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [error, setError] = useState('');
  const rec = useRef<Recognition | null>(null);
  const finalText = useRef('');
  const latest = useRef('');
  const failed = useRef(false);
  const done = useRef(onFinal);
  done.current = onFinal;

  const start = useCallback(() => {
    if (!Ctor || rec.current) return;
    const r = new Ctor();
    r.lang = /^en\b/i.test(navigator.language) ? navigator.language : 'en-US';
    r.interimResults = true;
    r.continuous = false;
    finalText.current = '';
    latest.current = '';
    failed.current = false;
    setHeard('');
    setError('');
    r.onspeechstart = nudgeLevel;
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText.current += res[0].transcript;
        else interim += res[0].transcript;
      }
      latest.current = (finalText.current + interim).trim();
      setHeard(latest.current);
      nudgeLevel();
    };
    r.onerror = (e) => {
      if (e.error === 'aborted') return;
      failed.current = true;
      setError(VOICE_ERRORS[e.error] ?? `Voice stopped (${e.error}). Try again, or type instead.`);
    };
    r.onend = () => {
      rec.current = null;
      stopLevel();
      setListening(false);
      // iPhones often end without marking the words final, so fall back to the last thing heard.
      const text = finalText.current.trim() || latest.current;
      if (text) done.current(text);
      else if (!failed.current) setError(VOICE_ERRORS['no-speech']);
    };
    rec.current = r;
    try {
      r.start();
    } catch {
      rec.current = null;
      setError('Voice could not start. Try again, or type instead.');
      return;
    }
    setListening(true);
    startLevel();
  }, []);

  const stop = useCallback(() => rec.current?.stop(), []);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data && e.data.type === 'conduit.say' && typeof e.data.text === 'string') done.current(e.data.text);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  return { supported: !!Ctor, listening, heard, error, start, stop, clear: () => setHeard('') };
}

export function say(text: string) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.03;
  window.speechSynthesis.speak(u);
}
