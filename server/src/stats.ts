// CPU % and RAM for this machine, from the os module.

import os from 'node:os';

let last = snapshot();

function snapshot() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.irq + t.idle;
  }
  return { idle, total };
}

const gb = (bytes: number) => Math.round((bytes / 1024 ** 3) * 10) / 10;

/** CPU use since the previous call, 0..100. */
export function cpuPercent(): number {
  const now = snapshot();
  const dTotal = now.total - last.total;
  const dIdle = now.idle - last.idle;
  last = now;
  return dTotal > 0 ? Math.round(100 * (1 - dIdle / dTotal)) : 0;
}

export function ram() {
  return { ramUsedGb: gb(os.totalmem() - os.freemem()), ramTotalGb: gb(os.totalmem()) };
}
