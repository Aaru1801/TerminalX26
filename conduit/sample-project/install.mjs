#!/usr/bin/env node
// Copies this sample project into ~/conduit-workspace/sample-project (Windows: %USERPROFILE%\conduit-workspace\sample-project).
// Never overwrites: files that already exist there are kept and listed. Same command on macOS and Windows:
//   node sample-project/install.mjs            (or: --to <folder>)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const src = path.dirname(fileURLToPath(import.meta.url));
const i = process.argv.indexOf("--to");
const workspace = process.env.CONDUIT_WORKSPACE || path.join(os.homedir(), "conduit-workspace");
const dest = path.resolve(i > -1 && process.argv[i + 1] ? process.argv[i + 1] : path.join(workspace, "sample-project"));
const SKIP = new Set(["install.mjs", "node_modules", ".git"]);

const copied = [], kept = [];
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const ent of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIP.has(ent.name) || ent.isSymbolicLink()) continue;
    const a = path.join(from, ent.name), b = path.join(to, ent.name);
    if (ent.isDirectory()) { copyDir(a, b); continue; }
    if (!ent.isFile()) continue;
    try { fs.copyFileSync(a, b, fs.constants.COPYFILE_EXCL); copied.push(path.relative(dest, b)); }
    catch (e) { if (e.code === "EEXIST") kept.push(path.relative(dest, b)); else throw e; }
  }
}
copyDir(src, dest);
console.log(`Sample project: ${dest}`);
console.log(copied.length ? `Copied ${copied.length} file(s).` : "Nothing new to copy.");
if (kept.length) console.log(`Kept ${kept.length} existing file(s) unchanged: ${kept.join(", ")}`);
