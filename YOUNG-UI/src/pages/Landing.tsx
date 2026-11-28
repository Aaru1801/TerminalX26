import { useEffect, useState, type ReactNode } from "react";
import { Button, Kbd } from "../components/Button";
import { Fleet3D } from "../components/Fleet3D";
import { Logo } from "../components/Logo";
import { HERO_PHOTO, MACHINE_PHOTO } from "../photos";

/* ---------- small building blocks ---------- */

function Eyebrow({ children }: { children: ReactNode }) {
  return <div className="font-mono text-[12px] uppercase tracking-[0.14em] text-sand/80">{children}</div>;
}

function Section({ id, children, className = "" }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`relative mx-auto max-w-[1200px] px-6 ${className}`}>
      {children}
    </section>
  );
}

/** Reveal children as they scroll into view. */
function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setShown(true), io.disconnect()), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [el]);
  return (
    <div
      ref={setEl}
      className={`transition-all duration-700 ease-[cubic-bezier(.2,.7,.2,1)] ${shown ? "translate-y-0 opacity-100 blur-0" : "translate-y-6 opacity-0 blur-[2px]"} ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

/* ---------- live demo card (the product is the hero) ---------- */

const SCRIPT = [
  { said: "Build a landing page for Conduit", size: "Big", to: "Young", sub: "Sub #1", why: "BT → Young. Strongest machine, idle.", result: "Built and tested. 22 tests pass." },
  { said: "Write unit tests for the utils file", size: "Medium", to: "Arnav", sub: "Sub #2", why: "MT → Arnav. Medium tasks go here.", result: "Added 14 tests. All passing." },
  { said: "Summarize the README", size: "Small", to: "Randeep", sub: "Sub #3", why: "ST → Randeep. Round-robin, light machine.", result: "It's a setup guide for the fleet." },
];

function LiveDemo() {
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState(0); // 0 typing, 1 routed, 2 running, 3 done
  const [typed, setTyped] = useState("");
  const s = SCRIPT[i];

  useEffect(() => {
    setTyped("");
    setPhase(0);
    let c = 0;
    const type = setInterval(() => {
      c++;
      setTyped(s.said.slice(0, c));
      if (c >= s.said.length) clearInterval(type);
    }, 38);
    const t1 = setTimeout(() => setPhase(1), s.said.length * 38 + 400);
    const t2 = setTimeout(() => setPhase(2), s.said.length * 38 + 1300);
    const t3 = setTimeout(() => setPhase(3), s.said.length * 38 + 3600);
    const t4 = setTimeout(() => setI((x) => (x + 1) % SCRIPT.length), s.said.length * 38 + 6200);
    return () => {
      clearInterval(type);
      [t1, t2, t3, t4].forEach(clearTimeout);
    };
  }, [i, s.said]);

  return (
    <div className="grid gap-3 rounded-2xl border border-taupe/10 bg-[#0e0e10] p-3 shadow-[0_40px_120px_-40px_rgb(228_187_151/0.25)] md:grid-cols-[280px_minmax(0,1fr)]">
      <div className="flex flex-col items-center justify-center rounded-xl border border-taupe/[0.07] bg-black/40 px-6 py-10 text-center">
        <div className="flex h-16 items-end gap-[3px]">
          {Array.from({ length: 22 }).map((_, k) => (
            <span
              key={k}
              className="w-[3px] rounded-full bg-sand/80 transition-all duration-150"
              style={{ height: phase === 0 ? `${12 + Math.abs(Math.sin((typed.length + k) * 0.9)) * 48}px` : "6px", opacity: phase === 0 ? 1 : 0.35 }}
            />
          ))}
        </div>
        <p className="mt-6 min-h-[3rem] text-[15px] leading-snug">
          <span className="text-taupe/40">“</span>
          {typed}
          {phase === 0 && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-sand" />}
          <span className="text-taupe/40">”</span>
        </p>
        <p className="mt-3 font-mono text-[11px] uppercase tracking-wider text-taupe/40">{phase === 0 ? "listening" : "heard you"}</p>
      </div>

      <div className="rounded-xl border border-taupe/[0.07] bg-black/40 p-5">
        <div className="flex items-center justify-between">
          <span className="text-[14px] font-medium">Routing</span>
          <span className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition-colors ${phase >= 1 ? "bg-sand/15 text-sand" : "bg-taupe/5 text-taupe/40"}`}>
            {phase >= 1 ? `${s.size.toUpperCase()} TASK` : "SIZING…"}
          </span>
        </div>
        <ul className="mt-4 divide-y divide-taupe/[0.07] text-[14px]">
          {["Young · Sub #1", "Arnav · Sub #2", "Randeep · Sub #3", "Aarav D · Sub #4"].map((m) => {
            const hit = phase >= 1 && m.startsWith(s.to);
            return (
              <li key={m} className={`flex items-center justify-between py-2.5 transition-all duration-300 ${hit ? "text-taupe" : "text-taupe/40"}`}>
                <span className="flex items-center gap-2.5">
                  <span className={`h-1.5 w-1.5 rounded-full transition-colors ${hit ? (phase === 3 ? "bg-sand" : "bg-rose breathe") : "bg-taupe/20"}`} />
                  {m}
                </span>
                <span className="font-mono text-[12px]">{hit ? (phase === 1 ? "assigned" : phase === 2 ? "running" : "done") : "idle"}</span>
              </li>
            );
          })}
        </ul>
        <div className={`mt-4 rounded-lg bg-taupe/[0.04] px-4 py-3 font-mono text-[12px] text-taupe/70 transition-opacity duration-500 ${phase >= 1 ? "opacity-100" : "opacity-0"}`}>↳ {s.why}</div>
        <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-taupe/[0.07] px-4 py-3">
          <span className={`text-[14px] transition-opacity duration-500 ${phase === 3 ? "opacity-100" : "opacity-40"}`}>
            {phase === 3 ? `🔊 “${s.to}: ${s.result}”` : phase === 2 ? `${s.to} is working…` : "Waiting…"}
          </span>
          <span className="font-mono text-[11px] text-taupe/40">{phase === 3 ? "spoken back" : ""}</span>
        </div>
      </div>
    </div>
  );
}

