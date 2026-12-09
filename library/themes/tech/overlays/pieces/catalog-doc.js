import {C, stage, glass, label, mono, span, snap, glide, clamp, mixHex} from '../../kit.js';

// A document writing itself, full frame: a pale page on the dark desk with a title, a "writing…" chip, and one row
// per field of a video catalog. Each row's label lands at its `at` (seconds from the overlay's start) and its value
// types in after it, with the accent caret. The label column runs down the left edge and the values down the right
// edge, so a row still reads beside a person standing in the middle ("behind": "person").
// `bottom` (frame px) is where the last row must end: keep it above the captions (e.g. 1480) so they read on clear page.
// Props: title, sub, rows [{label, value, at}], writingAt, bottom.
export const meta = {duration: 8, live: true};
export const defaults = {title: 'Video catalog', sub: 'written by Claude',
  rows: [{label: 'Video name', value: 'VID_2024_0905', at: .4}, {label: 'Category', value: 'Talking head', at: 1}, {label: 'Duration', value: '0:42', at: 1.6}],
  writingAt: 0, bottom: 1700};

export function mount(el, props = defaults) {
  const p = {...defaults, ...props}, st = stage(el, {mode: 'overlay'}), {W, H} = st, ink = '#15161b', dim = '#6b6e7c';
  st.back.append('rect').attr('width', W).attr('height', H).attr('fill', '#0e0f13');
  st.back.append('ellipse').attr('cx', W * .5).attr('cy', H * .3).attr('rx', W).attr('ry', H * .4).attr('fill', mixHex(C.accent, '#0e0f13', .8)).attr('opacity', .8);
  // the page
  const page = st.root.append('g');
  page.append('rect').attr('x', 24).attr('y', 150).attr('width', W - 48).attr('height', H + 60).attr('rx', 28).attr('fill', '#000').attr('opacity', .5).attr('filter', st.url('drop'));
  page.append('rect').attr('x', 18).attr('y', 140).attr('width', W - 36).attr('height', H + 60).attr('rx', 28).attr('fill', C.bone ?? '#e4e6ee');
  page.append('rect').attr('x', 18).attr('y', 140).attr('width', W - 36).attr('height', 70).attr('rx', 28).attr('fill', '#d3d6e0');
  page.append('rect').attr('x', 18).attr('y', 180).attr('width', W - 36).attr('height', 30).attr('fill', '#d3d6e0');
  ['B', 'I', 'U', '≡', '•'].forEach((s, i) => label(page, 70 + i * 62, 188, s, {size: 28, weight: 800, track: 0, color: dim}));
  label(page, 60, 300, p.title, {size: 64, weight: 800, track: -.01, color: ink, font: 'Montserrat'});
  label(page, 62, 352, p.sub, {size: 26, weight: 600, track: .02, color: dim});
  const wchip = st.front.append('g'); glass(st, wchip, {x: 700, y: 262, w: 330, h: 80, r: 40}); label(wchip, 740, 313, 'WRITING…', {size: 26, weight: 800, track: .18, color: C.accent2 ?? C.accent});
  const wdot = wchip.append('circle').attr('cx', 990).attr('cy', 302).attr('r', 9).attr('fill', C.accent);
  const n = p.rows.length, top = 440, pitch = Math.min(150, (p.bottom - top) / Math.max(1, n));
  const rows = p.rows.map((r, i) => {
    const y = top + i * pitch, g = page.append('g');
    g.append('line').attr('x1', 60).attr('x2', W - 60).attr('y1', y + pitch - 26).attr('y2', y + pitch - 26).attr('stroke', '#c4c7d2').attr('stroke-width', 2);
    const lab = label(g, 60, y + 52, r.label.toUpperCase(), {size: 25, weight: 800, track: .1, color: dim});
    const val = label(g, W - 60, y + 56, '', {size: 34, weight: 700, track: 0, color: ink, anchor: 'end'});
    const mark = g.append('rect').attr('x', 44).attr('y', y + 18).attr('width', 6).attr('height', 46).attr('rx', 3).attr('fill', C.accent);
    const caret = g.append('rect').attr('y', y + 22).attr('width', 4).attr('height', 44).attr('fill', C.accent);
    return {...r, g, lab, val, mark, caret, y};
  });
  return {seek(t) {
    st.tick(t);
    rows.forEach(r => {
      const a = span(t, r.at, .3), v = span(t, r.at + .2, Math.max(.3, r.value.length * .035));
      r.g.attr('opacity', glide(a * 2)).attr('transform', `translate(${((1 - snap(a)) * -30).toFixed(1)} 0)`);
      r.val.select('tspan').text(r.value.slice(0, Math.round(r.value.length * v)));
      r.mark.attr('opacity', a > 0 && v < 1 ? 1 : .25);
      r.caret.attr('x', W - 54).attr('opacity', a > 0 && v < 1 && Math.floor(t * 6) % 2 === 0 ? 1 : 0);
    });
    const w = span(t, p.writingAt, .35); wchip.attr('opacity', glide(w * 2)); wdot.attr('opacity', .4 + .6 * (Math.floor(t * 3) % 2));
  }};
}
