import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, backendReachable, verifyKey } from "../lib/api";

export function Pair({
  initialError,
  onPaired,
  onDemo,
}: {
  initialError: string;
  onPaired(key: string): void;
  onDemo(): void;
}) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const [reachable, setReachable] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    void backendReachable().then((ok) => {
      if (alive) setReachable(ok);
    });
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const k = key.trim();
    if (!k || busy) return;
    setBusy(true);
    setError("");
    try {
      await verifyKey(k);
      onPaired(k);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Wrong key. Check the key shown on the main computer and try again.");
      } else if (err instanceof ApiError && err.status === 429) {
        setError("Too many attempts. Wait a minute, then try again.");
      } else if (err instanceof ApiError && err.status === 0) {
        setReachable(false);
        setError("Can't reach Conduit at this address. Is the main computer running?");
      } else {
        setError(err instanceof Error ? err.message : "Pairing failed.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="scan mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="label mb-3 flex items-center gap-2">
        <span className="live-dot inline-block h-2 w-2 rounded-full bg-signal" aria-hidden="true" />
        Control room
      </div>
      <h1 className="font-mono text-4xl font-semibold tracking-[0.2em] text-fg">CONDUIT</h1>
      <p className="mt-2 text-mute">Your computers keep working while you walk.</p>

      <form onSubmit={submit} className="mt-8 rounded-2xl border border-line bg-deck p-5">
        <label htmlFor="pair-key" className="label block">
          Access key
        </label>
        <input
          id="pair-key"
          type="password"
          inputMode="text"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="Paste the key from the main computer"
          className="mt-2 h-12 w-full rounded-xl border border-line bg-ink px-3 font-mono text-base text-fg placeholder:text-mute/70"
          aria-describedby="pair-help"
        />
        <p id="pair-help" className="mt-2 text-sm text-mute">
          The key stays on this device. It is never built into the app.
        </p>
        {error && (
          <p role="alert" className="mt-3 rounded-lg border border-bad/50 bg-bad/10 px-3 py-2 text-sm text-bad">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !key.trim()}
          className="mt-4 h-12 w-full rounded-xl bg-signal font-semibold text-ink disabled:opacity-50"
        >
          {busy ? "Checking…" : "Pair this device"}
        </button>
      </form>

      {reachable === false ? (
        <div className="mt-5 rounded-2xl border border-signal/50 bg-signal/10 p-4">
          <p className="text-sm text-fg">
            No Conduit server answered at this address. You can still look around with demo data.
          </p>
          <button
            type="button"
            onClick={onDemo}
            className="mt-3 h-12 w-full rounded-xl border border-signal font-semibold text-signal"
          >
            Use demo data
          </button>
        </div>
      ) : (
        <button type="button" onClick={onDemo} className="mt-5 h-11 self-center px-4 text-sm text-mute underline">
          Use demo data instead
        </button>
      )}
    </main>
  );
}
