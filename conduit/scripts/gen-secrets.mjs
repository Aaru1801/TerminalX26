#!/usr/bin/env node
// Creates .env with a fresh API key and one token per laptop.
// Existing good values are kept. Values are never printed.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, ".env");
const NAMES = [
  "CONDUIT_API_KEY",
  "CONDUIT_WORKER_TOKEN_MC",
  "CONDUIT_WORKER_TOKEN_SUB1",
  "CONDUIT_WORKER_TOKEN_SUB2",
  "CONDUIT_WORKER_TOKEN_SUB3",
  "CONDUIT_WORKER_TOKEN_SUB4",
];
const bad = (v) => !v || v.length < 24 || /^(change-?me|placeholder|your[-_ ]|xxx+|todo|secret|password|example)/i.test(v);

let text = fs.existsSync(file)
  ? fs.readFileSync(file, "utf8")
  : "PORT=8080\nANTHROPIC_API_KEY=\nCLASSIFIER_MODEL=claude-haiku-5-5\nCONDUIT_ALLOWED_ORIGINS=\n";

const made = [];
for (const name of NAMES) {
  const line = new RegExp(`^${name}=(.*)$`, "m");
  const found = line.exec(text);
  if (found && !bad(found[1].trim())) continue;
  const value = randomBytes(32).toString("hex");
  text = found ? text.replace(line, `${name}=${value}`) : text.replace(/\n*$/, "\n") + `${name}=${value}\n`;
  made.push(name);
}

fs.writeFileSync(file, text, { mode: 0o600 });
fs.chmodSync(file, 0o600);
console.log(made.length ? `Generated in .env (values not shown): ${made.join(", ")}` : ".env already has every secret. Nothing changed.");
