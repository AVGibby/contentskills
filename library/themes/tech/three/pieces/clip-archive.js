import {stage3, roundedShape, textTexture, frame, C, F, span, snap, glide, settle, io, hash, clamp, sampleShots} from './_scene.js';

// A wall of video clips: the creator's own thumbnails (`images`, repeated to fill) hang on a dark wall in depth,
// with the camera drifting slowly past. Three states, each from a time in seconds:
//   messy (from 0)   tiles hang crooked and scattered at different depths, a dim file name under each: years of
//                    unsorted footage.
//   scanAt           a glowing accent beam sweeps down the wall over `scanFor`; each tile it passes lights a thin
//                    accent frame and a tick: "going through every single one".
//   sortAt           the tiles fly into a neat grid and a tag chip lands under each (`imageTags[i]` for image i, else one of `tags`): organised.
// Leave scanAt / sortAt null to skip a state. `count` tiles, `cols` columns in the sorted grid. Made for behind
// the person ("behind": "person"): the wall fills the frame; the edges and the top stay visible beside the speaker.
export const meta = {duration: 8, live: true};
export const defaults = {clear: false, images: [], count: 70, cols: 7, scanAt: null, scanFor: 3, sortAt: null,
  tags: ['TALKING HEAD', 'B-ROLL', 'HIGHLIGHTS', 'TUTORIAL', 'UNBOXING', 'SCREEN REC', 'VLOG', 'AI'],
  names: true, drift: 1, seed: 7};

const W = .9, H = 1.6;                       // tile size in world units (9:16)

