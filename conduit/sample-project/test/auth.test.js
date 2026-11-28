"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { hashPassword, verifyPassword, createToken, verifyToken } = require("../auth.js");

test("password hash round trip", () => {
  const stored = hashPassword("correct horse");
  assert.equal(verifyPassword("correct horse", stored), true);
  assert.equal(verifyPassword("wrong horse", stored), false);
  assert.throws(() => hashPassword("short"));
});

test("tokens: valid, tampered, expired", () => {
  const secret = "test-only-secret";
  const now = 1_000_000;
  const t = createToken("young", secret, 1000, now);
  assert.equal(verifyToken(t, secret, now + 10), "young");
  assert.equal(verifyToken(t.replace("young", "arnav"), secret, now + 10), null);
  assert.equal(verifyToken(t, "other-secret", now + 10), null);
  assert.equal(verifyToken(t, secret, now + 2000), null);
});
