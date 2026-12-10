import {FS, C, stage, group, rr, circle, text, line, spark, iconArrowUp, EDGE} from '../../ui.js';

// A computer desktop with the Claude desktop app, full frame: a backdrop for behind the person ("behind": "person").
// The person stands in the middle, so the parts that read sit where they stay visible: the menu bar and window title
// along the top, the app's sidebar down the left edge, the Videos folder down the right edge.
// Phases (seconds from the overlay's start):
//   browser .. appAt   a web browser is in front (one tab, `tab`, with `url`): "I was only using it in the browser".
//   appAt              the Claude desktop app opens over it (springs up from the dock).
//   controlAt          an orange "Claude is using your computer" pill drops in; the arrow cursor starts moving on its own,
//                      clicking files in the Videos folder; each of `tasks` [{at, text}] lands as a ticked line on the left.
// No figures are invented: the tasks are the storyboard's words.
export const meta = {duration: 6, live: true};
export const defaults = {
  // greeting: the Claude app's home line; hello: the browser page's centred line ('' leaves either out, e.g. when the
  // person's head covers the middle of the frame)
  tab: 'Gemini', url: 'gemini.google.com', browser: true, appAt: 1.2, controlAt: 3, greeting: 'Evening', hello: 'Hello again',
  files: ['VID_2019_0412.mp4', 'VID_2020_0718.mp4', 'IMG_2021_0103.mov', 'VID_2022_1130.mp4', 'VID_2023_0526.mp4', 'VID_2024_0905.mp4', 'VID_2026_1204.mp4'],
  tasks: [{at: 3.4, text: 'Opened Videos'}, {at: 4.2, text: 'Read 7 files'}, {at: 5, text: 'Sorted by date'}],
};

