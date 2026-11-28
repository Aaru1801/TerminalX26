"use strict";
// Password hashing and signed session tokens using only node:crypto.
// Example code for practice: it holds no real users and no real secrets.
const crypto = require("node:crypto");

const KEY_LEN = 32;

/** Hash a password with scrypt and a random salt. Returns "salt:hash" in hex. */
function hashPassword(password) {
  if (typeof password !== "string" || password.length < 8) throw new Error("Password must be at least 8 characters");
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEY_LEN);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

/** Check a password against a stored "salt:hash". Constant-time compare. */
function verifyPassword(password, stored) {
  const [saltHex, hashHex] = String(stored).split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(String(password), Buffer.from(saltHex, "hex"), expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/** A token "userId.expiresAt.signature", signed with HMAC-SHA256. */
function createToken(userId, secret, ttlMs = 60 * 60 * 1000, now = Date.now()) {
  if (!secret) throw new Error("A secret is required");
  const payload = `${encodeURIComponent(userId)}.${now + ttlMs}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

/** Returns the userId for a valid, unexpired token, otherwise null. */
function verifyToken(token, secret, now = Date.now()) {
  const parts = String(token).split(".");
  if (parts.length !== 3) return null;
  const [user, expires, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(`${user}.${expires}`).digest("hex");
  const a = Buffer.from(sig, "hex"), b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (!(Number(expires) > now)) return null;
  return decodeURIComponent(user);
}

// TODO: rate-limit verifyPassword per user to slow down guessing.
// TODO: let createToken carry a list of roles.

module.exports = { hashPassword, verifyPassword, createToken, verifyToken };