export async function mount(el, props = defaults) {
  const p = {...defaults, ...props};
  await sampleShots();
  const pics = await Promise.all((p.images ?? []).map(src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; })));
  const imgs = pics.filter(Boolean);
  const s = stage3(el, p, {fov: 44}), {T, scene, camera} = s;
  if (!s.clear) scene.fog = new T.Fog(new T.Color(C.bg), 14, 30);
  const N = Math.max(6, Math.min(90, p.count)), cols = p.cols, rows = Math.ceil(N / cols), GX = 1.08, GY = 1.95;

  const texOf = (() => { const cache = new Map(); return i => {
    if (!imgs.length) return null; const k = i % imgs.length; if (cache.has(k)) return cache.get(k);
    const im = imgs[k], c = document.createElement('canvas'); c.width = 270; c.height = 480; const x = c.getContext('2d');
    const sc = Math.max(c.width / im.naturalWidth, c.height / im.naturalHeight); x.drawImage(im, (c.width - im.naturalWidth * sc) / 2, (c.height - im.naturalHeight * sc) / 2, im.naturalWidth * sc, im.naturalHeight * sc);
    x.fillStyle = 'rgba(12,13,17,.34)'; x.fillRect(0, 0, c.width, c.height);
    const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; cache.set(k, tex); return tex; }; })();
  const shape = roundedShape(W, H, .09), geo = new T.ShapeGeometry(shape, 8), pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / W + .5, pos.getY(i) / H + .5);
  const year = i => 2017 + Math.floor(hash(i, 4) * 9), mmdd = i => String(1 + Math.floor(hash(i, 5) * 12)).padStart(2, '0') + String(1 + Math.floor(hash(i, 6) * 28)).padStart(2, '0');

  const tiles = Array.from({length: N}, (_, i) => {
    const g = new T.Group();
    const tex = texOf(i), mat = new T.MeshBasicMaterial({map: tex, color: tex ? 0xffffff : new T.Color(C.graphite), transparent: true});
    const mesh = new T.Mesh(geo, mat); g.add(mesh);
    const edge = new T.LineLoop(new T.BufferGeometry().setFromPoints(shape.getPoints(8).map(q => new T.Vector3(q.x, q.y, .003))), new T.LineBasicMaterial({color: C.white, transparent: true, opacity: .22})); g.add(edge);
    const lit = frame(W + .04, H + .04, .025); lit.position.z = .006; lit.material.opacity = 0; lit.children[0].material.opacity = 0; g.add(lit);
    // a play mark, and later a tick
    const tick = new T.Mesh(new T.CircleGeometry(.11, 24), new T.MeshBasicMaterial({color: new T.Color(C.accent), transparent: true, opacity: 0})); tick.position.set(W / 2 - .16, H / 2 - .16, .01); g.add(tick);
    const tt = textTexture('✓', {size: 120, weight: 900}), tm = new T.Mesh(new T.PlaneGeometry(.16, .16 * tt.canvas.height / tt.canvas.width * 1), new T.MeshBasicMaterial({map: tt.tex, transparent: true, opacity: 0})); tm.position.set(W / 2 - .16, H / 2 - .16, .012); g.add(tm);
    let name = null;
    if (p.names) { const nt = textTexture(`VID_${year(i)}_${mmdd(i)}.mp4`, {size: 64, font: F.mono, weight: 700, color: C.dim, track: 0}); name = new T.Mesh(new T.PlaneGeometry(W * .95, W * .95 / nt.aspect), new T.MeshBasicMaterial({map: nt.tex, transparent: true, opacity: .9})); name.position.set(0, -H / 2 - .12, 0); g.add(name); }
    const tg = textTexture((imgs.length && p.imageTags?.[i % imgs.length]) || ((p.tags ?? [])[Math.floor(hash(i, 9) * (p.tags?.length || 1))] ?? ''), {size: 70, font: F.sans, weight: 800, color: C.white, track: .12});
    const tag = new T.Group(); const pill = new T.Mesh(new T.ShapeGeometry(roundedShape(W * .92, .2, .1), 6), new T.MeshBasicMaterial({color: new T.Color(C.accent), transparent: true, opacity: 0}));
    const tl = new T.Mesh(new T.PlaneGeometry(Math.min(W * .84, .15 * tg.aspect), Math.min(W * .84, .15 * tg.aspect) / tg.aspect), new T.MeshBasicMaterial({map: tg.tex, transparent: true, opacity: 0})); tl.position.z = .002;
    tag.add(pill, tl); tag.position.set(0, -H / 2 - .16, .01); g.add(tag);
    scene.add(g);
    const c = i % cols, r = Math.floor(i / cols);
    const grid = new T.Vector3((c - (cols - 1) / 2) * GX, ((rows - 1) / 2 - r) * GY, 0);
    const messy = new T.Vector3(grid.x + (hash(i, p.seed) - .5) * 1.4, grid.y + (hash(i, p.seed + 1) - .5) * 1.3, (hash(i, p.seed + 2) - .5) * 2.4);
    const rz = (hash(i, p.seed + 3) - .5) * .7, ry = (hash(i, p.seed + 4) - .5) * .6;
    return {g, mat, edge, lit, tick, tm, name, pill, tl, grid, messy, rz, ry, order: hash(i, p.seed + 8)};
  });
  // the scan beam
  const beam = new T.Group(); scene.add(beam);
  const bw = cols * GX + 3;
  const core = new T.Mesh(new T.PlaneGeometry(bw, .03), new T.MeshBasicMaterial({color: new T.Color(C.white), transparent: true, opacity: 0}));
  const halo = new T.Mesh(new T.PlaneGeometry(bw, .55), new T.MeshBasicMaterial({color: new T.Color(C.accent), transparent: true, opacity: 0, depthWrite: false}));
  core.position.z = 1.3; halo.position.z = 1.29; beam.add(halo, core);
  const top = (rows - 1) / 2 * GY + H, bottom = -top;

  return {seek(t) {
    s.hold(.62);
    const sortQ = p.sortAt == null ? 0 : io(span(t, p.sortAt, .9));
    // camera: a slow drift down and across, eased toward the centre once sorted
    const d = (p.drift ?? 1) * t;
    camera.position.set(Math.sin(d * .13) * .9 * (1 - sortQ * .6), .6 - d * .07 * (1 - sortQ), 17 - sortQ * 1.5);
    camera.lookAt(camera.position.x * .4, camera.position.y * .9, 0);
    const scanY = p.scanAt == null ? Infinity : top - (top - bottom) * io(span(t, p.scanAt, p.scanFor));
    const scanOn = p.scanAt != null && t >= p.scanAt && t <= p.scanAt + p.scanFor + .3;
    core.material.opacity = scanOn ? .95 : 0; halo.material.opacity = scanOn ? .22 : 0; beam.position.y = Math.max(bottom, Math.min(top, scanY));
    tiles.forEach((tl, i) => {
      const q = p.sortAt == null ? 0 : io(span(t, p.sortAt + tl.order * .45, .7));
      tl.g.position.lerpVectors(tl.messy, tl.grid, q);
      tl.g.position.y += Math.sin(t * .8 + i) * .03 * (1 - q);
      tl.g.rotation.set(0, tl.ry * (1 - q), tl.rz * (1 - q));
      const intro = snap(span(t, tl.order * .5, .5)); tl.g.scale.setScalar(Math.max(.001, .85 + .15 * intro)); tl.mat.opacity = intro;
      const passed = p.scanAt != null && t >= p.scanAt && tl.g.position.y > scanY;
      const at = passed ? clamp((tl.g.position.y - scanY) / .8) : 0;
      tl.lit.material.opacity = at; tl.lit.children[0].material.opacity = at * .16; tl.tick.material.opacity = at; tl.tm.material.opacity = at;
      if (tl.name) tl.name.material.opacity = .9 * (1 - q) * intro;
      const tg = p.sortAt == null ? 0 : glide(span(t, p.sortAt + .7 + tl.order * .5, .35));
      tl.pill.material.opacity = tg * .9; tl.tl.material.opacity = tg;
    });
    s.render(t);
  }};
}
