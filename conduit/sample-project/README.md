# Sample project

A tiny Node.js project for Conduit workers to practise on. No dependencies, no secrets, no network.

- `utils.js`: small helpers (slugs, ages, text summaries).
- `auth.js`: password hashing and session tokens with `node:crypto`.
- `test/`: tests, run with `npm test` (Node's built-in test runner).

## Known problems (on purpose, for the demo)

- **The young-user bug.** `isYoungUser()` in `utils.js` treats an 18-year-old as young.
  One test in `test/utils.test.js` fails until it is fixed. Try: "fix the young-user bug".
- A few `TODO` comments are good small tasks: "list the TODOs in the sample project".

## Tasks to try from the phone

- "Summarize the README of the sample project"
- "Fix the young-user bug in the sample project" (then "run npm test", if tests are allowed on that laptop)
- "Add a JSDoc comment to every function in auth.js"
- "Write a report on the TODOs in the sample project"
