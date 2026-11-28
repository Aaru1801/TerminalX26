import { KeyRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** Shown when the MC is reached through Cloudflare and wants its Conduit key. */
export function KeyGate({ problem, onKey, onPractice }: { problem: string; onKey: (key: string) => void; onPractice: () => void }) {
  const [key, setKey] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);

  return (
    <div className="gate" role="dialog" aria-modal="true" aria-labelledby="gate-title">
      <form
        className="gate-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim()) onKey(key);
        }}
      >
        <span className="gate-icon" aria-hidden="true">
          <KeyRound />
        </span>
        <h2 id="gate-title">Enter the Conduit key</h2>
        <p>The MC is on the internet through Cloudflare, so it only talks to people with the key. Get it from Aarav B by private message.</p>
        <label className="gate-field">
          <span>Conduit key</span>
          <input
            ref={field}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? 'gate-problem' : undefined}
          />
        </label>
        {problem && (
          <p className="gate-problem" id="gate-problem" role="alert">
            {problem}
          </p>
        )}
        <div className="gate-actions">
          <button className="btn btn-primary" type="submit" disabled={!key.trim()}>
            Connect
          </button>
          <button className="btn btn-ghost" type="button" onClick={onPractice}>
            Use practice data
          </button>
        </div>
        <p className="gate-note">The key stays in this browser only.</p>
      </form>
    </div>
  );
}
