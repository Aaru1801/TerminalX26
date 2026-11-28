import { useState } from "react";
import type { AppCtx } from "../App";
import { Avatar, StatusDot } from "../components/ui";
import { CONNECT_PHOTO } from "../photos";

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
      className="rounded-md px-2 py-1 text-[12px] text-taupe/55 transition-colors hover:bg-taupe/10 hover:text-taupe"
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

// The real steps are in conduit/docs/TEAM_SETUP.md. The address is the one `npm run mc` prints on the master.
const STEPS = [
  {
    title: "Unzip your worker package",
    body: "Aarav B sends each teammate a zip with worker.js and a .env that holds only that laptop's token. Unzip it and open a terminal in the folder. Needs Node 22+ and Claude Code signed in.",
    cmd: "cd ~/conduit-worker-<your id>",
  },
  {
    title: "Check the laptop",
    body: "Every line should say PASS. Use the https address that npm run mc printed on the master.",
    cmd: "node worker.js --mc https://<address> --doctor",
  },
];

export function ConnectPage({ ctx }: { ctx: AppCtx }) {
  const subs = ctx.nodes.filter((n) => n.role === "sub");
  return (
    <div className="mx-auto max-w-[960px] p-6 xl:p-8">
      <div className="relative overflow-hidden rounded-2xl">
        <img src={CONNECT_PHOTO} alt="" className="h-56 w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent" />
        <div className="absolute bottom-0 p-8 text-ink">
          <p className="text-[13px] opacity-80">Step-by-step · about 2 minutes</p>
          <h1 className="mt-1 text-[36px] font-semibold leading-tight tracking-[-0.02em]">Connect a machine to the fleet</h1>
        </div>
      </div>

      <ol className="mt-8 space-y-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="rise flex gap-5 rounded-xl bg-white p-5 ring-1 ring-taupe/10" style={{ animationDelay: `${i * 80}ms` }}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sand-50 font-mono text-[14px]">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-semibold">{s.title}</h2>
              <p className="mt-1 text-[14px] text-taupe/65">{s.body}</p>
              <div className="mt-3 flex items-center justify-between rounded-lg bg-black px-4 py-2.5 font-mono text-[13px] text-taupe/85 ring-1 ring-taupe/10">
                <span>$ {s.cmd}</span>
                <Copy text={s.cmd} />
              </div>
            </div>
          </li>
        ))}
        <li className="rise flex gap-5 rounded-xl bg-white p-5 ring-1 ring-taupe/10" style={{ animationDelay: "160ms" }}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sand-50 font-mono text-[14px]">3</span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-semibold">Start the worker</h2>
            <p className="mt-1 text-[14px] text-taupe/65">Leave it running. It dials in to the master and starts taking tasks. When the address changes, press Ctrl+C and run it again with the new one.</p>
            <div className="mt-3 space-y-2">
              {subs.map((n) => {
                const cmd = `node worker.js --mc https://<address>   # conduit-worker-${n.id}`;
                return (
                  <div key={n.id} className="flex items-center gap-3">
                    <span className="flex w-36 items-center gap-2 text-[14px]">
                      <Avatar node={n} size={24} />
                      {n.name}
                    </span>
                    <div className="flex flex-1 items-center justify-between rounded-lg bg-black px-4 py-2 font-mono text-[13px] text-taupe/85 ring-1 ring-taupe/10">
                      <span>$ {cmd}</span>
                      <Copy text={cmd} />
                    </div>
                    <span className="flex w-20 items-center gap-1.5 text-[13px] text-taupe/60">
                      <StatusDot status={n.status} />
                      {n.status === "offline" ? "offline" : "joined"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </li>
      </ol>
    </div>
  );
}
