import {scene, h, set, esc, popIn, tick, glow, breathe, span, expo, hash, jolt, HERO} from '../../kit.js';

// A web of neurons in a brain-shaped cloud: cells light up in turn and signals run along the links between them. A big
// count ticks up over it (e.g. "86 billion neurons"); `rate` sets how busy the firing is and `surgeAt` makes the whole
// web flare up at once ("firing right now"), with an optional live chip. Times are seconds from the shot start.
export const meta = {duration: 10};
export const defaults = {
  mode: 'charcoal', count: 70, rate: 1, countAt: .2, countFor: .9, value: 86, unit: 'billion', label: 'NEURONS',
  showCount: true, surgeAt: null, live: '', liveAt: .4, color: null,
};

export function mount(el, props = defaults) {
  const p = {...defaults, ...props}, {root, M} = scene(el, p);
  const accent = p.color || M.hue.orange, cold = M.hue.blueHi;
  const cx = HERO.x, cy = HERO.y - (p.showCount ? 130 : 20), RX = 395, RY = p.showCount ? 290 : 320;
  const halo = glow(root, cx, cy, 1100, `color-mix(in srgb, ${accent} 30%, transparent)`);
  const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1920;
  Object.assign(cv.style, {position: 'absolute', left: 0, top: 0, width: '1080px', height: '1920px'}); root.append(cv);
  const g = cv.getContext('2d');
  // cells: seeded points inside an ellipse (squashed at the bottom-front like a brain's lower edge)
  const N = p.count, nodes = [];
  for (let i = 0; nodes.length < N && i < N * 20; i++) {
    const x = hash(i, 1) * 2 - 1, y = hash(i, 2) * 2 - 1;
    if (x * x + y * y > 1 || (y > .55 && x < -.2)) continue;
    nodes.push({x: cx + x * RX, y: cy + y * RY, r: 6 + hash(i, 3) * 7, ph: hash(i, 4), sp: .6 + hash(i, 5) * .9});
  }
  const links = [];
  nodes.forEach((a, i) => {
    const near = nodes.map((b, j) => ({j, d: Math.hypot(a.x - b.x, a.y - b.y)})).filter(o => o.j > i && o.d < 210).sort((u, v) => u.d - v.d).slice(0, 3);
    for (const o of near) links.push({a: i, b: o.j, ph: hash(i * 31 + o.j, 6), sp: .5 + hash(i * 31 + o.j, 7) * 1.1});
  });
  const num = p.showCount ? h(root, 'c', {left: cx, top: cy + RY + 170, font: '800 200px/1 Inter', letterSpacing: '-.05em', color: M.fieldInk, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums'}) : null;
  const lab = p.showCount ? h(root, 'c', {left: cx, top: cy + RY + 290, font: '600 30px/1 "Inter Tight"', letterSpacing: '.3em', color: M.fieldDim, whiteSpace: 'nowrap'}, esc(p.label)) : null;
  const live = p.live ? h(root, 'c', {left: cx, top: cy + RY + 170, whiteSpace: 'nowrap'},
    `<span class="mn-chip red" style="height:80px;font-size:34px;padding:0 34px"><i class="lv"></i>${esc(p.live)}</span>`) : null;
  const dot = live?.querySelector('.lv');
  return {
    seek(t) {
      const grow = expo(span(t, 0, .7)), surge = p.surgeAt == null ? 0 : Math.max(0, 1 - Math.abs(t - p.surgeAt - .15) / .5) + (t > p.surgeAt ? .35 : 0);
      const rate = p.rate * (1 + surge * 1.5);
      g.clearRect(0, 0, 1080, 1920);
      g.save(); g.translate(cx, cy); g.scale(.85 + .15 * grow, .85 + .15 * grow); g.translate(-cx, -cy);
      g.globalAlpha = grow; g.lineCap = 'round';
      for (const l of links) {
        const A = nodes[l.a], B = nodes[l.b];
        g.strokeStyle = 'rgba(255,255,255,.13)'; g.lineWidth = 3; g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y); g.stroke();
        // a signal runs along the link once per cycle, during the first part of it
        const c = (t * l.sp * rate + l.ph) % 1.6;
        if (c < 1) {
          const x = A.x + (B.x - A.x) * c, y = A.y + (B.y - A.y) * c, x0 = A.x + (B.x - A.x) * Math.max(0, c - .25), y0 = A.y + (B.y - A.y) * Math.max(0, c - .25);
          const grad = g.createLinearGradient(x0, y0, x, y); grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(1, accent);
          g.strokeStyle = grad; g.lineWidth = 5; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x, y); g.stroke();
          g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
        }
      }
      for (const n of nodes) {
        const c = (t * n.sp * rate + n.ph) % 1, fire = c < .18 ? 1 - c / .18 : 0, k = Math.min(1, fire + surge * .6);
        if (k > .02) { g.fillStyle = accent; g.globalAlpha = grow * k * .35; g.beginPath(); g.arc(n.x, n.y, n.r * (2.6 + k * 1.6), 0, 7); g.fill(); }
        g.globalAlpha = grow; g.fillStyle = k > .3 ? '#fff' : cold; g.beginPath(); g.arc(n.x, n.y, n.r * (1 + k * .5), 0, 7); g.fill();
      }
      g.restore();
      set(halo, {opacity: (.35 + .35 * Math.min(1, surge)) * (.75 + .25 * breathe(t, 1.8))});
      if (num) {
        num.innerHTML = t < p.countAt ? '' : `${Math.round(tick(t, p.countAt, p.countFor, p.value))}<span style="font-size:.4em;letter-spacing:0;margin-left:.15em;color:${accent}">${esc(p.unit)}</span>`;
        popIn(num, t, p.countAt, `translate(-50%,-50%) translateX(${jolt(t, p.countAt + p.countFor, 8).toFixed(1)}px)`, {d: .3, from: .9});
        popIn(lab, t, p.countAt + .15, 'translate(-50%,-50%)');
      }
      if (live) { popIn(live, t, p.liveAt, 'translate(-50%,-50%)', {d: .4, from: .6}); set(dot, {opacity: .4 + .6 * (Math.sin(t * 8) > 0 ? 1 : 0)}); }
    },
  };
}