const clamp = x => Math.max(0, Math.min(1, x));
const span = (t, a, len) => clamp((t - a) / len);
const out5 = x => 1 - Math.pow(1 - clamp(x), 5);
const back = x => { x = clamp(x); const c = 1.4; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

export function mount(el, props = defaults) {
  const p = {...defaults, ...props}, svg = stage(el, '#0d0c0b');
  // ---- wallpaper: warm dark field, two feathered glows (no hard shapes)
  const defs = group(svg); defs.innerHTML = `<defs>
    <radialGradient id="dk-g1" cx=".2" cy=".18" r=".7"><stop offset="0" stop-color="${C.orange}" stop-opacity=".42"/><stop offset="1" stop-color="${C.orange}" stop-opacity="0"/></radialGradient>
    <radialGradient id="dk-g2" cx=".9" cy=".85" r=".6"><stop offset="0" stop-color="#6b4bd6" stop-opacity=".28"/><stop offset="1" stop-color="#6b4bd6" stop-opacity="0"/></radialGradient>
    <filter id="dk-sh" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="22"/></filter></defs>`;
  rr(svg, 0, 0, 1080, 1920, 0, 'url(#dk-g1)'); rr(svg, 0, 0, 1080, 1920, 0, 'url(#dk-g2)');
  // ---- menu bar and dock
  rr(svg, 0, 0, 1080, 64, 0, 'rgba(20,18,17,.82)');
  spark(svg, 46, 32, 15, .3); text(svg, 78, 42, 'Claude', 27, 700, C.text); ['File', 'Edit', 'View', 'Window'].forEach((s, i) => text(svg, 196 + i * 92, 42, s, 25, 500, C.sub));
  text(svg, 1040, 42, 'Thu 6:31 PM', 25, 600, C.sub, 'end');
  rr(svg, 250, 1800, 830, 1890, 30, 'rgba(40,36,34,.75)', {stroke: 'rgba(255,255,255,.1)', 'stroke-width': 2});
  ['#4a86e8', '#3fb37f', '#e8b04a', C.orange, '#9a7be8', '#d9d9d9'].forEach((c, i) => rr(svg, 282 + i * 92, 1815, 342 + i * 92, 1875, 16, c, {opacity: .9}));

  // ---- the Videos folder on the right (stays visible beside the person)
  const fx0 = 800, fy0 = 300;
  rr(svg, fx0 - 10, fy0 + 14, 1110, fy0 + 1010, 26, '#000', {opacity: .5, filter: 'url(#dk-sh)'});
  rr(svg, fx0, fy0, 1100, fy0 + 1000, 24, '#1f1d1c', EDGE);
  rr(svg, fx0, fy0, 1100, fy0 + 74, 24, '#2a2725'); rr(svg, fx0, fy0 + 50, 1100, fy0 + 74, 0, '#2a2725');
  text(svg, fx0 + 34, fy0 + 48, 'Videos', 28, 700, C.text);
  const fileRows = p.files.map((f, i) => {
    const y = fy0 + 110 + i * 128, g = group(svg);
    const hi = rr(g, fx0 + 14, y - 10, 1090, y + 108, 16, C.orange, {opacity: 0});
    rr(g, fx0 + 30, y, fx0 + 98, y + 92, 10, '#3a3633'); line(g, [[fx0 + 54, y + 30], [fx0 + 54, y + 62], [fx0 + 80, y + 46], [fx0 + 54, y + 30]], C.sub, 4);
    text(g, fx0 + 116, y + 40, f.replace(/\.\w+$/, ''), 22, 600, C.text); text(g, fx0 + 116, y + 74, f.match(/\.\w+$/)?.[0].slice(1).toUpperCase() + ' video', 20, 500, C.muted);
    return {y, hi};
  });

  // ---- the browser window (in front until appAt)
  const br = group(svg);
  rr(br, 30, 120, 1050, 1700, 30, '#000', {opacity: .55, filter: 'url(#dk-sh)'});
  rr(br, 20, 100, 1060, 1700, 28, '#202124', {stroke: '#3c4043', 'stroke-width': 2});
  rr(br, 20, 100, 1060, 230, 28, '#2b2c30'); rr(br, 20, 200, 1060, 230, 0, '#2b2c30');
  [['#ff5f57', 62], ['#febc2e', 98], ['#28c840', 134]].forEach(([c, x]) => circle(br, x, 140, 12, c));
  rr(br, 168, 112, 520, 172, 18, '#202124'); circle(br, 200, 142, 12, '#8ab4f8'); text(br, 224, 151, p.tab, 26, 600, '#e8eaed');
  rr(br, 40, 182, 1040, 222, 20, '#35363a'); text(br, 70, 210, p.url, 23, 500, '#bdc1c6');
  text(br, 540, 560, p.hello, 64, 400, '#e8eaed', 'middle');
  rr(br, 90, 1300, 990, 1440, 60, '#2b2c30', {stroke: '#3c4043', 'stroke-width': 2}); text(br, 150, 1382, 'Ask anything', 34, 500, '#9aa0a6');
  if (!p.browser) br.setAttribute('display', 'none');

  // ---- the Claude desktop app (springs up at appAt)
  const app = group(svg);
  rr(app, 30, 120, 770, 1720, 30, '#000', {opacity: .6, filter: 'url(#dk-sh)'});
  rr(app, 20, 96, 770, 1720, 28, C.bg, EDGE);
  rr(app, 20, 96, 770, 176, 28, '#212121'); rr(app, 20, 150, 770, 176, 0, '#212121');
  [['#ff5f57', 62], ['#febc2e', 98], ['#28c840', 134]].forEach(([c, x]) => circle(app, x, 136, 12, c));
  text(app, 395, 146, 'Claude', 28, 700, C.text, 'middle');
  rr(app, 20, 176, 290, 1720, 0, '#1f1f1f'); line(app, [[290, 176], [290, 1720]], C.edge, 2);
  rr(app, 44, 206, 266, 266, 18, C.surf); text(app, 70, 245, '+  New chat', 25, 600, C.text);
  ['Chats', 'Projects', 'Code'].forEach((s, i) => text(app, 60, 330 + i * 60, s, 25, 500, i === 2 ? C.text : C.muted));
  text(app, 60, 540, 'RECENTS', 19, 700, C.muted, 'start', {'letter-spacing': 3});
  ['Organize my videos', 'Contact sheet', 'Catalog doc', 'B-roll finder', 'Edit ideas'].forEach((s, i) => text(app, 60, 600 + i * 56, s, 24, 500, C.sub));
  text(app, 470, 470, p.greeting, 66, 300, C.text, 'start', {'font-family': FS});
  rr(app, 310, 1360, 750, 1580, 40, C.surf, EDGE); text(app, 340, 1440, 'How can I help you today?', 27, 450, C.placeholder);
  rr(app, 670, 1490, 732, 1552, 20, C.orange); iconArrowUp(app, 701, 1521);

  const live = group(svg);
  return {seek(t) {
    live.replaceChildren();
    const a = p.browser ? out5(span(t, p.appAt, .45)) : 1, s = .9 + .1 * back(span(t, p.appAt, .5));
    app.setAttribute('opacity', a.toFixed(3)); app.setAttribute('transform', `translate(540 1860) scale(${s.toFixed(4)}) translate(-540 -1860) translate(0 ${((1 - a) * 260).toFixed(1)})`);
    br.setAttribute('opacity', (1 - .7 * a).toFixed(3));
    spark(live, 420, 446, 30, t * 1.6);
    // ---- Claude takes over the computer
    const c = span(t, p.controlAt, .4);
    if (c > 0) {
      const g = group(live, {opacity: out5(c).toFixed(3), transform: `translate(0 ${((1 - back(c)) * -40).toFixed(1)})`});
      rr(g, 300, 196, 760, 256, 30, '#3a2219', {stroke: C.orange, 'stroke-width': 3}); spark(g, 336, 226, 14, t * 3);
      text(g, 362, 236, 'Claude is using your computer', 24, 650, C.pillFg);
      // the cursor glides file to file and clicks
      const steps = p.files.map((_, i) => ({at: p.controlAt + .5 + i * .55, i}));
      let k = -1; steps.forEach((q, j) => { if (t >= q.at) k = j; });
      const from = k < 0 ? {x: 600, y: 900} : {x: fx0 + 160, y: fileRows[steps[k].i].y + 50};
      const to = k + 1 < steps.length ? {x: fx0 + 160, y: fileRows[steps[k + 1].i].y + 50} : from;
      const q = k + 1 < steps.length ? out5(span(t, (steps[k]?.at ?? p.controlAt) + .2, .3)) : 1, cx = from.x + (to.x - from.x) * q, cy = from.y + (to.y - from.y) * q;
      fileRows.forEach((r, i) => { const on = steps.find(s2 => s2.i === i); r.hi.setAttribute('opacity', on && t >= on.at + .5 ? (.18 + .5 * (1 - span(t, on.at + .5, .3))).toFixed(3) : 0); });
      const g2 = group(live, {transform: `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(1.6)`});
      const click = k >= 0 ? span(t, steps[k].at + .5, .25) : 1;
      if (click < 1) circle(g2, 0, 0, 10 + 26 * click, 'none', {stroke: C.orange, 'stroke-width': 3, opacity: 1 - click});
      g2.insertAdjacentHTML('beforeend', '<path d="M0 0 L0 30 L8 23 L14 37 L19 35 L13 21 L23 21 Z" fill="#fff" stroke="#111" stroke-width="2" stroke-linejoin="round"/>');
    }
    // ---- the work it did, ticked off on the left (over the app's sidebar)
    (p.tasks ?? []).forEach((tk, i) => {
      const q = span(t, tk.at, .35); if (q <= 0) return;
      const y = 930 + i * 92, g = group(live, {opacity: out5(q * 1.5).toFixed(3), transform: `translate(${((1 - out5(q)) * -60).toFixed(1)} 0)`});
      rr(g, 34, y, 300, y + 72, 22, '#2b201b', {stroke: C.orange, 'stroke-opacity': .7, 'stroke-width': 2});
      circle(g, 70, y + 36, 15, C.orange); line(g, [[62, y + 37], [68, y + 43], [79, y + 30]], '#fff', 4);
      text(g, 96, y + 45, tk.text, 23, 650, C.text);
    });
  }};
}
