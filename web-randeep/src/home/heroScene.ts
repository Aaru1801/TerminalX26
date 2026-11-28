import Lenis from 'lenis';

/*
 * The home page's scroll moment, drawn in SVG and driven by one rAF loop:
 * a spoken task folds into a paper plane, loops along an inked swirl to the MC,
 * splits into three slips that land on the machines that fit them, and gets ticked off.
 * Everything is written straight to the DOM; nothing goes through React state.
 */

// ---------------------------------------------------------------
// Words in the drawing (placeholder timings, for the illustration)
// ---------------------------------------------------------------
type SubWords = { name: string; short: string; power: number; slip: string | null; doing?: string; done?: string; idle?: string };

const CONTENT = {
  said: ['hey conduit, cut the', 'launch video, caption it', 'and send it to the team'],
  listening: 'listening…',
  sent: 'sent ↗',
  allDone: 'all done ✓',
  mc: { name: 'Aarav B · Master', task: ['cut the launch video,', 'caption it, send it', 'to the team'] },
  subs: [
    { name: 'Young · Sub 1', short: 'Young · S1', power: 4, slip: 'BT · render video', doing: 'rendering|the video…', done: 'done|6m 12s' },
    { name: 'Arnav · Sub 2', short: 'Arnav · S2', power: 3, slip: 'MT · captions', doing: 'writing|captions…', done: 'done|1m 48s' },
    { name: 'Randeep · Sub 3', short: 'Randeep · S3', power: 2, slip: null, idle: 'free|on standby' },
    { name: 'Aarav D · Sub 4', short: 'Aarav D · S4', power: 1, slip: 'ST · email team', doing: 'emailing|the team…', done: 'sent|9s' },
  ] as SubWords[],
  hint: 'scroll, and watch it travel',
};

// ---------------------------------------------------------------
// Two drawings: desktop (1440×900) and phone (390×844)
// ---------------------------------------------------------------
type Box = { x: number; y: number; w: number; h: number; rot: number };
type Layout = {
  vb: [number, number];
  phone: { x: number; y: number; w: number; h: number; r: number };
  bubble: { x: number; y: number; w: number; h: number; tail: [number, number] };
  swirl: string;
  mc: Box;
  subs: Box[];
  f: { hand: number; said: number; lbl: number; status: number; tag: number; slip: number; hint: number };
  slip: { w: number; h: number };
  plane: number;
  hint: [number, number];
  short: boolean;
};

const LAYOUT: Record<'d' | 'm', Layout> = {
  d: {
    vb: [1440, 900],
    phone: { x: 108, y: 586, w: 126, h: 238, r: 24 },
    bubble: { x: 262, y: 690, w: 318, h: 126, tail: [238, 724] },
    swirl: 'M232 596 C 290 536, 384 552, 402 606 C 418 656, 352 684, 338 632 C 324 574, 444 534, 540 566 C 634 598, 646 664, 594 654 C 540 644, 596 520, 718 500 C 832 482, 874 560, 832 582 C 788 604, 768 520, 840 452 C 902 392, 978 300, 1054 262',
    mc: { x: 1062, y: 118, w: 270, h: 214, rot: -3 },
    subs: [
      { x: 696, y: 650, w: 146, h: 152, rot: -4 },
      { x: 866, y: 660, w: 146, h: 152, rot: 2.5 },
      { x: 1036, y: 648, w: 146, h: 152, rot: -1.5 },
      { x: 1206, y: 658, w: 146, h: 152, rot: 3 },
    ],
    f: { hand: 25, said: 25, lbl: 11.5, status: 25, tag: 19, slip: 22, hint: 24 },
    slip: { w: 168, h: 38 },
    plane: 1.15,
    hint: [720, 872],
    short: false,
  },
  m: {
    vb: [390, 844],
    phone: { x: 20, y: 690, w: 78, h: 142, r: 15 },
    bubble: { x: 112, y: 742, w: 262, h: 88, tail: [100, 760] },
    swirl: 'M64 684 C 34 640, 46 596, 92 600 C 140 604, 138 660, 104 656 C 68 652, 56 566, 112 536 C 164 508, 184 560, 152 572 C 112 588, 86 506, 128 468 C 156 442, 172 430, 198 432',
    mc: { x: 202, y: 382, w: 172, h: 138, rot: -3 },
    subs: [
      { x: 200, y: 538, w: 84, h: 92, rot: -4 },
      { x: 292, y: 544, w: 84, h: 92, rot: 3 },
      { x: 202, y: 640, w: 84, h: 92, rot: 2 },
      { x: 292, y: 644, w: 84, h: 92, rot: -3 },
    ],
    f: { hand: 16, said: 16.5, lbl: 6.6, status: 15, tag: 12, slip: 13.5, hint: 16 },
    slip: { w: 100, h: 24 },
    plane: 0.7,
    hint: [96, 470],
    short: true,
  },
};