/* ---------- bento cells ---------- */

function Cell({ title, body, children, className = "" }: { title: string; body: string; children?: ReactNode; className?: string }) {
  return (
    <div className={`group relative overflow-hidden rounded-xl border border-taupe/10 bg-[#0e0e10] p-6 transition-colors duration-300 hover:border-taupe/20 ${className}`}>
      <div className="pointer-events-none absolute -right-20 -top-20 h-48 w-48 rounded-full bg-sand/10 opacity-0 blur-3xl transition-opacity duration-500 group-hover:opacity-100" />
      <h3 className="text-[16px] font-medium">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-taupe/55">{body}</p>
      {children && <div className="mt-6">{children}</div>}
    </div>
  );
}

function TerminalTyping() {
  const lines = ["$ conduit run --to young", "▸ planning: 4 steps", "▸ step 2/4 write components", "$ npm run build", "  built in 2.1s", "✓ 22 passing"];
  const [n, setN] = useState(1);
  useEffect(() => {
    const t = setInterval(() => setN((x) => (x >= lines.length ? 1 : x + 1)), 900);
    return () => clearInterval(t);
  }, [lines.length]);
  return (
    <pre className="h-[150px] overflow-hidden rounded-lg border border-taupe/[0.07] bg-black p-4 font-mono text-[12px] leading-relaxed text-taupe/75">
      {lines.slice(0, n).join("\n")}
      <span className="ml-0.5 inline-block h-3.5 w-[7px] translate-y-0.5 animate-pulse bg-sand/70" />
    </pre>
  );
}

