import {scene, h, set, esc, popIn, tick, glow, breathe, span, expo, jolt, icon, HERO} from '../../kit.js';

// A body's energy as a full ring: the brain's share sweeps round in the accent colour while the percentage ticks up in
// the middle; a chip under it compares that with a much smaller share of something else (e.g. body weight).
// Times are seconds from the shot start.
export const meta = {duration: 10};
export const defaults = {
  mode: 'charcoal', value: 20, label: 'OF YOUR ENERGY', popAt: 0, fillAt: .3, fillFor: 1, compare: 'only 2% of your weight', compareAt: 1.4,
  slice: 'BRAIN', rest: 'REST OF BODY', color: null,
};

export function mount(el, props = defaults) {
  const p = {...defaults, ...props}, {root, M} = scene(el, p);
  const accent = p.color || M.hue.orange, R = 300, cy = HERO.y + 20, C2 = 2 * Math.PI * R, S = 2 * R + 200;
  const halo = glow(root, HERO.x, cy, 1000, `color-mix(in srgb, ${accent} 35%, transparent)`);
  const ring = h(root, 'c', {left: HERO.x, top: cy, width: S, height: S},
    `<svg width="${S}" height="${S}" viewBox="${-S / 2} ${-S / 2} ${S} ${S}">
      <circle r="${R}" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="64"/>
      <circle class="val" r="${R}" fill="none" stroke="${accent}" stroke-width="64" stroke-dasharray="0 ${C2}" transform="rotate(-90)"/>
    </svg>`);
  const val = ring.querySelector('.val');
  const num = h(root, 'c', {left: HERO.x, top: cy - 20, font: '800 230px/1 Inter', letterSpacing: '-.05em', color: M.fieldInk, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums'});
  const lab = h(root, 'c', {left: HERO.x, top: cy + 120, font: '600 28px/1 "Inter Tight"', letterSpacing: '.28em', color: M.fieldDim, whiteSpace: 'nowrap'}, esc(p.label));
  // slice labels outside the ring: the brain's slice top-right, the rest bottom-left
  const tag = (txt, x, y, hot) => h(root, 'c', {left: x, top: y, font: '700 30px/1 Inter', letterSpacing: '.12em', color: hot ? accent : M.fieldDim, whiteSpace: 'nowrap'}, esc(txt));
  const a = (p.value / 100 * 360 / 2 - 90) * Math.PI / 180;
  const brainTag = tag(p.slice, HERO.x + Math.cos(a) * (R + 110), cy + Math.sin(a) * (R + 90), true);
  const restTag = tag(p.rest, HERO.x - 160, cy + R + 85, false);
  const cmp = p.compare ? h(root, 'c', {left: HERO.x, top: cy + R + 190, whiteSpace: 'nowrap'},
    `<span class="mn-chip plain" style="height:76px;font-size:32px;padding:0 32px;letter-spacing:.01em;font-weight:600">${icon('bolt', 30, accent) || ''}${esc(p.compare)}</span>`) : null;
  return {
    seek(t) {
      const f = expo(span(t, p.fillAt, p.fillFor)) * p.value / 100;
      popIn(ring, t, p.popAt, `translate(-50%,-50%) rotate(${((1 - expo(span(t, p.popAt, .6))) * -30).toFixed(2)}deg)`, {d: .5, from: .8});
      val.setAttribute('stroke-dasharray', `${(C2 * f).toFixed(1)} ${C2.toFixed(1)}`);
      num.innerHTML = t < p.fillAt ? '' : `${Math.round(tick(t, p.fillAt, p.fillFor, p.value))}<span style="font-size:.45em;color:${accent};letter-spacing:0">%</span>`;
      popIn(num, t, p.fillAt, `translate(-50%,-50%) translateX(${jolt(t, p.fillAt + p.fillFor, 8).toFixed(1)}px)`, {d: .3, from: .9});
      popIn(lab, t, p.fillAt + .1, 'translate(-50%,-50%)');
      popIn(brainTag, t, p.fillAt + p.fillFor * .7, 'translate(-50%,-50%)', {d: .35, from: .6});
      popIn(restTag, t, p.fillAt + p.fillFor * .9, 'translate(-50%,-50%)');
      if (cmp) popIn(cmp, t, p.compareAt, 'translate(-50%,-50%)', {d: .4, from: .6});
      set(halo, {opacity: (.3 + .5 * expo(span(t, p.fillAt, p.fillFor))) * (.75 + .25 * breathe(t, 2))});
    },
  };
}
