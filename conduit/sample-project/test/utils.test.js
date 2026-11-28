"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { slugify, ageInYears, isYoungUser, summarize, chunk } = require("../utils.js");

test("slugify", () => {
  assert.equal(slugify("Hello, World!"), "hello-world");
  assert.equal(slugify("  Café au lait  "), "cafe-au-lait");
});

test("ageInYears counts birthdays", () => {
  const now = new Date(2026, 5, 15);
  assert.equal(ageInYears(new Date(2000, 5, 15), now), 26);
  assert.equal(ageInYears(new Date(2000, 5, 16), now), 25);
  assert.throws(() => ageInYears("not a date", now), TypeError);
});

// Fails until the planted young-user bug is fixed (see README.md).
test("isYoungUser: under 18 only", () => {
  assert.equal(isYoungUser(17), true);
  assert.equal(isYoungUser(18), false);
  assert.equal(isYoungUser(40), false);
});

test("summarize", () => {
  assert.equal(summarize("one two three", 5), "one two three");
  assert.equal(summarize("a b c d", 2), "a b...");
});

test("chunk", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.throws(() => chunk([1], 0), RangeError);
});