function FailoverAnim() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const t = setInterval(() => setOn((x) => !x), 1800);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="flex items-center justify-between gap-2 font-mono text-[12px]">
      {["Young", "Arnav"].map((m, k) => {
        const active = (k === 0 && on) || (k === 1 && !on);
        return (
          <div key={m} className={`flex-1 rounded-lg border px-3 py-3 text-center transition-all duration-500 ${active ? "border-sand/40 bg-sand/10 text-sand" : "border-taupe/10 text-taupe/35"}`}>
            {m}
            <div className="mt-1 text-[10px] opacity-70">{k === 0 ? (on ? "running" : "offline") : on ? "idle" : "took over"}</div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- page ---------- */

const FAQ = [
  ["Do I need to open ports?", "No. The master runs a Cloudflare tunnel and every laptop's worker dials in to it. The address is public, so every request needs the Conduit key or that laptop's own token."],
  ["What can a machine run?", "Claude Code jobs in a workspace folder (it is not a sandbox), plus four fixed commands such as git log or disk usage. No arbitrary shell from your phone."],
  ["How does it decide where a task goes?", "The master sizes each request as big, medium or small and sends it to the matching machine. If that one is busy or offline, it spills to the next one and tells you why."],
  ["Does it work from my phone?", "Yes. Open the master's tunnel address, enter the key once, hold the mic, and walk. Conduit reads the result back to you."],
];

export function LandingPage() {
  const [scrolled, setScrolled] = useState(false);
  const [faq, setFaq] = useState<number | null>(0);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <div className="min-h-screen overflow-x-hidden bg-shell">
      {/* nav */}
      <header className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${scrolled ? "border-b border-taupe/[0.08] bg-shell/75 backdrop-blur-xl" : "border-b border-transparent"}`}>
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-6">
          <a href="#/" aria-label="Conduit">
            <Logo height={24} />
          </a>
          <nav className="hidden items-center gap-1 md:flex">
            {[
              ["Product", "#demo"],
              ["How it works", "#how"],
              ["Fleet", "#fleet"],
              ["FAQ", "#faq"],
            ].map(([l, h]) => (
              <a
                key={l}
                href={h}
                onClick={(e) => {
                  e.preventDefault();
                  document.querySelector(h)?.scrollIntoView({ behavior: "smooth" });
                }}
                className="rounded-md px-3 py-1.5 text-[14px] text-taupe/60 transition-colors hover:text-taupe"
              >
                {l}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" href="#/login">
              Log in
            </Button>
            <Button size="sm" href="#/login" arrow>
              Open control room
            </Button>
          </div>
        </div>
      </header>

      {/* hero */}
      <div className="relative">
        {/* one light source + a faint grid */}
        <div className="pointer-events-none absolute -top-40 right-[-10%] h-[700px] w-[900px] rounded-full bg-[radial-gradient(closest-side,rgb(228_187_151/0.16),transparent)]" />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.35] [mask-image:radial-gradient(ellipse_at_60%_40%,black,transparent_70%)]"
          style={{ backgroundImage: "linear-gradient(rgb(255 255 255/0.04) 1px,transparent 1px),linear-gradient(90deg,rgb(255 255 255/0.04) 1px,transparent 1px)", backgroundSize: "56px 56px" }}
        />
        <Section className="grid min-h-[92vh] items-center gap-6 pb-16 pt-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="relative z-10">
            <Reveal>
              <a
                href="#demo"
                onClick={(e) => {
                  e.preventDefault();
                  document.querySelector("#demo")?.scrollIntoView({ behavior: "smooth" });
                }}
                className="group inline-flex items-center gap-2 rounded-full border border-taupe/10 bg-taupe/[0.03] py-1 pl-1 pr-3 text-[13px] text-taupe/70 transition-colors hover:border-taupe/20 hover:text-taupe"
              >
                <span className="rounded-full bg-sand/15 px-2 py-0.5 font-mono text-[11px] text-sand">NEW</span>
                Built on voiceOS for xcantutor 2026
                <span className="transition-transform group-hover:translate-x-0.5">→</span>
              </a>
            </Reveal>
            <Reveal delay={80}>
              <h1 className="mt-7 font-display text-[clamp(52px,7vw,92px)] leading-[0.95] tracking-[-0.02em]">
                <span className="bg-gradient-to-b from-ink to-ink/55 bg-clip-text text-transparent">Your computers,</span>
                <br />
                <span className="italic text-sand">one voice</span>
                <span className="bg-gradient-to-b from-ink to-ink/55 bg-clip-text text-transparent"> away.</span>
              </h1>
            </Reveal>
            <Reveal delay={160}>
              <p className="mt-7 max-w-[30rem] text-[18px] leading-relaxed text-taupe/60">
                Say a task. Conduit sizes it, sends it through a Cloudflare tunnel to the right machine in your fleet, and reads the result back to you.
              </p>
            </Reveal>
            <Reveal delay={240}>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Button size="lg" href="#/login" arrow>
                  Open control room
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => document.querySelector("#demo")?.scrollIntoView({ behavior: "smooth" })}
                >
                  Watch it route
                </Button>
                <span className="ml-1 hidden items-center gap-1.5 text-[13px] text-taupe/40 sm:flex">
                  <Kbd>⌘</Kbd>
                  <Kbd>K</Kbd> inside the app
                </span>
              </div>
            </Reveal>
          </div>
          <div className="relative h-[520px] lg:h-[640px]">
            <Fleet3D className="absolute inset-0 lg:-right-24" />
          </div>
        </Section>

        {/* built with */}
        <Section className="pb-24">
          <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-4 border-y border-taupe/[0.07] py-6 font-mono text-[13px] uppercase tracking-[0.18em] text-taupe/35">
            <span className="text-taupe/50 normal-case tracking-normal">Built with</span>
            {["voiceOS", "Cloudflare", "Hetzner", "Lovable", "Whimsical", "Nimble"].map((s) => (
              <span key={s} className="transition-colors hover:text-taupe/70">
                {s}
              </span>
            ))}
          </div>
        </Section>
      </div>

      {/* demo */}
      <Section id="demo" className="scroll-mt-24 pb-32">
        <Reveal>
          <Eyebrow>Live demo</Eyebrow>
          <h2 className="mt-3 max-w-2xl font-display text-[52px] leading-[1.02] tracking-[-0.01em]">Hear a task. Pick a machine. Say it back.</h2>
          <p className="mt-4 max-w-xl text-[17px] text-taupe/55">This is the real routing logic, playing on a loop. Every decision comes with a one-line reason.</p>
        </Reveal>
        <Reveal delay={120} className="mt-12">
          <LiveDemo />
        </Reveal>
      </Section>

      {/* how */}
      <Section id="how" className="scroll-mt-24 pb-32">
        <Reveal>
          <Eyebrow>How it works</Eyebrow>
        </Reveal>
        <div className="mt-8 grid gap-px overflow-hidden rounded-xl border border-taupe/10 bg-taupe/10 md:grid-cols-3">
          {[
            ["01", "Say it", "Hold the mic on your phone or laptop. voiceOS turns speech into a task. Typing works too."],
            ["02", "Conduit sizes it", "The master computer labels it big, medium or small and picks the machine. Name a machine to override."],
            ["03", "It runs, you hear it", "The worker runs it in a sandbox and streams logs. When it's done, Conduit reads a short summary aloud."],
          ].map(([n, t, b], k) => (
            <Reveal key={n} delay={k * 100} className="bg-shell">
              <div className="h-full p-8 transition-colors duration-300 hover:bg-[#0e0e10]">
                <div className="font-mono text-[13px] text-sand">{n}</div>
                <h3 className="mt-8 text-[22px] font-medium">{t}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-taupe/55">{b}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      {/* fleet */}
      <Section id="fleet" className="scroll-mt-24 pb-32">
        <Reveal>
          <Eyebrow>The fleet</Eyebrow>
          <h2 className="mt-3 max-w-2xl font-display text-[52px] leading-[1.02]">Strongest machines get the hardest work.</h2>
        </Reveal>
        <div className="mt-12 grid gap-4 md:grid-cols-5">
          {[
            { id: "mc" as const, name: "Aarav B", role: "Master", takes: "Routes", lvl: 0 },
            { id: "sub1" as const, name: "Young", role: "Sub #1", takes: "Big", lvl: 4 },
            { id: "sub2" as const, name: "Arnav", role: "Sub #2", takes: "Medium", lvl: 3 },
            { id: "sub3" as const, name: "Randeep", role: "Sub #3", takes: "Small", lvl: 2 },
            { id: "sub4" as const, name: "Aarav D", role: "Sub #4", takes: "Small", lvl: 1 },
          ].map((m, k) => (
            <Reveal key={m.id} delay={k * 70}>
              <a href="#/login" className="group block overflow-hidden rounded-xl border border-taupe/10 bg-[#0e0e10] transition-all duration-300 hover:-translate-y-1 hover:border-taupe/25">
                <div className="relative h-36 overflow-hidden">
                  <img src={MACHINE_PHOTO[m.id]} alt="" className="h-full w-full object-cover grayscale transition-all duration-700 group-hover:scale-105 group-hover:grayscale-0" />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0e0e10] to-transparent" />
                </div>
                <div className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[15px] font-medium">{m.name}</span>
                    <span className="font-mono text-[11px] text-taupe/45">{m.role}</span>
                  </div>
                  <div className="mt-3 flex gap-1">
                    {[1, 2, 3, 4].map((i) => (
                      <span key={i} className={`h-1 flex-1 rounded-full ${m.lvl === 0 ? "bg-sand/60" : i <= m.lvl ? "bg-taupe/80" : "bg-taupe/10"}`} />
                    ))}
                  </div>
                  <div className="mt-2 font-mono text-[11px] uppercase tracking-wider text-taupe/45">{m.takes}</div>
                </div>
              </a>
            </Reveal>
          ))}
        </div>
      </Section>

      {/* bento */}
      <Section className="pb-32">
        <Reveal>
          <Eyebrow>Built for walking away</Eyebrow>
        </Reveal>
        <div className="mt-8 grid gap-4 md:grid-cols-6">
          <Reveal className="md:col-span-4">
            <Cell title="Voice first, phone first" body="Push-to-talk from anywhere, through the tunnel. The browser speech fallback means the demo never depends on one service.">
              <div className="flex h-20 items-center gap-[3px]">
                {Array.from({ length: 64 }).map((_, k) => (
                  <span key={k} className="w-[3px] flex-1 rounded-full bg-gradient-to-t from-sand/30 to-sand/80" style={{ height: `${10 + Math.abs(Math.sin(k * 0.45) * Math.cos(k * 0.13)) * 70}%` }} />
                ))}
              </div>
            </Cell>
          </Reveal>
          <Reveal className="md:col-span-2" delay={80}>
            <Cell title="It talks back" body="A one-to-two sentence summary, read aloud the moment a task finishes.">
              <p className="font-display text-[26px] italic leading-snug text-sand">“Young finished the refactor. All 14 tests pass.”</p>
            </Cell>
          </Reveal>
          <Reveal className="md:col-span-2">
            <Cell title="Routing you can read" body="Every task shows why it landed where it did.">
              <ul className="space-y-2 font-mono text-[12px] text-taupe/60">
                <li>BT → Young · idle</li>
                <li>MT → Arnav · idle</li>
                <li>ST → Randeep · round-robin</li>
                <li className="text-sand">BT → Arnav · Young busy, spilled</li>
              </ul>
            </Cell>
          </Reveal>
          <Reveal className="md:col-span-2" delay={80}>
            <Cell title="Failover built in" body="A machine drops and new work goes to the next one in line. Interrupted work fails loudly and never runs twice.">
              <FailoverAnim />
            </Cell>
          </Reveal>
          <Reveal className="md:col-span-2" delay={160}>
            <Cell title="Private by default" body="Workers dial in. A key for people, a token per laptop, four fixed shell commands.">
              <div className="font-mono text-[12px] leading-relaxed text-taupe/60">
                <div>
                  <span className="text-sand">●</span> aarav-b <span className="text-taupe/30">master · tunnel</span>
                </div>
                <div>
                  <span className="text-sand">●</span> young <span className="text-taupe/30">own token</span>
                </div>
                <div>
                  <span className="text-sand">●</span> arnav <span className="text-taupe/30">own token</span>
                </div>
              </div>
            </Cell>
          </Reveal>
          <Reveal className="md:col-span-6">
            <Cell title="Logs, live" body="Watch any machine work in real time, from anywhere." className="md:grid md:grid-cols-2 md:items-center md:gap-10">
              <TerminalTyping />
            </Cell>
          </Reveal>
        </div>
      </Section>

      {/* photo band */}
      <div className="relative mb-32 h-[520px] overflow-hidden">
        <img src={HERO_PHOTO} alt="" className="absolute inset-0 h-full w-full scale-105 object-cover" />
        <div className="absolute inset-0 bg-gradient-to-b from-shell via-shell/30 to-shell" />
        <div className="absolute inset-0 bg-black/30" />
        <div className="relative flex h-full flex-col items-center justify-center px-6 text-center">
          <Reveal>
            <p className="font-display text-[clamp(44px,6vw,80px)] leading-[1] text-ink">
              Your computers keep working
              <br />
              <span className="italic text-sand">while you walk.</span>
            </p>
          </Reveal>
        </div>
      </div>

      {/* faq */}
      <Section id="faq" className="scroll-mt-24 pb-32">
        <div className="grid gap-12 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <Reveal>
            <Eyebrow>FAQ</Eyebrow>
            <h2 className="mt-3 font-display text-[48px] leading-[1.02]">Questions, answered.</h2>
          </Reveal>
          <div className="divide-y divide-taupe/10 border-y border-taupe/10">
            {FAQ.map(([q, a], k) => (
              <div key={q}>
                <button type="button" onClick={() => setFaq(faq === k ? null : k)} className="flex w-full items-center justify-between gap-4 py-5 text-left text-[17px] transition-colors hover:text-sand">
                  {q}
                  <span className={`text-taupe/40 transition-transform duration-300 ${faq === k ? "rotate-45" : ""}`}>+</span>
                </button>
                <div className="expand" data-open={faq === k}>
                  <div>
                    <p className="pb-5 text-[15px] leading-relaxed text-taupe/55">{a}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* cta */}
      <Section className="pb-24">
        <Reveal>
          <div className="relative overflow-hidden rounded-2xl border border-taupe/10 bg-[#0e0e10] px-8 py-16 text-center">
            <div className="pointer-events-none absolute left-1/2 top-0 h-64 w-[600px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(228_187_151/0.18),transparent)]" />
            <h2 className="relative font-display text-[56px] leading-none">Put your fleet to work.</h2>
            <p className="relative mt-4 text-[17px] text-taupe/55">Five machines, one voice, zero open ports.</p>
            <div className="relative mt-8 flex justify-center gap-3">
              <Button size="lg" href="#/login" arrow>
                Open control room
              </Button>
              <Button size="lg" variant="secondary" href="#/login">
                Connect a machine
              </Button>
            </div>
          </div>
        </Reveal>
      </Section>

      <footer className="border-t border-taupe/[0.07]">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 py-8 text-[13px] text-taupe/40">
          <Logo height={20} />
          <span>Built in 4 hours at xcantutor 2026 by Aarav B, Young, Arnav, Randeep and Aarav D.</span>
        </div>
      </footer>
    </div>
  );
}
