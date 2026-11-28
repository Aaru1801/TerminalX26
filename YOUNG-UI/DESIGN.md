# Conduit design notes

## Current direction (round 4): black, premium, one-page site + app
Studied: Resend, Railway, Warp, Cursor, Supabase, Clerk, Framer, PlanetScale (+ Linear, Vercel, Raycast, Stripe earlier).
Why those read premium and the pastel version read "cartoon / AI":
- Near-black layers (#0a0a0b / #121214) and 1px white/8-12% hairlines, not tinted color blocks.
- Small radii (6-12px). Big 24px bubbles look toy-like.
- Display type with character (Resend/Linear serif) + white-to-grey gradient headlines. We use Instrument Serif.
- The product is the hero (Cursor, Framer, Clerk's live component). Our landing runs a live routing demo.
- One light source (Resend's beam, Framer's glow), mono labels and fine grids for a technical feel.
- Crisp buttons: solid near-white primary with inner highlight + shine sweep, hairline secondary, ⌘K hints.

Structure: `#/` one-page landing (3D fleet hero via three.js, live demo, how it works, fleet with real photos,
bento features, photo band, FAQ, CTA) → `#/login` demo sign-in (name only) → `#/app/...` control room with sidebar
and a ⌘K command palette (jump to any machine, or type a task and press Enter to send it).

## Current layout (round 3)
Modelled on the layout of a hackathon-winning control-room app (Donna), in Conduit's own light palette:
- Left sidebar: logo, workspace, Overview / Connect, Difficulty filters with counts, Fleet list with live dots, user + voice toggle. The active item has a sliding highlight.
- Overview: photo banner greeting, 4-cell stat strip, ranked task table (expandable rows) with a Table/Timeline toggle, and an "Ask Conduit" panel with a dot-sphere orb as the voice/text input.
- Machine page: real cover photo, avatar, big CPU number + "Takes" segmented control, a "Brief me" summary, then cards: Tasks (▶ replays the spoken summary), Difficulty handled, Why, Send a task, Live log, Load, What Conduit did.
- Real photography (picsum.photos, from Unsplash photographers) for banners and covers, as Readwise, Whimsical and Mercury do, instead of illustrations.
- Motion: page fade-up, staggered rows, sliding toggles/nav, count-up numbers, hover lift, smooth row expand. All disabled under prefers-reduced-motion.

From looking at 19 real sites: Linear (home + Method), Vercel, Stripe, Tailscale, Raycast, Notion, Slack, Discord, Cal.com, Plausible (site + live dashboard), GitHub Status, Basecamp, HEY, Things, Are.na, Teenage Engineering, Panic, PostHog.

## What real sites do
1. **One idea per screen.** Vercel, Notion, Things and Linear open with one plain sentence and one action. Almost nothing else is above the fold.
2. **Restrained color.** Mostly neutral, with one accent used sparingly: Vercel is black and white, Plausible uses one purple, Tailscale has one red tile in a grey page.
3. **The real product is the visual.** Plausible shows its actual dashboard, and Basecamp and Slack show real screens. There are no abstract blobs or glowing gradients.
4. **Flat dashboards.** Plausible and GitHub Status use white or near-white, hairline borders, almost no shadows, numbers in a row split by thin lines, one chart, and dense plain lists.
5. **One specific quirk, not ten generic effects.** Basecamp has a handwritten annotation, GitHub Status has hard-hat Octocats, Are.na has an a/b/c list, Cal.com puts images inside its headline, and Teenage Engineering uses tiny technical type. Each is memorable because it's the only flourish.
6. **Copy is plain and specific.** For example, Vercel's "For coding agents" and Plausible's "No cookies, just insights", not "Supercharge your workflow ✨".
7. **Small nav and two buttons at most:** one solid primary, one quiet secondary.

## Signs of an AI-generated site (what we're removing)
- Everything wrapped in rounded-2xl cards with soft shadows and gradient fills
- Rows of 4 stat tiles with big numbers that say little
- UPPERCASE LETTER-SPACED labels on every section
- Emoji as icons, pills and badges on every line, pulsing glows
- Every element at the same visual weight, so nothing leads
- Filler taglines and a decorative icon-logo

## Conduit's rules
- Seashell page, Taupe text, Desert Sand primary, Lavender for selection, Smoky Rose only for "live/busy". The logo's navy appears only in the logo.
- Home page = one question + one input, the fleet, and recent activity. Nothing else.
- **The quirk:** the logo's line cutting through the wordmark becomes the fleet. Machines sit on one line, strongest first, and tasks travel along it.
- Hairlines over cards, sentence-case labels, numbers in rows, plain lists and tables.
- Geist for UI, Geist Mono for logs and numbers.

## Light base colors (round 2: Granola, Mercury, Whimsical, Ramp, Readwise, Superlist, Mailchimp, Pitch, Arc, Figma)
These sites avoid a single flat background by layering three light levels: the page, a large inset tinted panel (Readwise's peach, Whimsical's lilac), and white product surfaces on top. Color comes in a few big blocks, never many small cards, and each tint has a job.

| Token | Hex | Job |
|---|---|---|
| `shell` | #FEF5EF | Page background (main) |
| `sand-50` | #F8E8DA | Hero "stage" on Overview; medium-task machines (Arnav) |
| `lav-50` | #E9F0FB | Fleet panel; small-task machines (Randeep, Aarav D) |
| `blush` | #F4E4E5 | Big-task machine (Young) |
| white | #FFFFFF | Content surfaces: inputs, task list, numbers |

Rule: at most three panels per page, rounded-3xl, no borders on tinted panels, no shadows.
