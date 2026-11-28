# Personal prompts for Claude Code

Each teammate opens Claude Code on their own laptop (`claude` in a terminal, or the Claude desktop app's Code tab)
and pastes **their** prompt. First, Aarav B sends each person their zip privately (AirDrop or DM), because it holds
that person's token.

MC address right now: `https://suspected-negotiation-really-electron.trycloudflare.com`.
It changes whenever the MC restarts `npm run mc`; Aarav B posts the new one.

| Person | Machine | Zip from `~/conduit/packages/` | Demo job |
|---|---|---|---|
| Young | sub1, BT (big tasks) | `conduit-worker-sub1.zip` | Builds the landing page, live logs |
| Arnav | sub2, MT (medium tasks) | `conduit-worker-sub2.zip` | Takes the spilled refactor, receives Randeep's summary |
| Randeep | sub3, ST (small tasks) | `conduit-worker-sub3.zip` | Summarizes the README; the phone reads it aloud |
| Aarav D | sub4, ST (small tasks) | `conduit-worker-sub4.zip` | Second small-task laptop; phone and iPhone checks |

---

## Young (sub1)

```text
I'm Young on the Conduit hackathon team. My laptop is "sub1", the big-task (BT) machine: in the demo it builds
"a landing page for Conduit" while the audience watches the live logs. Set it up and leave it running.

My package zip: <full path to conduit-worker-sub1.zip>
MC address: https://suspected-negotiation-really-electron.trycloudflare.com

Rules: the zip's .env holds my private worker token. Never print, paste, log or commit it. Do not edit worker.js.
Never use --dangerously-skip-permissions or bypassPermissions. Ask before installing anything.

1. Tell me which OS this is (macOS, Windows or Linux) and use the matching commands throughout.
2. Check `node -v` is 22+ (if not, tell me to install Node 22 LTS from nodejs.org), `git --version` works, and
   `claude auth status` shows loggedIn true (if not, tell me to run `claude` once and sign in).
3. Unzip into ~/conduit-worker (Windows: %USERPROFILE%\conduit-worker, with Expand-Archive). Don't overwrite an
   existing folder; ask me.
4. Practice project: clone https://github.com/Aaru1801/TerminalX26 into a temp folder and run
   `node <clone>/conduit/sample-project/install.mjs`. It copies into ~/conduit-workspace/sample-project
   without overwriting. The demo tasks use it.
5. From ~/conduit-worker run `node worker.js --mc <MC address> --doctor`. Every line must be PASS (WARN is ok).
   4001 "token rejected" = wrong zip, stop and tell me. 4002 "already connected" = another sub1 worker is running,
   tell me. MC unreachable = the address changed, ask me for the new one.
6. The demo also asks for "refactor ... and run the tests". Running tests lets tasks run project code, so it is
   off by default. Ask me whether to turn it on. Only if I say yes, add the line CONDUIT_ALLOW_TESTS=1 to the
   worker's .env (append, don't print the file).
7. Start the worker in a new terminal window I can see (macOS Terminal or a new PowerShell window) and leave it
   running: `node worker.js --mc <MC address>` (no --fake). It must print "Connected as Young".
8. If this is Windows, this laptop is our Windows test. Once Aarav B sends a task, confirm in the worker window
   that: a "check disk usage" task works, and when a task is cancelled from the phone the Claude process
   actually stops (check Task Manager / `Get-Process claude`). Report what you saw.

Report back: OS, the --doctor result (no secrets), "Connected as Young", and whether tests are on.
```

---

## Arnav (sub2)

```text
I'm Arnav on the Conduit hackathon team. My laptop is "sub2", the medium-task (MT) machine: it writes unit tests,
takes big tasks when Young is busy (the demo's "refactor the auth module and run the tests" spills to me), and
receives files sent from other laptops. Set it up and leave it running.

My package zip: <full path to conduit-worker-sub2.zip>
MC address: https://suspected-negotiation-really-electron.trycloudflare.com

Rules: the zip's .env holds my private worker token. Never print, paste, log or commit it. Do not edit worker.js.
Never use --dangerously-skip-permissions or bypassPermissions. Ask before installing anything.

1. Tell me which OS this is (macOS, Windows or Linux) and use the matching commands throughout.
2. Check `node -v` is 22+ (if not, tell me to install Node 22 LTS from nodejs.org), `git --version` works, and
   `claude auth status` shows loggedIn true (if not, tell me to run `claude` once and sign in).
3. Unzip into ~/conduit-worker (Windows: %USERPROFILE%\conduit-worker, with Expand-Archive). Don't overwrite an
   existing folder; ask me.
4. Practice project: clone https://github.com/Aaru1801/TerminalX26 into a temp folder and run
   `node <clone>/conduit/sample-project/install.mjs`. It copies into ~/conduit-workspace/sample-project
   without overwriting. The demo tasks use it.
5. From ~/conduit-worker run `node worker.js --mc <MC address> --doctor`. Every line must be PASS (WARN is ok).
   4001 "token rejected" = wrong zip, stop and tell me. 4002 "already connected" = another sub2 worker is running,
   tell me. MC unreachable = the address changed, ask me for the new one.
6. My demo task "refactor the auth module and run the tests" needs tests allowed. Running tests lets tasks run
   project code, so it is off by default. Ask me whether to turn it on. Only if I say yes, append the line
   CONDUIT_ALLOW_TESTS=1 to the worker's .env (don't print the file).
7. Start the worker in a new terminal window I can see (macOS Terminal or a new PowerShell window) and leave it
   running: `node worker.js --mc <MC address>` (no --fake). It must print "Connected as Arnav".
8. Files sent to me land in ~/conduit-workspace/inbox/shared/ and are never overwritten (a second copy is saved
   as "name (1).ext"). When Aarav B sends me a test file, show me it arrived there.
9. If this is Windows, also check: a "check disk usage" task works, and cancelling a task from the phone really
   stops the Claude process (Task Manager / `Get-Process claude`). Report what you saw.

Report back: OS, the --doctor result (no secrets), "Connected as Arnav", and whether tests are on.
```

---

## Randeep (sub3)

```text
I'm Randeep on the Conduit hackathon team. My laptop is "sub3", the first small-task (ST) machine: in the demo it
gets "Summarize the README of the sample project into summary.md" and the phone reads my result aloud.
Set it up and leave it running, then help with one small web fix.

My package zip: <full path to conduit-worker-sub3.zip>
MC address: https://suspected-negotiation-really-electron.trycloudflare.com

Rules: the zip's .env holds my private worker token. Never print, paste, log or commit it. Do not edit worker.js.
Never use --dangerously-skip-permissions or bypassPermissions. Ask before installing anything.

Part A, worker:
1. Tell me which OS this is (macOS, Windows or Linux) and use the matching commands throughout.
2. Check `node -v` is 22+ (if not, tell me to install Node 22 LTS from nodejs.org), `git --version` works, and
   `claude auth status` shows loggedIn true (if not, tell me to run `claude` once and sign in).
3. Unzip into ~/conduit-worker (Windows: %USERPROFILE%\conduit-worker, with Expand-Archive). Don't overwrite an
   existing folder; ask me.
4. Practice project: clone https://github.com/Aaru1801/TerminalX26 into ~/TerminalX26 (or pull if it exists)
   and run `node ~/TerminalX26/conduit/sample-project/install.mjs`. It copies into
   ~/conduit-workspace/sample-project without overwriting.
5. From ~/conduit-worker run `node worker.js --mc <MC address> --doctor`. Every line must be PASS (WARN is ok).
   4001 "token rejected" = wrong zip, stop and tell me. 4002 "already connected" = another sub3 worker is running,
   tell me. MC unreachable = the address changed, ask me for the new one.
6. Start the worker in a new terminal window I can see and leave it running:
   `node worker.js --mc <MC address>` (no --fake). It must print "Connected as Randeep". Leave tests off.

Part B, small web fix (in ~/TerminalX26/conduit/web, the main web app; not web-randeep):
7. In conduit/web/src/App.tsx the "More options" (⋯) menu doesn't close when you click outside it. Make it close
   on an outside click and on Escape, and return focus to the ⋯ button. Touch only that menu code.
8. Run `cd ~/TerminalX26/conduit/web && npm install && npm run build` (strict type check must pass). Check it in
   a browser with `npm run dev` and open http://localhost:5173/?demo=1 (labelled demo data; no server needed).
9. Commit only conduit/web changes with a clear message, `git pull --rebase`, keep other people's changes, and
   push to main. Never commit .env files or tokens.

Report back: OS, the --doctor result (no secrets), "Connected as Randeep", and what you changed and tested.
```

---

## Aarav D (sub4)

```text
I'm Aarav D on the Conduit hackathon team. My laptop is "sub4", an M5 Mac (macOS) and the second small-task (ST)
machine: small tasks alternate between Randeep and me. Set it up and leave it running, then help check the app on
my iPhone.

My package zip: <full path to conduit-worker-sub4.zip>
MC address: https://suspected-negotiation-really-electron.trycloudflare.com

Rules: the zip's .env holds my private worker token. Never print, paste, log or commit it. Do not edit worker.js.
Never use --dangerously-skip-permissions or bypassPermissions. Ask before installing anything.

Part A, worker (macOS Terminal commands):
1. Check `node -v` is 22+ (if not, tell me to install Node 22 LTS from nodejs.org or `brew install node`, and ask
   first), `git --version` works, and `claude auth status` shows loggedIn true (if not, tell me to run `claude`
   once and sign in).
2. Unzip into ~/conduit-worker (`unzip <zip> -d ~/conduit-worker`). Don't overwrite an existing folder; ask me.
3. Practice project: clone https://github.com/Aaru1801/TerminalX26 into ~/TerminalX26 (or pull if it exists)
   and run `node ~/TerminalX26/conduit/sample-project/install.mjs`. It copies into
   ~/conduit-workspace/sample-project without overwriting.
4. From ~/conduit-worker run `node worker.js --mc <MC address> --doctor`. Every line must be PASS (WARN is ok).
   4001 "token rejected" = wrong zip, stop and tell me. 4002 "already connected" = another sub4 worker is running,
   tell me. MC unreachable = the address changed, ask me for the new one.
5. Keep the Mac awake while the worker runs: open a new Terminal window and run
   `cd ~/conduit-worker && caffeinate -dims node worker.js --mc <MC address>` (no --fake), and leave it.
   It must print "Connected as Aarav D". Leave tests off.

Part B, iPhone check (I do the tapping; you guide me and record results):
6. Walk me through, one step at a time, on my iPhone in Safari: open the MC address, pair with the access key
   (Aarav B gives it to me; never ask me to paste it to you), hold the mic button and say "Summarize the README",
   check the result is read aloud (tap the speaker toggle first if silent), lock the phone for 30 s and check it
   reconnects, then Share → Add to Home Screen and try the mic from the installed icon (it may not work there;
   typing must still work).
7. Write what worked and what didn't into ~/TerminalX26/conduit/docs/PHONE_TEST.md (no keys or addresses), commit
   only that file, `git pull --rebase`, keep other people's changes, and push to main.

Report back: the --doctor result (no secrets), "Connected as Aarav D", and the iPhone results.
```