// The scroll, in windows of progress
// 0.00–0.05  hold: the phone is listening, the words sit in the bubble
// 0.05–0.48  the words fold into a plane that loops along the swirl to the MC
// 0.46–0.58  the MC writes the task down
// 0.56–0.66  the MC circles it: BT, MT, ST
// 0.64–0.84  three slips slide down to the machines that fit them
// 0.80–0.94  each machine ticks its slip off
// 0.86–0.96  "done" gets highlighted in the headline
const BEATS = {
  fly: [0.05, 0.48],
  write: [0.46, 0.58],
  size: [0.56, 0.66],
  slips: [0.64, 0.84],
  done: [0.8, 0.94],
  hl: [0.86, 0.96],
} as const;

// ---------------------------------------------------------------
// Math
// ---------------------------------------------------------------
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const range = (v: number, w: readonly [number, number]) => clamp((v - w[0]) / (w[1] - w[0]));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const smooth = (t: number) => t * t * (3 - 2 * t);

// ---------------------------------------------------------------
// Drawing helpers (strings)
// ---------------------------------------------------------------
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** A line of text that "writes in" left to right behind a clip. */
function written(id: string, text: string, x: number, y: number, size: number) {
  return `<clipPath id="${id}"><rect data-clip="${id}" x="${x - 4}" y="${y - size * 1.1}" width="0" height="${size * 1.6}"/></clipPath>
    <text class="hand" x="${x}" y="${y}" font-size="${size}" clip-path="url(#${id})" data-wtext="${id}">${esc(text)}</text>`;
}
/** Slightly wonky hand-drawn rectangle, with a second pen pass along the top. */
function sketchRect(x: number, y: number, w: number, h: number, j = 2.2) {
  const a = (n: number) => Math.sin(n * 12.9898 + x * 0.37 + y * 0.11) * j;
  return `M${x + a(1)} ${y + a(2)} L${x + w + a(3)} ${y + a(4)} L${x + w + a(5)} ${y + h + a(6)} L${x + a(7)} ${y + h + a(8)} Z`
    + ` M${x + 6 + a(9)} ${y - 1 + a(10)} L${x + w - 3 + a(11)} ${y + 1.5 + a(12)}`;
}
/** Hand-drawn loop around a word. */
function ring(cx: number, cy: number, rx: number, ry: number) {
  return `M${cx - rx * 0.2} ${cy - ry * 1.02} C ${cx + rx * 1.1} ${cy - ry * 1.12}, ${cx + rx * 1.12} ${cy + ry * 1.05}, ${cx - rx * 0.1} ${cy + ry} C ${cx - rx * 1.15} ${cy + ry * 0.95}, ${cx - rx * 1.05} ${cy - ry * 1.1}, ${cx + rx * 0.35} ${cy - ry * 1.08}`;
}

