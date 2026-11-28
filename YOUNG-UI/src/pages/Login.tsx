import { useState } from "react";
import { Button } from "../components/Button";
import { Fleet3D } from "../components/Fleet3D";
import { Logo } from "../components/Logo";
import { go } from "../router";

/** Demo sign-in: just a name, no password. Stored in this browser only. */
export function LoginPage({ user, onLogin }: { user: string; onLogin: (name: string) => void }) {
  const [name, setName] = useState(user);
  const enter = () => {
    onLogin(name.trim() || "Young");
    go({ page: "home" });
  };

  return (
    <div className="grid min-h-screen bg-shell lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-8 py-8 sm:px-14">
        <a href="#/" className="inline-flex w-fit items-center gap-2 text-[13px] text-taupe/50 transition-colors hover:text-taupe">
          ← Back
        </a>
        <div className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center">
          <div className="page-in">
            <Logo height={28} />
            <h1 className="mt-10 font-display text-[44px] leading-none">Welcome back.</h1>
            <p className="mt-3 text-[15px] text-taupe/55">Sign in to the control room for your fleet.</p>

            <form
              className="mt-10 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                enter();
              }}
            >
              <label className="block">
                <span className="text-[13px] text-taupe/60">Your name</span>
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Young"
                  className="mt-1.5 h-11 w-full rounded-lg border border-taupe/12 bg-white px-3.5 text-[15px] outline-none transition-all placeholder:text-taupe/30 focus:border-sand/60 focus:ring-4 focus:ring-sand/10"
                />
              </label>
              <label className="block">
                <span className="text-[13px] text-taupe/60">Fleet</span>
                <div className="mt-1.5 flex h-11 items-center justify-between rounded-lg border border-taupe/12 bg-white px-3.5 text-[15px]">
                  xcantutor fleet
                  <span className="flex items-center gap-1.5 font-mono text-[11px] text-taupe/45">
                    <span className="h-1.5 w-1.5 rounded-full bg-sand" /> tailnet
                  </span>
                </div>
              </label>
              <Button type="submit" size="lg" className="w-full" arrow>
                Continue
              </Button>
            </form>

            <div className="my-6 flex items-center gap-3 text-[12px] text-taupe/35">
              <span className="h-px flex-1 bg-taupe/10" />
              or
              <span className="h-px flex-1 bg-taupe/10" />
            </div>
            <Button variant="secondary" size="lg" className="w-full" onClick={enter}>
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
                {[4, 12, 20].flatMap((x) => [4, 12, 20].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r={y === 12 || x === 12 ? 2.4 : 1.6} opacity={y === 4 ? 0.4 : 1} />))}
              </svg>
              Continue with Tailscale
            </Button>
            <p className="mt-8 text-[12px] leading-relaxed text-taupe/35">Hackathon demo sign-in. No password, nothing leaves this browser.</p>
          </div>
        </div>
      </div>

      <div className="relative hidden overflow-hidden border-l border-taupe/[0.07] bg-[#0c0c0e] lg:block">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgb(228_187_151/0.12),transparent_60%)]" />
        <div
          className="pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]"
          style={{ backgroundImage: "radial-gradient(rgb(255 255 255/0.12) 1px, transparent 1px)", backgroundSize: "22px 22px" }}
        />
        <Fleet3D className="absolute inset-0" />
        <div className="absolute inset-x-0 bottom-0 p-10">
          <p className="font-display text-[30px] italic leading-snug text-taupe/90">“Have Young refactor the auth module and run the tests.”</p>
          <p className="mt-3 font-mono text-[12px] uppercase tracking-wider text-taupe/40">BT → Young · Sub #1 · idle</p>
        </div>
      </div>
    </div>
  );
}
