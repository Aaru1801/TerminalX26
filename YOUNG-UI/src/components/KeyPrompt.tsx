import { useState } from "react";
import { Button } from "./Button";
import { Logo } from "./Logo";

/** Asks once for the master computer's Conduit key (CONDUIT_API_KEY in conduit/.env). Kept in this browser only. */
export function KeyPrompt({ problem, onSubmit, onSample }: { problem: string; onSubmit: (key: string) => void; onSample: () => void }) {
  const [key, setKey] = useState("");
  return (
    <div className="flex min-h-screen items-center justify-center bg-shell px-6">
      <div className="page-in w-full max-w-[400px]">
        <Logo height={26} />
        <h1 className="mt-8 font-display text-[36px] leading-none">Enter the Conduit key.</h1>
        <p className="mt-3 text-[15px] text-taupe/55">The master computer only answers with its key. Aarav B has it, as CONDUIT_API_KEY in conduit/.env.</p>
        <form
          className="mt-8 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (key.trim()) onSubmit(key.trim());
          }}
        >
          <label className="block">
            <span className="text-[13px] text-taupe/60">Conduit key</span>
            <input
              autoFocus
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="mt-1.5 h-11 w-full rounded-lg border border-taupe/12 bg-white px-3.5 font-mono text-[14px] outline-none transition-all focus:border-sand/60 focus:ring-4 focus:ring-sand/10"
            />
          </label>
          {problem && <p className="text-[13px] text-rose">{problem}</p>}
          <Button type="submit" size="lg" className="w-full" arrow disabled={!key.trim()}>
            Connect
          </Button>
        </form>
        <Button variant="ghost" size="md" className="mt-3 w-full" onClick={onSample}>
          Use sample data instead
        </Button>
      </div>
    </div>
  );
}
