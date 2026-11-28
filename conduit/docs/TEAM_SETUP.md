# Team setup: MC and workers

Exact steps for the main computer (MC, Aarav B's Mac) and each teammate's laptop (worker).
Commands in a `macOS` block go in **Terminal**. Commands in a `PowerShell` block go in **Windows PowerShell**.

| Node ID | Laptop | Person |
|---|---|---|
| `mc` | M3 Pro MacBook (the MC) | Aarav B |
| `sub1` | Core 9 laptop | Young |
| `sub2` | Core Ultra 7 laptop | Arnav |
| `sub3` | Ryzen 7 laptop | Randeep |
| `sub4` | M5 | Aarav D |

---

## 1. The MC (Aarav B, once per session)

You need Node 22+, `cloudflared`, and this repo.

```bash
brew install node cloudflared
```

```bash
cd ~/TerminalX26/conduit
```

Stop anything already on port 8080 (the old `~/Downloads/conduit` backend):

```bash
lsof -nP -iTCP:8080 -sTCP:LISTEN
```

Then `kill <PID>` with the PID it prints. Then:

```bash
npm run setup && npm run build && npm run mc
```

`npm run mc` prints:

```
  Phone + workers address:  https://<random-words>.trycloudflare.com
  Workers:  node worker.js --mc https://<random-words>.trycloudflare.com
[tunnel] Verified: https://…/api/health answers through the tunnel.
```

Wait for the **Verified** line before sending the address around. Leave this window open; Ctrl+C stops the
server, the tunnel and the keep-awake together.

- `Port 8080 is already in use`: something still holds it. Run the `lsof` command above.
- `cloudflared is not installed`: `brew install cloudflared`, then rerun. The server still works on `http://localhost:8080`.
- `the web app is not built`: run `npm run build`.

### Making the worker packages

```bash
npm run packages -- --mc https://<address-from-npm-run-mc>
```

This writes `packages/conduit-worker-sub1.zip` … `sub4.zip` (gitignored). Each zip holds `worker.js`,
`package.json`, `GUIDE.txt` and a `.env` with **only that person's** node ID and token. Send each zip
privately to that one person (AirDrop or a DM). Never post one in a group chat, never commit it.
`--mc` only prints the address into the guide; the address is still passed on the command line.

### Phone

Open the `https://….trycloudflare.com` address on the phone and type `CONDUIT_API_KEY` from `.env` once.

---

## 2. Each teammate's laptop (worker)

You need **Node 22 or newer** and **Claude Code signed in**.

### Install (once)

macOS:

```bash
brew install node
```

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

PowerShell:

```powershell
winget install OpenJS.NodeJS.LTS
```

```powershell
irm https://claude.ai/install.ps1 | iex
```

Close and reopen the terminal, then check both and sign in to Claude Code once (it opens a browser):

```bash
node --version
```

```bash
claude
```

Type `/exit` once you are signed in.

### Get the worker

**Option A, the zip from Aarav B (easiest).** Unzip `conduit-worker-<id>.zip` into your home folder. The
`.env` is already inside. Open a terminal in it:

```bash
cd ~/conduit-worker-sub1
```

```powershell
cd $HOME\conduit-worker-sub1
```

**Option B, from the repo.** Use the `conduit/worker/` folder and create `.env` next to `worker.js`
with the two lines Aarav B sends you privately:

```
CONDUIT_NODE_ID=sub1
CONDUIT_WORKER_TOKEN=<your token>
```

On Windows, write it with this command (Notepad tends to save `.env.txt`, and `>` writes UTF-16, which
Node cannot read):

```powershell
Set-Content -Path .env -Encoding ascii -Value "CONDUIT_NODE_ID=sub1", "CONDUIT_WORKER_TOKEN=<your token>"
```

Never commit `.env`. It is already in `.gitignore`.

### Check, then run

The same commands work in Terminal and PowerShell. Use the address Aarav B sends you:

```bash
node worker.js --mc https://<address> --doctor
```

Every line should say `PASS` (`WARN` is OK). Then start it and leave the window open:

```bash
node worker.js --mc https://<address>
```

You should see `Connected as <your name>`, and your card turns online in the web app.

| Doctor says | Fix |
|---|---|
| `Node … (22+ needed)` FAIL | Install a newer Node, reopen the terminal |
| `Claude Code not found` | Install it (above), reopen the terminal |
| `Claude Code is not logged in` | Run `claude` and sign in |
| `MC not reachable` | Wrong or old address, or the MC is not running. Ask Aarav B for the current one |
| `Token rejected` | `.env` has the wrong node ID or token, or extra spaces/quotes |
| `Node id missing` / `CONDUIT_WORKER_TOKEN missing` | `.env` is not next to `worker.js`, or on Windows it was saved as `.env.txt` |

### When the tunnel address changes

The Quick Tunnel gets a new address every time `npm run mc` restarts (or the tunnel drops and the
launcher restarts it, which it says loudly). The old address stops working at once. Each teammate:

1. Press **Ctrl+C** in the worker window (it stops any running task cleanly).
2. Press the **Up arrow**, change only the address after `--mc`, and press Enter.

Optional, to skip typing it: add `CONDUIT_MC_URL=https://<address>` to `.env` and run `node worker.js`
with no `--mc`. You still have to edit that line when the address changes.

### Optional settings in `.env`

| Line | Effect |
|---|---|
| `CONDUIT_ALLOW_TESTS=1` | Lets tasks run `npm test`. Off by default because it runs project code |
| `CONDUIT_WORKSPACE=<folder>` | Where tasks run. Default `~/conduit-workspace` (Windows `%USERPROFILE%\conduit-workspace`) |
| `CONDUIT_TASK_TIMEOUT_MS=600000` | Task time limit. Default 15 minutes |

Test without Claude Code by adding `--fake` to the run command.

---

## 3. The sample project (each worker, once)

From the repo's `conduit/` folder (same command on macOS and Windows):

```bash
node sample-project/install.mjs
```

It copies the project into `~/conduit-workspace/sample-project` and never overwrites a file that is
already there. It has a planted bug for the demo: say **"fix the young-user bug in the sample project"**.
If you are using a zip without the repo, ask Aarav B to run the task anyway; it only needs the folder there.

---

## 4. Checks before the demo

Run these from the phone or the web app, one per laptop:

1. **"Summarize the README in the sample project"**: logs stream, the result is spoken.
2. **"Write a short report on the TODOs in the sample project to report.md in the outbox"**: `report.md`
   appears under Files and downloads.
3. **"Run the shell command uname and tell me its output"**: shows as **failed** with a reason
   (commands are disabled), never as done.
4. Start a long task ("write a 2000 word essay to essay.md"), then **Cancel** it. The card goes idle only after
   the worker confirms. On Windows, open Task Manager and check that no `claude` process is left.
5. **"How much disk space is free on Young's laptop"** (each name in turn): returns a disk line. Check it on Windows.

If the network fails during the demo: `npm run fleet` on the MC starts five local fake workers, or open `/?demo=1`.
