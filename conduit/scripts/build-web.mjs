#!/usr/bin/env node
// Builds the web app the MC serves: Randeep's UI in ../web-randeep when it is there, otherwise conduit/web.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const randeep = path.join(root, "..", "web-randeep");
const dir = existsSync(path.join(randeep, "package.json")) ? randeep : path.join(root, "web");
console.log(`Building ${path.relative(process.cwd(), dir) || dir}`);
const run = (cmd) => execSync(cmd, { cwd: dir, stdio: "inherit" });
if (!existsSync(path.join(dir, "node_modules"))) run("npm install --no-audit --no-fund");
run("npm run build");
