import {scene, h, set, esc, popIn, glow, breathe, span, expo, ease, back, mix, jolt, HERO} from '../../kit.js';

// A human brain drawn in side view: its outline and folds trace themselves in, the tissue fills with a warm glow, then
// it settles onto a scale pan that dips under it as the weight lands (big number + small unit line under the pan).
// Times are seconds from the shot start.
export const meta = {duration: 10};
export const defaults = {
  mode: 'charcoal', drawAt: 0, drawFor: .9, weighAt: 1.2, value: '3', unit: 'lb', sub: '≈ 1.4 kg', label: 'THE HUMAN BRAIN',
  color: null,
};

// side view, front of the head to the left (viewBox 600 x 480)
const OUTLINE = 'M90 250 C70 160 150 70 270 60 C360 50 450 70 510 130 C560 180 570 250 540 300 C520 335 480 350 440 345 C410 370 360 380 320 365 C280 385 220 385 180 360 C130 350 95 310 90 250 Z';
const CEREBELLUM = 'M432 346 C470 350 520 340 530 370 C535 400 500 420 460 412 C430 405 416 380 432 346 Z';
const STEM = 'M362 372 C366 402 372 432 384 468 L420 468 C410 438 405 405 410 376';
const FOLDS = [
  'M150 200 C190 170 230 190 260 160',
  'M130 270 C170 250 200 280 240 255 C270 235 300 260 330 240',
  'M285 105 C305 150 282 190 312 222 C332 246 322 282 352 304',
  'M360 100 C390 130 420 120 452 150',
  'M378 190 C410 210 450 195 492 222',
  'M200 322 C250 302 300 332 360 312 C400 300 430 322 472 302',
  'M220 120 C240 140 220 160 246 182',
  'M420 262 C450 252 480 272 512 256',
  'M175 135 C200 150 215 130 240 92',
  'M455 365 C475 372 500 368 518 380',
  'M445 390 C470 396 495 392 512 400',
];

export function mount(el, props = defaults) {
  const p = {...defaults, ...props}, {root, M} = scene(el, p);
  const accent = p.color || M.hue.orange, ink = M.fieldInk;
  const BW = 680, BH = BW * 480 / 600, by = HERO.y - 170;
  const halo = glow(root, HERO.x, by, 980, `color-mix(in srgb, ${accent} 40%, transparent)`);
  const brain = h(root, 'c', {left: HERO.x, top: by, width: BW, height: BH},
    `<svg width="${BW}" height="${BH}" viewBox="0 0 600 480">
      <defs><radialGradient id="bw-g" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="${accent}" stop-opacity=".95"/><stop offset="1" stop-color="${accent}" stop-opacity=".45"/></radialGradient></defs>
      <path class="fill" d="${OUTLINE} ${CEREBELLUM}" fill="url(#bw-g)" opacity="0"/>
      <path class="fill" d="${STEM} Z" fill="${accent}" opacity="0"/>
      ${[OUTLINE, CEREBELLUM, STEM, ...FOLDS].map((d, i) => `<path class="ln" d="${d}" fill="none" stroke="${ink}" stroke-width="${i < 3 ? 9 : 7}" stroke-linecap="round" stroke-linejoin="round" pathLength="1000" stroke-dasharray="1000 1000" stroke-dashoffset="1000"/>`).join('')}
    </svg>`);
  const fills = [...brain.querySelectorAll('.fill')], lns = [...brain.querySelectorAll('.ln')];
  // the scale: a pan on a short post, and a base
  const panY = by + BH / 2 + 10;
  const pan = h(root, 'c', {left: HERO.x, top: panY, width: 640, height: 26, borderRadius: 999, background: M.card, boxShadow: M.shadow});
  const post = h(root, 'a', {left: HERO.x - 14, top: panY + 12, width: 28, height: 120, borderRadius: 8, background: M.raised});
  const base = h(root, 'c', {left: HERO.x, top: panY + 140, width: 360, height: 34, borderRadius: 18, background: M.card, boxShadow: M.shadow});
  const num = h(root, 'c', {left: HERO.x, top: panY + 250, font: '800 220px/1 Inter', letterSpacing: '-.05em', color: ink, whiteSpace: 'nowrap'},
    `${esc(p.value)}<span style="font-size:.42em;letter-spacing:0;margin-left:.12em;color:${accent}">${esc(p.unit)}</span>`);
  const sub = h(root, 'c', {left: HERO.x, top: panY + 370, font: '500 34px/1 "JetBrains Mono"', color: M.fieldDim, whiteSpace: 'nowrap'}, esc(p.sub));
  const label = p.label ? h(root, 'c', {left: HERO.x, top: by - BH / 2 - 40, font: '600 28px/1 "Inter Tight"', letterSpacing: '.3em', color: M.fieldDim, whiteSpace: 'nowrap'}, esc(p.label)) : null;
  return {
    seek(t) {
      const n = lns.length;
      lns.forEach((ln, i) => {
        const at = p.drawAt + (i < 3 ? 0 : .25 + (i - 3) / n * p.drawFor * .6);
        ln.setAttribute('stroke-dashoffset', String(1000 * (1 - expo(span(t, at, p.drawFor * (i < 3 ? 1 : .55))))));
      });
      const f = ease(span(t, p.drawAt + p.drawFor * .5, .6));
      fills.forEach(x => x.setAttribute('opacity', (f * .9).toFixed(3)));
      // the weight lands: brain drops a little onto the pan, the pan dips and springs back
      const land = span(t, p.weighAt - .25, .25), dip = t < p.weighAt ? 0 : 26 * Math.exp(-(t - p.weighAt) * 6) * Math.cos((t - p.weighAt) * 16);
      const bob = Math.sin(t * 1.6) * 6 * (1 - land);
      set(brain, {opacity: 1, transform: `translate(-50%,-50%) translateY(${(mix(-40, 0, back(land)) + bob + Math.max(0, dip)).toFixed(1)}px) scale(${(1 + .015 * breathe(t, 2.4)).toFixed(4)})`});
      set(pan, {transform: `translate(-50%,-50%) translateY(${dip.toFixed(1)}px)`});
      set(post, {opacity: Math.min(1, t * 4)}); set(base, {opacity: Math.min(1, t * 4)});
      set(halo, {opacity: (.35 + .45 * f) * (.75 + .25 * breathe(t, 2.2))});
      popIn(num, t, p.weighAt, `translate(-50%,-50%) translateX(${jolt(t, p.weighAt, 8).toFixed(1)}px)`, {d: .4, from: .6});
      popIn(sub, t, p.weighAt + .2, 'translate(-50%,-50%)');
      if (label) popIn(label, t, p.drawAt + .1, 'translate(-50%,-50%)');
    },
  };
}
