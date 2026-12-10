import {C, F, stage, glass, label, mono, chip, photo, span, snap, glide, clamp, hash, mixHex} from '../../kit.js';

// A contact sheet being made, full frame: rows of frames from the creator's own clips (`images`), one row per video
// with its file name and timecodes, scrolling slowly up a dark lightbox. A glowing accent band scans down the sheet
// and every frame it passes gets an accent edge. At `transcribeAt` a TRANSCRIBING chip lands at the top and lines of
// transcript (`lines`) type in under each row's name. Made for behind the person ("behind": "person"): the header
// sits in the top band and the outer columns stay visible beside the speaker.
// `quiet` [y0, y1] (frame px) is a band, usually where the captions sit, that the rows' small print (file names,
// timecodes, transcript) fades out of as it scrolls through, so the captions read on clear picture.
// Props: images, title, lines, speed (px/s), scanEvery (s per sweep), transcribeAt (s, null = never), quiet, seed.
export const meta = {duration: 6, live: true};
export const defaults = {images: [], title: 'CONTACT SHEET', lines: ['“…the first line said in the clip…”', '“…the next line…”'],
  speed: 60, scanEvery: 2.6, transcribeAt: null, quiet: null, seed: 3};

export function mount(el, props = defaults) {
  const p = {...defaults, ...props}, st = stage(el, {mode: 'overlay'}), {W, H} = st;
  st.back.append('rect').attr('width', W).attr('height', H).attr('fill', '#0b0c10');
  st.back.append('ellipse').attr('cx', W / 2).attr('cy', H * .45).attr('rx', W * .8).attr('ry', H * .45).attr('fill', mixHex(C.accent, '#0b0c10', .82)).attr('opacity', .7);
  const sheet = st.root.append('g'), imgs = p.images?.length ? p.images : [null];
  const COLS = 4, FW = 228, FH = 405, GAP = 24, X0 = (W - (COLS * FW + (COLS - 1) * GAP)) / 2, ROW = FH + 150, NR = Math.ceil(H / ROW) + 2;
  const year = i => 2017 + Math.floor(hash(i, 4) * 9), mmdd = i => String(1 + Math.floor(hash(i, 5) * 12)).padStart(2, '0') + String(1 + Math.floor(hash(i, 6) * 28)).padStart(2, '0');
  const tc = s => `00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  const rows = Array.from({length: NR}, (_, r) => {
    const g = sheet.append('g');
    g.append('rect').attr('x', X0 - 18).attr('y', -20).attr('width', COLS * FW + (COLS - 1) * GAP + 36).attr('height', ROW - 30).attr('rx', 26).attr('fill', '#fff').attr('fill-opacity', .035).attr('stroke', '#fff').attr('stroke-opacity', .08);
    const prints = [];      // [node, y in the row]: the small print that fades out of the quiet band
    const frames = Array.from({length: COLS}, (_, c) => {
      const x = X0 + c * (FW + GAP), img = imgs[(r * COLS + c + Math.floor(hash(r, p.seed) * imgs.length)) % imgs.length];
      if (img) photo(st, g, {x, y: 60, w: FW, h: FH, r: 14, image: img, wash: .12});
      else g.append('rect').attr('x', x).attr('y', 60).attr('width', FW).attr('height', FH).attr('rx', 14).attr('fill', C.graphite);
      prints.push([mono(g, x + 10, 60 + FH + 34, tc(Math.floor(hash(r * 7 + c, 2) * 50) + c * 9), {size: 20, color: C.dim}), 60 + FH + 34]);
      return g.append('rect').attr('x', x - 3).attr('y', 57).attr('width', FW + 6).attr('height', FH + 6).attr('rx', 16).attr('fill', 'none').attr('stroke', C.accent).attr('stroke-width', 5).attr('opacity', 0);
    });
    prints.push([mono(g, X0, 30, `VID_${year(r)}_${mmdd(r)}.mp4`, {size: 24, color: C.white}), 30]);
    const tr = label(g, X0 + 380, 30, '', {size: 21, track: .02, weight: 600, color: C.accent2 ?? C.accent});
    prints.push([tr, 30]);
    return {g, frames, tr, prints};
  });
  // the scan band
  const band = st.root.append('rect').attr('x', 0).attr('width', W).attr('height', 120).attr('fill', C.accent).attr('opacity', .12);
  const line = st.root.append('rect').attr('x', 0).attr('width', W).attr('height', 4).attr('fill', '#fff').attr('opacity', .85).attr('filter', st.url('glow'));
  // header (top band)
  const head = st.front.append('g');
  glass(st, head, {x: 40, y: 236, w: 560, h: 92, r: 46});
  head.append('circle').attr('cx', 88).attr('cy', 282).attr('r', 11).attr('fill', C.accent).attr('filter', st.url('glow'));
  label(head, 116, 293, p.title, {size: 30, weight: 800, track: .18});
  const tchip = st.front.append('g');
  const tg = glass(st, tchip, {x: 620, y: 236, w: 420, h: 92, r: 46});
  label(tchip, 660, 293, 'TRANSCRIBING', {size: 28, weight: 800, track: .16, color: C.accent2 ?? C.accent});
  const dots = [0, 1, 2].map(i => tchip.append('circle').attr('cx', 960 + i * 22).attr('cy', 283).attr('r', 6).attr('fill', C.white));

  return {seek(t) {
    st.tick(t);
    const off = (t * p.speed) % ROW, L = NR * ROW;
    const scanY = 300 + ((t % p.scanEvery) / p.scanEvery) * (H - 300);
    band.attr('y', scanY - 60); line.attr('y', scanY - 2);
    rows.forEach((r, i) => {
      const y = ((i * ROW - t * p.speed) % L + L) % L - ROW * .6;
      r.g.attr('transform', `translate(0 ${y.toFixed(1)})`);
      // small print fades out over 50 px as its baseline nears the quiet band (letters reach ~30 px above the baseline)
      if (p.quiet) for (const [node, ly] of r.prints) { const b = y + ly, gap = Math.max(p.quiet[0] - b, b - 30 - p.quiet[1], 0); node.attr('opacity', clamp(gap / 50)); }
      r.frames.forEach(f => { const fy = y + 60 + FH / 2, d = scanY - fy; f.attr('opacity', d > -FH / 2 ? clamp(1 - Math.max(0, d - FH / 2) / 900) : 0); });
      const q = p.transcribeAt == null ? 0 : span(t, p.transcribeAt + i * .25, 1.2), s = p.lines[(i + Math.floor(t * p.speed / ROW)) % p.lines.length] ?? '';
      r.tr.select('tspan').text(q > 0 ? s.slice(0, Math.round(s.length * q)) : '');
    });
    const c = p.transcribeAt == null ? 0 : span(t, p.transcribeAt, .4);
    tchip.attr('opacity', glide(c * 2)).attr('transform', `translate(${((1 - snap(c)) * 40).toFixed(1)} 0)`);
    dots.forEach((d, i) => d.attr('opacity', .3 + .7 * (Math.floor(t * 4) % 3 === i ? 1 : 0)));
    head.attr('opacity', glide(t * 3));
  }};
}