function build(L: Layout) {
  const f = L.f;
  const s = L.short;
  const P = L.phone, B = L.bubble, M = L.mc;
  const sw = s ? 2.2 : 3.2; // ink weight
  let out = '<defs>';

  // three seeds of the same wobble, swapped to make the ink "boil"
  for (let i = 0; i < 3; i++) {
    out += `<filter id="boil${i}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="${s ? 0.06 : 0.035}" numOctaves="2" seed="${i * 7 + 3}"/><feDisplacementMap in="SourceGraphic" scale="${s ? 2.2 : 3.4}" xChannelSelector="R" yChannelSelector="G"/></filter>`;
  }
  out += '</defs>';

  // the swirl (drawn by scroll)
  out += `<path class="line wob" id="swirl" d="${L.swirl}" stroke-width="${sw}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>`;

  // phone
  out += `<g>
    <rect x="${P.x + 5}" y="${P.y + 7}" width="${P.w}" height="${P.h}" rx="${P.r}" fill="rgba(31,28,23,.08)"/>
    <rect x="${P.x}" y="${P.y}" width="${P.w}" height="${P.h}" rx="${P.r}" class="paper"/>
    <rect class="line wob" x="${P.x}" y="${P.y}" width="${P.w}" height="${P.h}" rx="${P.r}" stroke-width="${sw}"/>
    <rect class="line wob" x="${P.x + P.w * 0.1}" y="${P.y + P.h * 0.1}" width="${P.w * 0.8}" height="${P.h * 0.74}" rx="${P.r * 0.45}" stroke-width="${sw * 0.55}"/>
    <path class="line" d="M${P.x + P.w * 0.4} ${P.y + P.h * 0.055} H${P.x + P.w * 0.6}" stroke-width="${sw * 0.8}"/>
    <path class="line" d="M${P.x + P.w * 0.38} ${P.y + P.h * 0.92} H${P.x + P.w * 0.62}" stroke-width="${sw * 0.8}"/>
    <g class="wave" id="wave">`;
  const bars = 7, bw = P.w * 0.055, gap = P.w * 0.085, cx0 = P.x + P.w / 2 - ((bars - 1) * gap) / 2;
  const hs = [0.35, 0.6, 0.9, 1, 0.75, 0.5, 0.3];
  for (let i = 0; i < bars; i++) {
    const h = P.h * 0.26 * hs[i];
    out += `<rect x="${cx0 + i * gap - bw / 2}" y="${P.y + P.h * 0.44 - h / 2}" width="${bw}" height="${h}" rx="${bw / 2}" class="inkfill"/>`;
  }
  out += `</g>
    <text class="hand mute" id="phone-label" x="${P.x + P.w / 2}" y="${P.y + P.h * 0.72}" font-size="${f.hand * 0.78}" text-anchor="middle">${CONTENT.listening}</text>
  </g>`;

  // speech bubble with the words
  const [tx, ty] = B.tail;
  const bubble = `M${B.x + 18} ${B.y} H${B.x + B.w - 18} Q${B.x + B.w} ${B.y} ${B.x + B.w} ${B.y + 18} V${B.y + B.h - 18} Q${B.x + B.w} ${B.y + B.h} ${B.x + B.w - 18} ${B.y + B.h} H${B.x + 18} Q${B.x} ${B.y + B.h} ${B.x} ${B.y + B.h - 18} V${B.y + 46} L${tx} ${ty} L${B.x} ${B.y + 26} V${B.y + 18} Q${B.x} ${B.y} ${B.x + 18} ${B.y} Z`;
  out += `<g id="bubble"><path d="${bubble}" class="paper"/><path class="line wob" d="${bubble}" stroke-width="${sw * 0.7}"/>`;
  CONTENT.said.forEach((t, i) => {
    out += `<text class="hand" x="${B.x + (s ? 12 : 22)}" y="${B.y + (s ? 25 : 38) + i * f.said * 1.08}" font-size="${f.said}">${esc(t)}</text>`;
  });
  out += '</g>';

  // a note: paper, tape, sketched outline
  const note = (n: Box, header: string, inner: string) => {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
    const tw = Math.min(n.w * 0.42, s ? 40 : 76), th = s ? 11 : 20;
    return `<g transform="rotate(${n.rot} ${cx} ${cy})">
      <rect x="${n.x + (s ? 3 : 6)}" y="${n.y + (s ? 4 : 8)}" width="${n.w}" height="${n.h}" rx="3" fill="rgba(31,28,23,.09)"/>
      <rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="3" class="paper"/>
      <path class="line wob" d="${sketchRect(n.x, n.y, n.w, n.h, s ? 1.2 : 2.2)}" stroke-width="${sw * 0.62}"/>
      <rect x="${cx - tw / 2}" y="${n.y - th * 0.55}" width="${tw}" height="${th}" class="tape" transform="rotate(${-n.rot * 1.6 - 3} ${cx} ${n.y})"/>
      <text class="lbl" x="${n.x + (s ? 7 : 14)}" y="${n.y + (s ? 17 : 32)}" font-size="${f.lbl}">${esc(header)}</text>
      ${inner}
    </g>`;
  };

  // master computer note
  const mcPad = s ? 9 : 16;
  let mcInner = '';
  CONTENT.mc.task.forEach((t, i) => {
    mcInner += written(`w${i}`, t, M.x + mcPad, M.y + (s ? 42 : 72) + i * f.hand * 1.08, f.hand);
  });
  const tagY = M.y + M.h - (s ? 16 : 28);
  ['BT', 'MT', 'ST'].forEach((t, i) => {
    const x = M.x + mcPad + 10 + i * (s ? 44 : 78);
    mcInner += `<text class="tag" x="${x}" y="${tagY}" font-size="${f.tag}" data-tag="${i}" opacity="0">${t}</text>`;
    mcInner += `<path class="line wob" d="${ring(x + f.tag * 0.62, tagY - f.tag * 0.34, f.tag * 1.05, f.tag * 0.72)}" stroke-width="${sw * 0.55}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" data-ring="${i}"/>`;
  });
  out += note(M, CONTENT.mc.name, mcInner);

  // machine notes
  L.subs.forEach((n, i) => {
    const d = CONTENT.subs[i];
    const pad = s ? 7 : 14;
    let inner = '';
    // strength bars, bottom left: how much work this machine can take
    for (let b = 0; b < 4; b++) {
      const bh = (s ? 3 : 5) + b * (s ? 1.8 : 3.2);
      const bx = n.x + pad + b * (s ? 4.2 : 7.5);
      const by = n.y + n.h - (s ? 8 : 16) - bh;
      inner += `<rect x="${bx}" y="${by}" width="${s ? 2.6 : 4.6}" height="${bh}" rx="1" class="${b < d.power ? 'inkfill' : 'inkfaint'}"/>`;
    }
    const [l0, l1] = (d.idle || 'idle|waiting').split('|');
    inner += `<text class="hand" x="${n.x + pad}" y="${n.y + (s ? 42 : 76)}" font-size="${f.status}" data-status="${i}"><tspan x="${n.x + pad}">${esc(l0)}</tspan><tspan x="${n.x + pad}" dy="${f.status * 1.02}">${esc(l1)}</tspan></text>`;
    // tick on a lime blob
    const kx = n.x + n.w - (s ? 22 : 40), ky = n.y + n.h - (s ? 20 : 36);
    inner += `<circle cx="${kx + (s ? 6 : 11)}" cy="${ky + (s ? 2 : 4)}" r="${s ? 11 : 20}" class="limefill" data-blob="${i}" transform="scale(0)" style="transform-box:fill-box;transform-origin:center"/>`;
    inner += `<path class="line wob" d="M${kx - (s ? 3 : 5)} ${ky} l${s ? 6 : 11} ${s ? 7 : 12} l${s ? 12 : 21} -${s ? 17 : 30}" stroke-width="${sw * 0.95}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" data-tick="${i}"/>`;
    out += note(n, s ? d.short : d.name, inner);
  });

  // slips, one per task
  CONTENT.subs.forEach((d, i) => {
    if (!d.slip) return;
    const { w, h } = L.slip;
    out += `<g data-slip="${i}" opacity="0">
      <rect x="${-w / 2 + 3}" y="${-h / 2 + 4}" width="${w}" height="${h}" fill="rgba(31,28,23,.12)"/>
      <rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" class="paper"/>
      <path class="line wob" d="${sketchRect(-w / 2, -h / 2, w, h, s ? 0.8 : 1.5)}" stroke-width="${sw * 0.55}"/>
      <text class="hand" x="0" y="${h * 0.2}" font-size="${f.slip}" text-anchor="middle">${esc(d.slip)}</text>
    </g>`;
  });

  // paper plane
  out += `<g id="plane" opacity="0"><g transform="scale(${L.plane})">
    <path d="M-17 -10 L20 0 L-17 11 L-9 0 Z" class="paper line" stroke-width="2.4"/>
    <path d="M-9 0 L20 0 M-9 0 L-12 12" class="line" stroke-width="1.8"/>
  </g></g>`;

  // scroll hint
  const hx = L.hint[0] + (s ? 88 : 150), hy = L.hint[1];
  out += `<g id="hint"><text class="hand mute" x="${L.hint[0]}" y="${hy}" font-size="${f.hint}" text-anchor="middle">${CONTENT.hint}</text>
    <path class="line mute-line" d="M${hx} ${hy - 14} c 10 6, 12 16, 4 26 M${hx + 4} ${hy + 12} l -7 -3 M${hx + 4} ${hy + 12} l 2 -8" stroke-width="${s ? 1.4 : 2}"/></g>`;

  return out;
}

