import assert from "node:assert/strict";
import { test } from "node:test";
import { WORKER_CLOSE } from "../../shared/types.js";
import { start, until, worker } from "./api-helpers.js";

// Runs in its own file so the ~15 s wait overlaps the other test files.
test("a silent worker (no heartbeat) is dropped with 4003", { timeout: 25_000 }, async () => {
  const env = await start();
  try {
    const w = await worker(env, "sub4");
    assert.equal(w.rejectedWith, null);
    assert.equal(await w.closeCode, WORKER_CLOSE.silent);
    await until(async () => (await env.node("sub4")).status === "offline");
  } finally {
    await env.close();
  }
});
