"use strict";
// Small helpers. One of them has a planted bug: see README.md.

/** Turn "Hello, World!" into "hello-world". */
function slugify(text) {
  return String(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Whole years between birthDate and now. */
function ageInYears(birthDate, now = new Date()) {
  const b = new Date(birthDate);
  if (Number.isNaN(b.getTime())) throw new TypeError("birthDate is not a valid date");
  let age = now.getFullYear() - b.getFullYear();
  const beforeBirthday = now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate());
  if (beforeBirthday) age--;
  return age;
}

/** A user is "young" while they are under 18. */
function isYoungUser(age) {
  // BUG (planted for the demo): 18 should not count as young.
  return age <= 18;
}

/** First `max` words of a text, with "..." when it was cut. */
function summarize(text, max = 12) {
  // TODO: keep sentence punctuation instead of cutting mid-sentence.
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  return words.length <= max ? words.join(" ") : words.slice(0, max).join(" ") + "...";
}

/** Split an array into chunks of `size`. */
function chunk(items, size) {
  if (!Number.isInteger(size) || size < 1) throw new RangeError("size must be a positive integer");
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// TODO: add a formatBytes(n) helper ("1.5 MB") with tests.

module.exports = { slugify, ageInYears, isYoungUser, summarize, chunk };
