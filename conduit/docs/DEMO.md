# Demo script (2 minutes)

**Pitch line:** *"Your computers keep working while you walk."*

One presenter holds the phone. The fleet view is mirrored to the big screen: the same tunnel address in a
laptop browser. Every line below was run against the real router. The routing reasons shown are what Conduit
actually prints.

## 15 minutes before

1. **MC:** stop anything on port 8080, then run `npm run mc`. Wait for `[tunnel] Verified`.
   See [TEAM_SETUP.md](TEAM_SETUP.md).
2. Send the new address to the four teammates. Each one runs `node worker.js --mc <address>`.
3. Each worker has the sample project. Run `node sample-project/install.mjs`; it never overwrites.
   If a laptop fixed the young-user bug in rehearsal, it is already fixed there. That's fine, because the
   script doesn't use that bug.
4. Phone: open the address and pair with `CONDUIT_API_KEY`. Turn **spoken results on** and the volume up.
   Say one test word into push-to-talk so the microphone permission is granted before the demo.
5. Check that all five cards are online, then reset demo state so the feed is empty and small tasks start at Randeep:

   ```bash
   curl -s -X POST http://localhost:8080/api/demo/reset -H "x-conduit-key: $(grep ^CONDUIT_API_KEY= .env | cut -d= -f2)" -H 'content-type: application/json' -d '{}'
   ```

6. Have the fallbacks ready: a terminal open in `conduit/` on the MC, and a browser tab with `/?demo=1`.
7. If the team picked Randeep's UI, build it once (`npm run build` in `web-randeep/` with `VITE_API_URL=/`) and start the
   MC with `CONDUIT_WEB_DIR=../web-randeep/dist npm run mc`. Its two-tap **Reset demo** button replaces the curl in step 5.

## The script

| Time | Say or do | What the room sees |
|---|---|---|
| 0:00 | "This is Conduit. Four teammates' laptops, one phone." Point at the fleet. | MC plus 4 subs online, CPU and RAM moving |
| 0:10 | Into the phone: **"Build a landing page for Conduit."** | BT, then **"BT → Young (Sub #1). It is idle"**. Young's card goes busy and logs start streaming |
| 0:25 | "The main computer sized it as a big task and gave it to the strongest laptop." Then say: **"Summarize the README of the sample project into summary.md."** | ST, then **"ST → Randeep (Sub #3). It is idle (small tasks alternate)"** |
| 0:40 | **"Refactor the auth module in the sample project and run the tests."** | BT again. Young is busy, so **"BT → Arnav (Sub #2). Young (Sub #1) is busy, spilled"** |
| 0:50 | "Young is busy, so it spilled to the next strongest laptop, and it tells you why." Then say: **"Write unit tests for the utils file."** | MT. Arnav and Young are busy and Randeep may be too, so either **"Queued. No machine that takes a MT is free right now"** or a spill to Randeep. Both explain themselves |
| 1:05 | Wait for Randeep's summary. Phone on the mic, pointed at the room. | Randeep's task turns done and the phone **reads the summary aloud**. `summary.md` appears under Files |
| 1:20 | **"Send Randeep's summary to Arnav."** | Delivery **delivered**: the file was checked by SHA-256 on Arnav's laptop |
| 1:30 | On the Mac, to voiceOS: **"What's the fleet doing?"** | voiceOS answers from Conduit: who is busy with what |
| 1:45 | "Every task runs Claude Code in a workspace folder, with no shell unless the owner allows it. It's done only when the agent says it's done. Your computers keep working while you walk." | Young's logs still streaming, the queue draining |

Timing notes from real runs: a real Claude Code summary or small fix took about **40–50 s**. A landing page
takes several minutes, which is the point: it keeps streaming the whole time. Don't wait for it to finish.
If the summary is slow, fill time with the 1:30 voiceOS line first.

## If something goes wrong

| Problem | Do this |
|---|---|
| Tunnel down, or the address doesn't load on the phone | On the MC, `npm run fleet` starts 5 local fake workers. Show it on the MC's browser at `http://localhost:8080`. Fake tasks finish in about 5 s with the same routing |
| A teammate's laptop is offline | Carry on. The router skips it and the reason says so ("… is offline, spilled"). Say "watch it route around the missing laptop" |
| Running `npm run fleet` while real workers are connected | The fake worker for each live node is refused ("already connected"), so only the missing ones are filled in. Stop real workers first if you want the whole fake fleet |
| Speech recognition fails on the phone | Type the same line in the text box. In an iPhone home-screen app, speech recognition may not work. Use Safari, or type |
| Nothing is spoken | Check the speaker toggle and the silent switch. The text summary is on the task card anyway |
| "Send Randeep's summary to Arnav" finds no file | The summary task didn't write `summary.md` (or fake workers are in use). Say **"Send Young's landing page to Arnav"** once Young is done, or with fake workers right away |
| Everything is broken | Open `/?demo=1`. It is fully local and clearly labelled "Demo data". Present the flow and say it's the offline demo |
| Something is stuck busy | Cancel it on the card. The machine frees itself once its worker confirms the process stopped. Last resort: Ctrl+C the worker and restart it |

## Rehearsal checklist (do it twice)

- [ ] Every step above ran on the real fleet, with the spoken summary heard across the room
- [ ] The same run with `npm run fleet` (fake), to practise the recovery path
- [ ] `/?demo=1` opened once on the phone
- [ ] Reset demo state before the real run (step 5 above)
- [ ] Phone charged, auto-lock off, Do Not Disturb on
