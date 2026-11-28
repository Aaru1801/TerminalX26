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
};

const Ctor: (new () => Recognition) | undefined =
  typeof window !== 'undefined'
    ? ((window as unknown as Record<string, unknown>).SpeechRecognition as new () => Recognition) ??
      ((window as unknown as Record<string, unknown>).webkitSpeechRecognition as new () => Recognition)
    : undefined;

// ---- mic level, 0..1, read every frame by the sphere (no React state, no re-renders)
export const level = { current: 0 };
let meter: { stream: MediaStream; ctx: AudioContext; raf: number } | null = null;

function startLevel() {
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
  const done = useRef(onFinal);
  done.current = onFinal;

  const start = useCallback(() => {
    if (!Ctor || rec.current) return;
    const r = new Ctor();
    r.lang = 'en-US';
    r.interimResults = true;
    r.continuous = false;
    finalText.current = '';
    setHeard('');
    setError('');
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText.current += res[0].transcript;
        else interim += res[0].transcript;
      }
      setHeard((finalText.current + interim).trim());
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed') setError('Microphone access is blocked. Allow it in your browser, or type instead.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') setError(`Voice stopped: ${e.error}. Try again, or type instead.`);
    };
    r.onend = () => {
      rec.current = null;
      stopLevel();
      setListening(false);
      const text = finalText.current.trim();
      if (text) done.current(text);
    };
    rec.current = r;
    r.start();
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