// ---------------------------------------------------------------
// Mount, measure, drive
// ---------------------------------------------------------------
export function startHero(root: HTMLElement): () => void {
  const stage = root.querySelector<HTMLElement>('[data-stage]')!;
  const frame = root.querySelector<HTMLElement>('[data-frame]')!;
  const svg = root.querySelector<SVGSVGElement>('[data-scene]')!;
  const hl = root.querySelector<HTMLElement>('[data-hl]')!;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  type Els = {
    swirl: SVGPathElement; len: number; plane: SVGGElement; wave: SVGGElement; phoneLabel: SVGTextElement;
    hint: SVGGElement; bubble: SVGGElement; mcLines: SVGTextElement[]; tags: SVGTextElement[]; rings: SVGPathElement[];
    ticks: SVGPathElement[]; blobs: SVGCircleElement[]; status: SVGTextElement[]; slips: (SVGGElement | null)[];
    state: number[]; sent: number;
  };
  let mode: 'd' | 'm' | null = null;
  let L: Layout = LAYOUT.d;
  let E: Els | null = null;
  let last = -1;

  const pickMode = () => (innerWidth < 760 || innerWidth / innerHeight < 0.8 ? 'm' : 'd');

  function mount() {
    const next = pickMode();
    if (next === mode) return;
    mode = next;
    L = LAYOUT[mode];
    frame.classList.toggle('is-m', mode === 'm');
    svg.setAttribute('viewBox', `0 0 ${L.vb[0]} ${L.vb[1]}`);
    svg.innerHTML = build(L);
    const q = <T extends Element>(sel: string) => svg.querySelector<T>(sel)!;
    const qa = <T extends Element>(sel: string) => [...svg.querySelectorAll<T>(sel)];
    const swirl = q<SVGPathElement>('#swirl');
    E = {
      swirl, len: swirl.getTotalLength(),
      plane: q('#plane'), wave: q('#wave'), phoneLabel: q('#phone-label'), hint: q('#hint'), bubble: q('#bubble'),
      mcLines: qa('[data-wtext]'), tags: qa('[data-tag]'), rings: qa('[data-ring]'),
      ticks: qa('[data-tick]'), blobs: qa('[data-blob]'), status: qa('[data-status]'),
      slips: CONTENT.subs.map((_, i) => svg.querySelector<SVGGElement>(`[data-slip="${i}"]`)),
      state: CONTENT.subs.map(() => -1), sent: -1,
    };
    measure();
  }

  // clip rects need the text's real width, which needs the font
  function measure() {
    if (!E) return;
    E.mcLines.forEach((t) => {
      const r = svg.querySelector<SVGRectElement>(`[data-clip="${t.dataset.wtext}"]`)!;
      const bb = t.getBBox();
      r.setAttribute('x', String(bb.x - 4));
      r.dataset.w = String(bb.width + 10);
    });
    last = -1;
  }

  // slip route: from the MC's bottom edge, swooping down to its machine
  function slipPos(i: number, k: number) {
    const M = L.mc, n = L.subs[i];
    const x0 = M.x + M.w * (0.3 + 0.2 * [0, 1, 0, 2][i]), y0 = M.y + M.h * 0.9;
    const x2 = n.x + n.w / 2, y2 = n.y + n.h * 0.55;
    const x1 = lerp(x0, x2, 0.15) - (L.short ? 20 : 50), y1 = lerp(y0, y2, 0.1) + (L.short ? 10 : 40);
    const u = 1 - k;
    return [u * u * x0 + 2 * u * k * x1 + k * k * x2, u * u * y0 + 2 * u * k * y1 + k * k * y2];
  }

  function setStatus(e: Els, i: number, st: number) {
    if (e.state[i] === st) return;
    e.state[i] = st;
    const d = CONTENT.subs[i];
    const txt = d.idle ? d.idle : st === 0 ? 'idle|waiting' : st === 1 ? d.doing! : d.done!;
    const [a, b] = txt.split('|');
    const t = e.status[i];
    t.children[0].textContent = a;
    t.children[1].textContent = b;
    t.style.opacity = st === 2 ? '.62' : '1';
  }

  function render(p: number) {
    const e = E;
    if (!e) return;
    e.hint.style.opacity = String(1 - range(p, [0, 0.04]));

    // phone + bubble
    const fly = range(p, BEATS.fly);
    const sent = fly > 0.02 ? (p > BEATS.done[1] ? 2 : 1) : 0;
    if (sent !== e.sent) {
      e.sent = sent;
      e.wave.style.display = sent ? 'none' : '';
      e.phoneLabel.textContent = [CONTENT.listening, CONTENT.sent, CONTENT.allDone][sent];
    }
    e.bubble.style.opacity = String(1 - 0.55 * range(p, [0.1, 0.3]));

    // swirl + plane
    const k = smooth(fly);
    e.swirl.style.strokeDashoffset = String(1 - k);
    if (fly <= 0 || fly >= 1) e.plane.setAttribute('opacity', fly >= 1 ? String(1 - range(p, [BEATS.fly[1], BEATS.fly[1] + 0.03])) : '0');
    else e.plane.setAttribute('opacity', String(range(fly, [0, 0.04])));
    const at = clamp(k, 0.002, 1) * e.len;
    const a = e.swirl.getPointAtLength(Math.max(0, at - 2));
    const b = e.swirl.getPointAtLength(at);
    e.plane.setAttribute('transform', `translate(${b.x} ${b.y}) rotate(${(Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI})`);

    // the MC writes it down
    const w = range(p, BEATS.write);
    e.mcLines.forEach((t, i) => {
      const r = svg.querySelector<SVGRectElement>(`[data-clip="${t.dataset.wtext}"]`)!;
      r.setAttribute('width', String((Number(r.dataset.w) || 0) * clamp(w * e.mcLines.length - i)));
    });

    // the MC sizes it
    const sz = range(p, BEATS.size);
    e.tags.forEach((t, i) => {
      const v = clamp(sz * 3 - i);
      t.setAttribute('opacity', String(easeOut(clamp(v * 2))));
      e.rings[i].style.strokeDashoffset = String(1 - easeOut(v));
    });

    // slips travel, machines pick them up, then tick them off
    const sl = range(p, BEATS.slips);
    const dn = range(p, BEATS.done);
    let order = 0;
    CONTENT.subs.forEach((d, i) => {
      if (!d.slip) return setStatus(e, i, 0);
      const j = order++;
      const v = clamp(sl * 1.6 - j * 0.3); // staggered, each takes ~60% of the window
      const g = e.slips[i]!;
      if (v <= 0 || v >= 1) g.setAttribute('opacity', '0');
      else {
        const t = smooth(v);
        const [x, y] = slipPos(i, t);
        const sc = lerp(1, 0.55, range(t, [0.65, 1]));
        const rot = Math.sin(t * Math.PI * 2) * 9 - 4;
        g.setAttribute('opacity', String(range(v, [0, 0.08]) * (1 - range(v, [0.9, 1]))));
        g.setAttribute('transform', `translate(${x} ${y}) rotate(${rot}) scale(${sc})`);
      }
      const t = easeOut(clamp(dn * 1.5 - j * 0.25));
      e.ticks[i].style.strokeDashoffset = String(1 - t);
      e.blobs[i].setAttribute('transform', `scale(${easeOut(clamp(t * 1.4))})`);
      setStatus(e, i, t > 0.35 ? 2 : v >= 0.9 ? 1 : 0);
    });

    // the payoff in the headline
    hl.style.transform = `scaleX(${easeOut(range(p, BEATS.hl))}) rotate(-1.6deg)`;
  }

  // one loop for the page
  const lenis = reduced ? null : new Lenis({ lerp: 0.09, smoothWheel: true, wheelMultiplier: 0.9 });
  const progress = () => {
    const r = stage.getBoundingClientRect();
    return { p: clamp(-r.top / Math.max(1, r.height - innerHeight)), r };
  };
  let raf = 0;
  const loop = (time: number) => {
    lenis?.raf(time);
    const { p, r } = progress();
    if (r.bottom > 0 && r.top < innerHeight && Math.abs(p - last) > 0.00005) {
      last = p;
      render(p);
    }
    raf = requestAnimationFrame(loop);
  };

  mount();
  render(progress().p);
  raf = requestAnimationFrame(loop);
  let alive = true;
  document.fonts?.ready.then(() => alive && measure());
  const onResize = () => { mount(); last = -1; };
  addEventListener('resize', onResize);

  // the ink boils: swap between three wobble seeds, like redrawn animation frames
  let seed = 0;
  const boil = reduced ? 0 : window.setInterval(() => {
    seed = (seed + 1) % 3;
    root.style.setProperty('--boil', `url(#boil${seed})`);
  }, 150);

  // in-page links glide through Lenis
  const onClick = (ev: MouseEvent) => {
    const a = (ev.target as Element).closest<HTMLAnchorElement>('a[data-glide]');
    if (!a) return;
    const t = root.querySelector<HTMLElement>(a.dataset.glide!);
    if (!t) return;
    ev.preventDefault();
    if (lenis) lenis.scrollTo(t, { duration: 1.6 });
    else t.scrollIntoView();
  };
  root.addEventListener('click', onClick);

  // quiet reveals below the stage
  const io = new IntersectionObserver((es) => es.forEach((en) => {
    if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }), { threshold: 0.2 });
  root.querySelectorAll<HTMLElement>('.reveal').forEach((el, i) => { el.style.transitionDelay = `${(i % 4) * 90}ms`; io.observe(el); });

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    window.clearInterval(boil);
    removeEventListener('resize', onResize);
    root.removeEventListener('click', onClick);
    io.disconnect();
    lenis?.destroy();
  };
}
