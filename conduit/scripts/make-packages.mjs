#!/usr/bin/env node
// One zip per laptop in packages/ (gitignored): worker.js, package.json, GUIDE.txt and a .env holding
// ONLY that laptop's two lines. Each zip contains a secret: send it privately to that one person.
//   npm run packages                              sub1..sub4
//   npm run packages -- --only sub2,sub3
//   npm run packages -- --mc https://abc.trycloudflare.com   (prints the address in each guide)
// No npm packages: the zip is written with node:zlib.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const val = (f) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : undefined; };

try { process.loadEnvFile(path.join(root, ".env")); } catch {
  console.error("No .env on this machine. Run `npm run setup` first (it creates the tokens).");
  process.exit(1);
}
if (typeof zlib.crc32 !== "function") { console.error(`Node 22.2 or newer is needed (this is ${process.version}).`); process.exit(1); }

// Names from the fleet file, so the guide says whose laptop it is.
const fleetSrc = fs.readFileSync(path.join(root, "shared/fleet.ts"), "utf8");
const names = Object.fromEntries([...fleetSrc.matchAll(/id:\s*"(\w+)",\s*name:\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
const ids = (val("--only") || "sub1,sub2,sub3,sub4").split(",").map((s) => s.trim()).filter(Boolean);
const mc = val("--mc");
if (mc && !/^https?:\/\/[^\s"']+$/.test(mc)) { console.error(`Bad --mc address: ${mc}`); process.exit(1); }

const bad = ids.filter((id) => !names[id]);
if (bad.length) { console.error(`Unknown node id: ${bad.join(", ")}. Known: ${Object.keys(names).join(", ")}`); process.exit(1); }

const workerJs = fs.readFileSync(path.join(root, "worker/worker.js"));
const workerPkg = fs.readFileSync(path.join(root, "worker/package.json"));

function guide(id) {
  const addr = mc || "https://<address printed by npm run mc>";
  return `Conduit worker for ${names[id]} (${id})
========================================

This folder contains your PRIVATE worker token in .env. Do not share it or commit it.

Needs: Node 22 or newer (node --version) and Claude Code signed in (run \`claude\` once).

1. Unzip this folder anywhere, for example your home folder.
2. Open a terminal in it:
     macOS:   Terminal, then:   cd ~/conduit-worker-${id}
     Windows: PowerShell, then: cd $HOME\\conduit-worker-${id}
3. Check everything (same command on macOS and Windows):
     node worker.js --mc ${addr} --doctor
   Every line should say PASS (WARN is fine). Fix any FAIL line it shows.
4. Run it and leave the window open:
     node worker.js --mc ${addr}
   You should see "Connected as ${names[id]}".

When the MC restarts, the address changes. Press Ctrl+C and rerun step 4 with the new --mc.
Tasks run in ~/conduit-workspace (Windows: %USERPROFILE%\\conduit-workspace).
Running tests is off. Add the line CONDUIT_ALLOW_TESTS=1 to .env only if you accept that tasks run project code.
Full guide: docs/TEAM_SETUP.md in the TerminalX26 repo.
`;
}

// ---- minimal zip writer (deflate, no zip64; these files are small)
function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}
function zip(entries) {
  const now = dosTime(new Date());
  const local = [], central = [];
  let offset = 0;
  for (const { name, data, mode } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const comp = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(now.time, 10); h.writeUInt16LE(now.date, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nameBuf.length, 26);
    local.push(h, nameBuf, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE((3 << 8) | 20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10); c.writeUInt16LE(now.time, 12); c.writeUInt16LE(now.date, 14); c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(((0o100000 | mode) << 16) >>> 0, 38); c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += h.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, e]);
}

const outDir = path.join(root, "packages");
fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
const made = [];
for (const id of ids) {
  const token = process.env[`CONDUIT_WORKER_TOKEN_${id.toUpperCase()}`];
  if (!token || token.length < 24) { console.error(`No good CONDUIT_WORKER_TOKEN_${id.toUpperCase()} in .env. Run \`npm run secrets\`.`); process.exit(1); }
  const dir = `conduit-worker-${id}`;
  const file = path.join(outDir, `${dir}.zip`);
  fs.writeFileSync(file, zip([
    { name: `${dir}/worker.js`, data: workerJs, mode: 0o644 },
    { name: `${dir}/package.json`, data: workerPkg, mode: 0o644 },
    { name: `${dir}/GUIDE.txt`, data: Buffer.from(guide(id)), mode: 0o644 },
    { name: `${dir}/.env`, data: Buffer.from(`CONDUIT_NODE_ID=${id}\nCONDUIT_WORKER_TOKEN=${token}\n`), mode: 0o600 },
  ]), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  made.push(`  packages/${dir}.zip   -> ${names[id]}`);
}
console.log(`Made (tokens not shown):\n${made.join("\n")}\nEach zip holds that person's token. Send it privately (AirDrop, DM), never in a shared channel.`);
