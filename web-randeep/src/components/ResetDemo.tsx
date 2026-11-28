import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';

/** Clears every task and frees every machine. Takes two taps, so a stray tap mid-demo does nothing. */
export function ResetDemo({ onReset, disabled }: { onReset: () => Promise<void>; disabled?: boolean }) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'busy' | 'done' | 'failed'>('idle');

  useEffect(() => {
    if (step !== 'confirm' && step !== 'done' && step !== 'failed') return;
    const t = window.setTimeout(() => setStep('idle'), step === 'confirm' ? 4000 : 2500);
    return () => window.clearTimeout(t);
  }, [step]);

  const click = async () => {
    if (step !== 'confirm') return setStep('confirm');
    setStep('busy');
    try {
      await onReset();
      setStep('done');
    } catch {
      setStep('failed');
    }
  };

  const words = {
    idle: 'Reset demo',
    confirm: 'Tap again to clear all tasks',
    busy: 'Resetting…',
    done: 'Demo reset',
    failed: "Couldn't reset. Try again",
  }[step];

  return (
    <button
      type="button"
      className={`reset-demo ${step === 'confirm' || step === 'failed' ? 'is-warn' : ''}`}
      onClick={click}
      disabled={disabled || step === 'busy'}
      aria-live="polite"
    >
      <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
      {words}
    </button>
  );
}
