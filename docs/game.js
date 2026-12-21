/* Pip's Adventure: an original pixel-art mini-game for The Night Market.
 *
 * PipAdventure.open({ feast, eelPrice, onClose }) opens the game full-screen.
 *   feast:    optional feast board { get(): Promise<[{name, ms}]>, submit(name, ms, extra): Promise<{top, rank}> }.
 *             Without it, the board is kept in this browser (localStorage). The adventure itself has no board (v2.4).
 *   eelPrice: optional copper value of one Stonescale Eel, for a line after level 2.
 *
 * Everything is drawn here: vector shapes rendered once at 4x, shrunk to the 320x180 game
 * resolution and snapped to a fixed palette (with a dark outline on sprites), so the
 * game looks like hand-made pixel art. Music and sounds are synthesised with WebAudio.
 * All characters, tunes and lines are original.
 */
(function (global) {
  'use strict';
  const GW = 320, GH = 180;
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------------ palette + pixel tools
  const PAL_HEX = ['#1a1410', '#ffffff', '#141c2b', '#16233a', '#0f1730', '#231a2c', '#2b2418', '#2a2350', '#3b2d5c',
    '#6a3f7a', '#b05a6e', '#e08a6a', '#f0b0a0', '#4a3a52', '#5a4466', '#3f8a3a', '#5aa84a', '#24503a', '#1c3530',
    '#5a3b24', '#6b4a2a', '#8a5c34', '#5a3a22', '#8a7d60', '#e0782c', '#f6efe2', '#3a2a1e', '#2f6b5a', '#e2b048',
    '#ffd36a', '#9c6d16', '#7a3412', '#f3c94a', '#ffe08a', '#bfe4f7', '#e8f6fc', '#8fc6e0', '#a9d6ee', '#c9e3f0',
    '#dfe9f2', '#8fa8c8', '#3a4a70', '#1c3f63', '#245a8a', '#d9e2e8', '#2f8a4a', '#f2c6a0', '#f0918a', '#c8352e',
    '#f6f2ea', '#6a4f8a', '#4ab0c8', '#8fe0f0', '#3a2c30', '#2e2236', '#4a3a40', '#120c10', '#6fa23a', '#4f7d2a',
    '#5a3d2a', '#ffe14a', '#2c3a14', '#5e8f2e', '#3a1a1a', '#3ee0a0', '#7a5cd6', '#575b5e', '#6c7073', '#463e34',
    '#5f5548', '#7c705f', '#9a8f7c', '#9c8a72', '#b29c80', '#d4c0a2', '#8f7b63', '#3b322a', '#2a2a2d', '#e6d8b0',
    '#d2c294', '#f5d04a', '#7d6c58', '#e85a8a', '#5a4a3a', '#6b5a48', '#8a7a64', '#c87a30', '#a0522d',
    // v2.6 scenery: dusk clouds, moonlit snow, deep greens, cave rock, bark
    '#1b1a3c', '#46305f', '#53336b', '#8a4a74', '#cc7268', '#6f5278', '#57426a', '#b98aa4', '#463556', '#352f52', '#2b2646',
    '#b4c4e2', '#93a5cf', '#6f82b0', '#55648f', '#43517c', '#2c3a62', '#141f26', '#0f1c28', '#2f6a45', '#5f97c0',
    '#33273f', '#40314a', '#57465c', '#6d5a70', '#8d7690', '#a08ca4', '#4a2f1c', '#7b5230', '#4a4a52', '#8b9093', '#b9541f', '#1a1322', '#2a2036', '#231a24', '#7f92c0', '#a6b7dc', '#a0703c'];
  const PAL = PAL_HEX.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  const qCache = new Map();
  function nearest(r, g, b) {
    const key = (r >> 2) << 12 | (g >> 2) << 6 | (b >> 2);
    let v = qCache.get(key);
    if (v !== undefined) return v;
    let best = 0, bd = 1e9;
    for (let k = 0; k < PAL.length; k++) {
      const p = PAL[k], d = (r - p[0]) * (r - p[0]) * 0.9 + (g - p[1]) * (g - p[1]) * 1.2 + (b - p[2]) * (b - p[2]) * 0.8;
      if (d < bd) { bd = d; best = k; }
    }
    qCache.set(key, best);
    return best;
  }
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  const K = 4;   // supersampling

  // draw(ctx) draws in final-pixel units (the context is pre-scaled by K). Returns a sprite with an anchor.
  function pixelize(w, h, draw, opt) {
    opt = opt || {};
    const big = canvas(w * K, h * K), bc = big.getContext('2d');
    bc.scale(K, K); bc.lineCap = 'round'; bc.lineJoin = 'round';
    draw(bc);
    const small = canvas(w, h), sc = small.getContext('2d');
    sc.imageSmoothingEnabled = true; sc.imageSmoothingQuality = 'high';
    sc.drawImage(big, 0, 0, w, h);
    const im = sc.getImageData(0, 0, w, h), d = im.data;
    const solid = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      if (!opt.opaque && d[i + 3] < (opt.alphaCut || 110)) { d[i + 3] = 0; continue; }
      const k = nearest(d[i], d[i + 1], d[i + 2]);
      d[i] = PAL[k][0]; d[i + 1] = PAL[k][1]; d[i + 2] = PAL[k][2]; d[i + 3] = 255; solid[p] = 1;
    }
    let out = small, ow = w, oh = h, ox = 0, oy = 0;
    if (opt.outline !== false && !opt.opaque) {
      ow = w + 2; oh = h + 2; ox = 1; oy = 1;
      out = canvas(ow, oh);
      const oc = out.getContext('2d'), oim = oc.createImageData(ow, oh), od = oim.data;
      const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && solid[y * w + x];
      const col = opt.outlineCol || PAL[0];
      for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
        const o = ((y + 1) * ow + (x + 1)) * 4;
        if (at(x, y)) { const s = (y * w + x) * 4; od[o] = d[s]; od[o + 1] = d[s + 1]; od[o + 2] = d[s + 2]; od[o + 3] = 255; }
        else if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) { od[o] = col[0]; od[o + 1] = col[1]; od[o + 2] = col[2]; od[o + 3] = 255; }
      }
      oc.putImageData(oim, 0, 0);
    } else sc.putImageData(im, 0, 0);
    if (opt.post) { const pc = out.getContext('2d'); pc.save(); pc.translate(ox, oy); opt.post(pc); pc.restore(); }
    return { img: out, w: ow, h: oh, ax: (opt.ax !== undefined ? opt.ax : w / 2) + ox, ay: (opt.ay !== undefined ? opt.ay : h) + oy };
  }
  function flip(sp) {
    const c = canvas(sp.w, sp.h), x = c.getContext('2d');
    x.translate(sp.w, 0); x.scale(-1, 1); x.drawImage(sp.img, 0, 0);
    return { img: c, w: sp.w, h: sp.h, ax: sp.w - sp.ax, ay: sp.ay };
  }
  function px(c, x, y, col, w, h) { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w || 1, h || 1); }
  function rng(s) { return function () { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const E = (c, x, y, rx, ry, f, rot) => { c.fillStyle = f; c.beginPath(); c.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot || 0, 0, TAU); c.fill(); };
  const P = (c, d, f, st, w) => { const p = new Path2D(d); if (f) { c.fillStyle = f; c.fill(p); } if (st) { c.strokeStyle = st; c.lineWidth = w || 1; c.stroke(p); } };
  const L = (c, x1, y1, x2, y2, col, w) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };

  // ------------------------------------------------------------------ sprites
  // Pip (same design as the site's mascot), in SVG units 64x76, scaled to 36x40 px.
  const PS = 0.5, POX = 18 - 32 * PS, POY = 39.5 - 73 * PS;
  const foxBox = o => { const sc = o.s || PS, W = Math.ceil(72 * sc), H = Math.ceil(80 * sc); return { sc, W, H, ox: W / 2 - 32 * sc, oy: H - 0.5 - 73 * sc }; };
  function pipVec(c, o) {
    const B = foxBox(o), coat = o.coat || '#2f6b5a', trim = o.trim || '#e2b048';
    c.save(); c.translate(B.ox, B.oy + (o.bob || 0)); c.scale(B.sc, B.sc);
    c.save(); c.translate(22, 52); c.rotate((o.tail || 0) * Math.PI / 180); c.translate(-22, -52);
    P(c, 'M18 54C4 52 2 34 10 28C11 38 16 44 24 46Z', '#e0782c'); P(c, 'M18 54C9 53 5 45 5.4 38C9 47 15 50 23 50Z', '#b9541f'); P(c, 'M10 28C6 31 4.6 36 6 40C9 36 12 34 14 34Z', '#f6efe2'); c.restore();
    const leg = (x, a) => { c.save(); c.translate(x + 3, 60); c.rotate(a); c.fillStyle = '#3a2a1e'; c.fillRect(-3, 0, 6, 11); c.restore(); };
    leg(23, (o.leg || 0) * Math.PI / 180); leg(35, -(o.leg || 0) * Math.PI / 180);
    if (o.dress) P(c, 'M20 42h24l7 22H13z', coat, trim, 1.4); else P(c, 'M20 42h24l4 21H16z', coat, trim, 1.4);
    if (!o.dress) { P(c, 'M32 42v21', null, trim, 1.2); E(c, 35, 49, 1.4, 1.4, trim); E(c, 35, 55, 1.4, 1.4, trim); }
    P(c, o.dress ? 'M40 43h4l7 21h-7z' : 'M40 43h4l4 20h-6z', 'rgba(20,16,40,.3)');   // the coat's shaded side
    P(c, 'M22 42q10 6 20 0', null, trim, 2.6);
    c.save(); c.translate(44, 45); c.rotate((o.arm || 0) * Math.PI / 180); c.translate(-44, -45);
    P(c, 'M44 45l8 6', null, coat, 5.5);
    if (o.item === 'lantern' || !o.item) { P(c, 'M53 54v3', null, '#e2b048', 1.2); c.fillStyle = '#ffd36a'; c.fillRect(49.5, 57, 7, 9); c.strokeStyle = '#9c6d16'; c.lineWidth = 1; c.strokeRect(49.5, 57, 7, 9); }
    if (o.item === 'spoon') { L(c, 53, 52, 62, 40, '#8a5c34', 2.4); E(c, 63, 38, 4, 3, '#8a5c34', -0.9); E(c, 63, 37.5, 2.6, 1.8, '#e6d8b0', -0.9); }
    if (o.item === 'mag') { L(c, 54, 50, 59, 44, '#6b4a2a', 2.4); E(c, 61.5, 40.5, 5.6, 5.6, '#e2b048'); E(c, 61.5, 40.5, 3.8, 3.8, '#bfe4f7'); }
    E(c, 53, 52, 2.8, 2.8, '#e0782c');
    c.restore();
    c.save(); c.translate(20, 45); c.rotate((o.larm || 0) * Math.PI / 180); c.translate(-20, -45);
    P(c, 'M20 45l-6 7', null, coat, 5.5); E(c, 13.5, 52.5, 2.8, 2.8, '#e0782c'); c.restore();
    P(c, 'M16 9l9 9h14l9-9 1 14c2 10-6 20-17 20S14 33 15 23z', '#e0782c'); P(c, 'M49.6 24c1.4 10-6 19-17.6 19q-6 0-10-2.6c12 1.6 22-5 23.4-16z', '#b9541f'); P(c, 'M18 12l5 6M46 12l-5 6', null, '#7a3412', 2.6);
    P(c, 'M21 31c3 7 8 10 11 10s8-3 11-10c-4 2-7 2-11 2s-7 0-11-2z', '#f6efe2');
    if (o.cheeks) { E(c, 22, 33, 4.5, 3.5, '#f6efe2'); E(c, 42, 33, 4.5, 3.5, '#f6efe2'); }
    if (o.flower) { for (let k = 0; k < 5; k++) E(c, 45 + Math.cos(k * 1.26) * 3, 10 + Math.sin(k * 1.26) * 3, 2.4, 1.8, o.flower, k * 1.26); E(c, 45, 10, 1.6, 1.6, '#ffe14a'); }
    if (o.scarf) { P(c, 'M21 40q11 6 22 0l1 4q-12 6-24 0z', o.scarf); }
    c.restore();
  }
  function pipPost(o) {
    const B = foxBox(o), pp = (x, y) => [Math.round(B.ox + x * B.sc), Math.round(B.oy + y * B.sc)];
    return c => {
      const b = Math.round(o.bob || 0);
      const [lx, ly] = pp(25.5, 26), [rx] = pp(38.5, 26), [nx, ny] = pp(32, 33.5), [mx, my] = pp(32, 37.5);
      const eye = o.eyes || 'open';
      if (eye === 'open') { px(c, lx - 1, ly - 1 + b, '#1a1410', 1, 2); px(c, rx - 1, ly - 1 + b, '#1a1410', 1, 2); }
      else if (eye === 'blink') { px(c, lx - 2, ly + b, '#1a1410', 2, 1); px(c, rx - 1, ly + b, '#1a1410', 2, 1); }
      else if (eye === 'happy') { px(c, lx - 2, ly + b, '#1a1410', 2, 1); px(c, rx - 1, ly + b, '#1a1410', 2, 1); px(c, lx - 2, ly - 1 + b, '#e0782c', 2, 1); }
      else if (eye === 'sad') { px(c, lx - 1, ly + b, '#1a1410'); px(c, rx - 1, ly + b, '#1a1410'); px(c, lx - 1, ly + 2 + b, '#8fc6e0', 1, 2); }
      px(c, nx - 1, ny + b, '#1a1410', 2, 1);
      if (o.mouth === 'open') px(c, mx - 1, my + b, '#7a3412', 2, 2);
      if (o.mouth === 'wide') px(c, mx - 1, my - 1 + b, '#7a3412', 3, 2);
    };
  }
  function pipSprite(o) { const B = foxBox(o); return pixelize(B.W, B.H, c => pipVec(c, o), { post: pipPost(o), ax: B.W / 2, ay: B.H - 1 }); }

  // The porridge troll (classic Nordic folklore style), drawn in 300-unit space at 0.4 → 94x94 px. Faces left.
  function trollVec(c, o) {
    c.save(); c.scale(0.4, 0.4); c.translate(-58, -38);
    const r = rng(7);
    E(c, 196, 258, 92, 30, '#575b5e'); E(c, 196, 248, 80, 16, '#6c7073');
    const body = () => { c.beginPath(); c.moveTo(92, 252); c.bezierCurveTo(70, 200, 78, 150, 104, 118); c.bezierCurveTo(124, 80, 168, 64, 204, 82); c.bezierCurveTo(246, 104, 262, 170, 252, 224); c.bezierCurveTo(246, 250, 214, 262, 170, 262); c.closePath(); };
    c.fillStyle = '#5f5548'; body(); c.fill();
    c.save(); body(); c.clip();
    for (let i = 0; i < 700; i++) {
      const x = 70 + r() * 195, y = 60 + r() * 205, l = 8 + r() * 12, a = Math.PI / 2 + (r() - 0.5) * 0.9 + (x - 170) * 0.003;
      c.strokeStyle = ['#463e34', '#6d6252', '#7c705f', '#544a3e', '#8a7e6b'][r() * 5 | 0]; c.lineWidth = 2 + r() * 2;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (r() - 0.5) * 4, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    }
    c.restore();
    const crown = () => { c.beginPath(); c.moveTo(100, 126); c.bezierCurveTo(116, 74, 160, 58, 196, 66); c.bezierCurveTo(232, 78, 252, 112, 250, 150); c.closePath(); };   // the crown under his tufts
    c.save(); crown(); c.fillStyle = '#5f5548'; c.fill(); c.clip();
    for (let i = 0; i < 260; i++) { const x = 98 + r() * 160, y = 54 + r() * 100; c.strokeStyle = ['#463e34', '#6d6252', '#7c705f', '#544a3e', '#8a7e6b'][r() * 5 | 0]; c.lineWidth = 2 + r() * 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (x - 170) * 0.05 + (r() - 0.5) * 4, y + 9 + r() * 10); c.stroke(); }
    c.restore();
    for (let i = 0; i < 190; i++) {
      const t = r(), x = 104 + t * 150 - (t > 0.75 ? (t - 0.75) * 40 : 0), y = 118 - Math.sin(t * Math.PI) * 52 + (t > 0.6 ? (t - 0.6) * 120 : 0);
      c.strokeStyle = ['#463e34', '#6d6252', '#7c705f'][r() * 3 | 0]; c.lineWidth = 2.5 + r() * 1.5;
      c.beginPath(); c.moveTo(x, y + 4); c.quadraticCurveTo(x + (r() - 0.5) * 8, y - 4, x + (r() - 0.5) * 10, y - 8 - r() * 8); c.stroke();
    }
    E(c, 141, 128, 10, 15, '#a08e76', 0.2); E(c, 142, 129, 4.5, 8, '#7d6c58', 0.2);
    c.fillStyle = '#f5d04a'; for (let k = 0; k < 5; k++) E(c, 148 + Math.cos(k * 1.26) * 4, 108 + Math.sin(k * 1.26) * 4, 3.4, 2.4, '#f5d04a', k * 1.26);
    E(c, 148, 108, 2.2, 2.2, '#c87a30');
    E(c, 108, 142, 28, 31, '#9c8a72', -0.15);
    for (let i = 0; i < 50; i++) { const x = 82 + r() * 55, y = 106 + r() * 16; c.strokeStyle = ['#463e34', '#6d6252', '#544a3e'][r() * 3 | 0]; c.lineWidth = 2.5 + r(); c.beginPath(); c.moveTo(x, y - 6); c.quadraticCurveTo(x - 2, y, x - 4 + (r() - 0.5) * 4, y + 7 + r() * 6); c.stroke(); }
    c.strokeStyle = '#3b322a'; c.lineWidth = 5; c.beginPath(); c.moveTo(86, 126); c.quadraticCurveTo(100, 117, 114, 123); c.stroke();
    c.fillStyle = '#8f7b63'; c.beginPath(); c.moveTo(98, 136); c.bezierCurveTo(86, 146, 72, 160, 68, 178); c.bezierCurveTo(64, 194, 88, 198, 95, 186); c.bezierCurveTo(103, 174, 108, 152, 110, 140); c.closePath(); c.fill();
    c.fillStyle = '#b29c80'; c.beginPath(); c.moveTo(101, 138); c.bezierCurveTo(92, 150, 82, 164, 78, 177); c.bezierCurveTo(77, 183, 86, 185, 90, 179); c.bezierCurveTo(96, 166, 102, 152, 104, 141); c.closePath(); c.fill();
    E(c, 79, 177, 5, 4, '#d4c0a2', -0.6);
    for (let i = 0; i < 60; i++) { const x = 92 + r() * 44, y = 190 + r() * 10; c.strokeStyle = ['#857a69', '#6d6252', '#9a8f7c'][r() * 3 | 0]; c.lineWidth = 2.4 + r(); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + (r() - 0.5) * 5, y + 8, x + (r() - 0.5) * 6, y + 14 + r() * 10); c.stroke(); }
    const r2 = rng(11);
    const arm = (x1, y1, x2, y2, w) => {
      c.strokeStyle = '#5f5548'; c.lineWidth = w; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      for (let i = 0; i < 60; i++) { const t = r2(), x = x1 + (x2 - x1) * t + (r2() - 0.5) * w * 0.8, y = y1 + (y2 - y1) * t + (r2() - 0.5) * w * 0.6; c.strokeStyle = ['#463e34', '#7c705f', '#6d6252'][r2() * 3 | 0]; c.lineWidth = 2.2; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r2() - 0.5) * 3, y + 6 + r2() * 5); c.stroke(); }
    };
    if (o.arm === 'up') { arm(130, 170, 118, 196, 26); L(c, 112, 196, 100, 178, '#8a5c34', 6); E(c, 99, 176, 7, 5, '#8a5c34', -0.4); E(c, 98, 175, 4, 2.6, '#e6d8b0', -0.4); E(c, 114, 198, 13, 9, '#9c8a72', -0.3); }
    else { arm(128, 168, 104, 196, 26); L(c, 96, 196, 72, 236, '#8a5c34', 6); E(c, 70, 237, 7, 4, '#8a5c34', -0.9); E(c, 98, 198, 13, 9, '#9c8a72', -0.5); }
    if (o.arms === 'up') { arm(214, 160, 236, 120, 26); E(c, 238, 116, 12, 10, '#9c8a72'); }
    else { arm(214, 178, 188, 228, 28); E(c, 182, 234, 15, 10, '#9c8a72', 0.2); for (let k = 0; k < 4; k++) E(c, 171 + k * 6, 241, 3.5, 5.5, '#9c8a72'); }
    [[136, 270], [196, 274]].forEach(([x, y]) => { E(c, x, y, 27, 12, '#9c8a72'); for (let k = 0; k < 5; k++) E(c, x - 20 + k * 8, y - 7 + Math.abs(k - 1), 5 - k * 0.4, 5 - k * 0.4, '#8a7862'); });
    c.restore();
  }
  const TS = 0.4, tp = (x, y) => [Math.round((x - 58) * TS), Math.round((y - 38) * TS)];
  function trollPost(o) {
    return c => {
      const [lx, ly] = tp(96, 132), [rx, ry] = tp(116, 130), [mx, my] = tp(108, 186);
      if (o.eyes === 'open') { px(c, lx, ly, '#1a1410', 2, 2); px(c, rx, ry, '#1a1410', 2, 2); px(c, lx, ly, '#ffffff'); px(c, rx, ry, '#ffffff'); }
      else if (o.eyes === 'angry') { px(c, lx, ly, '#1a1410', 2, 2); px(c, rx, ry, '#1a1410', 2, 2); px(c, lx - 1, ly - 2, '#3b322a', 3, 1); px(c, rx, ry - 2, '#3b322a', 3, 1); }
      else { px(c, lx - 1, ly + 1, '#3b322a', 3, 1); px(c, lx, ly, '#3b322a'); px(c, rx - 1, ry + 1, '#3b322a', 3, 1); px(c, rx, ry, '#3b322a'); }
      if (o.mouth === 'chew') px(c, mx - 1, my, '#3a1a1a', 4, 3);
      else if (o.mouth === 'frown') { px(c, mx - 2, my + 1, '#3b322a', 5, 1); px(c, mx - 3, my + 2, '#3b322a'); px(c, mx + 3, my + 2, '#3b322a'); }
      else { px(c, mx - 2, my, '#3b322a', 5, 1); px(c, mx - 3, my - 1, '#3b322a'); px(c, mx + 3, my - 1, '#3b322a'); }
    };
  }
  function trollSprite(o) { return pixelize(94, 102, c => trollVec(c, o), { post: trollPost(o), ax: 50, ay: 101 }); }

  // Santa elf (units -32..32 x 10..114, scale .24 → 18x27 px). Faces right; flip for left.
  function elfVec(c, o) {
    c.save(); c.translate(9, -1.5); c.scale(0.24, 0.24);
    const lean = o.pose === 'skateA' ? -0.12 : o.pose === 'skateB' ? -0.2 : 0;
    c.rotate(lean);
    if (o.pose === 'skateA' || o.pose === 'skateB') {
      const f = o.pose === 'skateA' ? 1 : -1;
      c.fillStyle = '#6b4a2a'; c.fillRect(-16 + f * 4, 98, 11, 12); c.fillRect(5 - f * 4, 96, 11, 12);
      c.fillStyle = '#d9e2e8'; c.fillRect(-20 + f * 4, 111, 18, 3); c.fillRect(2 - f * 4, 109, 18, 3);
    } else { c.fillStyle = '#6b4a2a'; c.fillRect(-16, 98, 11, 12); c.fillRect(5, 98, 11, 12); c.fillStyle = '#d9e2e8'; c.fillRect(-20, 111, 18, 3); c.fillRect(2, 111, 18, 3); }
    c.fillStyle = '#2f8a4a'; c.beginPath(); c.moveTo(-20, 98); c.lineTo(-14, 64); c.lineTo(14, 64); c.lineTo(20, 98); c.fill();
    c.fillStyle = '#e2b048'; c.fillRect(-17, 82, 34, 6); c.fillStyle = '#6b4a2a'; c.fillRect(-3, 82, 6, 6);
    c.lineCap = 'round';
    if (o.pose === 'cheer') { L(c, -14, 70, -26, 44, '#2f8a4a', 8); L(c, 14, 70, 26, 44, '#2f8a4a', 8); E(c, -27, 41, 5, 5, '#f2c6a0'); E(c, 27, 41, 5, 5, '#f2c6a0'); }
    else if (o.pose === 'fish') { L(c, -14, 70, -22, 86, '#2f8a4a', 8); L(c, 14, 70, 30, 76, '#2f8a4a', 8); E(c, 31, 77, 5, 5, '#f2c6a0'); E(c, -22, 88, 5, 5, '#f2c6a0'); }
    else { L(c, -14, 70, -30, 58, '#2f8a4a', 8); L(c, 14, 70, 30, 82, '#2f8a4a', 8); E(c, -31, 56, 5, 5, '#f2c6a0'); E(c, 31, 84, 5, 5, '#f2c6a0'); }
    E(c, 0, 52, 15, 14, '#f2c6a0');
    c.fillStyle = '#f2c6a0'; c.beginPath(); c.moveTo(-13, 50); c.lineTo(-25, 41); c.lineTo(-12, 57); c.fill(); c.beginPath(); c.moveTo(13, 50); c.lineTo(25, 41); c.lineTo(12, 57); c.fill();
    E(c, -7, 57, 4.5, 3, '#f0918a'); E(c, 7, 57, 4.5, 3, '#f0918a');
    const hat = o.hat || '#c8352e';
    c.fillStyle = hat; c.beginPath(); c.moveTo(-16, 42); c.quadraticCurveTo(0, 10, 32, 18); c.quadraticCurveTo(10, 26, 16, 42); c.fill();
    c.fillStyle = '#f6f2ea'; c.fillRect(-17, 38, 34, 7); E(c, 33, 18, 6, 6, '#f6f2ea');
    c.restore();
  }
  function elfPost(o) { return c => { px(c, 7, 10, '#1a1410'); px(c, 10, 10, '#1a1410'); if (o.pose === 'cheer') px(c, 8, 12, '#7a3412', 2, 1); }; }
  function elfSprite(o) { return pixelize(18, 27, c => elfVec(c, o), { post: elfPost(o), ax: 9, ay: 26 }); }
  const ELF_HAND = [17, 18];   // fishing hand in the outlined elf sprite, facing right

  // Greedy goblin (units 20..128 x 32..112, scale .28 → 32x24 px).
  function decoyVec(c) {   // a painted wooden goblin on a stick: same outline, but plank-brown with nails and a painted face
    c.save(); c.scale(0.28, 0.28); c.translate(-20, -32);
    c.fillStyle = '#5a3a22'; c.fillRect(70, 84, 10, 30);
    c.fillStyle = '#c87a30'; c.beginPath(); c.ellipse(75, 64, 25, 23, 0, 0, TAU); c.fill();
    c.beginPath(); c.moveTo(54, 56); c.lineTo(20, 38); c.lineTo(54, 72); c.fill(); c.beginPath(); c.moveTo(96, 56); c.lineTo(130, 38); c.lineTo(96, 72); c.fill();
    c.strokeStyle = '#a0522d'; c.lineWidth = 2.5; [52, 62, 72].forEach(y => { c.beginPath(); c.moveTo(52, y); c.lineTo(98, y + 2); c.stroke(); });
    E(c, 66, 60, 6, 6, '#f6efe2'); E(c, 84, 60, 6, 6, '#f6efe2');
    c.strokeStyle = '#3a1a1a'; c.lineWidth = 3; c.beginPath(); c.moveTo(62, 76); c.quadraticCurveTo(75, 84, 88, 76); c.stroke();
    c.restore();
  }
  function decoySprite() { return pixelize(32, 24, decoyVec, { post: c => { px(c, 12, 8, '#1a1410'); px(c, 18, 8, '#1a1410'); px(c, 9, 6, '#d9e2e8'); px(c, 21, 6, '#d9e2e8'); }, ax: 16, ay: 23 }); }
  function gobVec(c, o) {
    c.save(); c.scale(0.28, 0.28); c.translate(-20, -32);
    c.fillStyle = '#6b4a2a'; c.beginPath(); c.moveTo(42, 112); c.lineTo(48, 76); c.lineTo(102, 76); c.lineTo(108, 112); c.fill();
    E(c, 75, 64, 25, 23, '#6fa23a');
    c.fillStyle = '#6fa23a'; c.beginPath(); c.moveTo(54, 56); c.lineTo(20, 38); c.lineTo(54, 72); c.fill(); c.beginPath(); c.moveTo(96, 56); c.lineTo(130, 38); c.lineTo(96, 72); c.fill();
    c.fillStyle = '#4f7d2a'; c.beginPath(); c.moveTo(52, 60); c.lineTo(32, 48); c.lineTo(52, 66); c.fill(); c.beginPath(); c.moveTo(98, 60); c.lineTo(118, 48); c.lineTo(98, 66); c.fill();
    c.fillStyle = '#5a3d2a'; c.beginPath(); c.moveTo(50, 56); c.quadraticCurveTo(75, 28, 100, 56); c.quadraticCurveTo(75, 45, 50, 56); c.fill();
    E(c, 75, 69, 6, 7, '#5e8f2e');
    if (o.pose === 'hit') { E(c, 75, 80, 6, 5, '#3a1a1a'); }
    else { c.fillStyle = '#3a1a1a'; c.beginPath(); c.moveTo(60, 75); c.quadraticCurveTo(75, 90, 90, 75); c.closePath(); c.fill(); }
    if (o.pose === 'grab') { L(c, 100, 90, 112, 60, '#6fa23a', 9); E(c, 114, 54, 10, 10, '#f3c94a'); E(c, 114, 54, 6.5, 6.5, '#e2b048'); }
    else { L(c, 100, 92, 112, 84, '#6fa23a', 9); L(c, 50, 92, 38, 84, '#6fa23a', 9); }
    c.restore();
  }
  function gobPost(o) {
    return c => {
      if (o.pose === 'hit') { [[12, 8], [18, 8]].forEach(([x, y]) => { px(c, x, y, '#1a1410'); px(c, x + 1, y + 1, '#1a1410'); px(c, x + 1, y, '#1a1410'); px(c, x, y + 1, '#1a1410'); }); }
      else { px(c, 12, 8, '#ffe14a', 2, 2); px(c, 18, 8, '#ffe14a', 2, 2); px(c, 13, 9, '#1a1410'); px(c, 18, 9, '#1a1410'); px(c, 11, 7, '#2c3a14', 2, 1); px(c, 19, 7, '#2c3a14', 2, 1);
        if (o.pose !== 'hit') { px(c, 13, 13, '#ffffff'); px(c, 15, 13, '#ffffff'); px(c, 17, 13, '#ffffff'); } }
    };
  }
  function gobSprite(o) { return pixelize(32, 24, c => gobVec(c, o), { post: gobPost(o), ax: 16, ay: 23 }); }

  function coinSprite(f) {
    return pixelize(7, 7, c => { const w = f ? 1.6 : 3.4; E(c, 3.5, 3.5, w, 3.4, '#9c6d16'); E(c, 3.5, 3.5, w * 0.72, 2.6, '#f3c94a'); }, {
      post: c => { if (!f) { px(c, 2, 2, '#ffe08a'); px(c, 3, 2, '#ffe08a'); } }, ax: 3.5, ay: 7, outline: false });
  }
  function secretSprite(f) {   // a big star coin
    return pixelize(11, 11, c => { const w = f ? 2.6 : 5.2; E(c, 5.5, 5.5, w, 5.2, '#9c6d16'); E(c, 5.5, 5.5, w * 0.78, 4.1, '#ffd36a'); }, {
      post: c => { if (!f) { px(c, 5, 2, '#ffffff'); px(c, 4, 4, '#ffffff', 3, 1); px(c, 5, 3, '#ffffff', 1, 4); px(c, 3, 5, '#ffffff', 5, 1); } }, ax: 5.5, ay: 11 });
  }
  // The God Santa Investor: an original jolly sky-merchant on a golden cloud (Santa hat with a coin pompom, halo, round spectacles, a ledger with a rising line)
  function santaVec(c) {
    c.strokeStyle = '#ffe08a'; c.lineWidth = 2; c.beginPath(); c.ellipse(46, 6, 14, 3, 0, 0, TAU); c.stroke();
    [[18, 88, 14, 9], [34, 92, 16, 8], [56, 92, 17, 8], [74, 88, 14, 9], [46, 84, 22, 9]].forEach(([x, y, rx, ry]) => E(c, x, y, rx, ry, '#ffe08a'));
    [[24, 84, 10, 6], [44, 80, 14, 6], [66, 84, 10, 6]].forEach(([x, y, rx, ry]) => E(c, x, y, rx, ry, '#f6efe2'));
    E(c, 46, 64, 30, 22, '#c8352e'); c.fillStyle = '#e2b048'; c.fillRect(17, 66, 58, 5); c.fillStyle = '#9c6d16'; c.fillRect(42, 65, 8, 7);
    c.fillStyle = '#f6f2ea'; c.fillRect(44, 42, 4, 40);
    L(c, 72, 56, 84, 34, '#c8352e', 8); E(c, 85, 31, 5, 5, '#f6f2ea');
    L(c, 20, 58, 14, 66, '#c8352e', 8);
    c.fillStyle = '#f6efe2'; c.fillRect(2, 58, 20, 15); c.fillStyle = '#e2b048'; c.fillRect(1, 57, 22, 2); c.fillRect(1, 72, 22, 2);
    c.strokeStyle = '#2f8a4a'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(4, 70); c.lineTo(9, 66); c.lineTo(13, 68); c.lineTo(20, 60); c.stroke();
    E(c, 46, 46, 19, 20, '#f6f2ea'); c.fillStyle = '#f6f2ea'; c.beginPath(); c.moveTo(30, 52); c.lineTo(46, 72); c.lineTo(62, 52); c.fill();
    E(c, 46, 35, 12, 10, '#f2c6a0'); E(c, 38, 38, 3.4, 2.4, '#f0918a'); E(c, 54, 38, 3.4, 2.4, '#f0918a'); E(c, 46, 37, 2.6, 2.2, '#e8a88a');
    c.strokeStyle = '#e2b048'; c.lineWidth = 1.2; c.beginPath(); c.arc(41, 34, 3.6, 0, TAU); c.stroke(); c.beginPath(); c.arc(51, 34, 3.6, 0, TAU); c.stroke(); L(c, 44.6, 34, 47.4, 34, '#e2b048', 1);
    c.fillStyle = '#c8352e'; c.beginPath(); c.moveTo(32, 28); c.quadraticCurveTo(44, 4, 66, 10); c.quadraticCurveTo(54, 16, 60, 28); c.fill();
    c.fillStyle = '#f6f2ea'; c.fillRect(31, 25, 30, 6); E(c, 67, 10, 5.5, 5.5, '#f3c94a'); E(c, 67, 10, 3.6, 3.6, '#e2b048');
  }
  function santaSprite() { return pixelize(92, 100, santaVec, { post: c => { px(c, 40, 34, '#1a1410', 2, 1); px(c, 50, 34, '#1a1410', 2, 1); px(c, 44, 41, '#7a3412', 4, 1); }, ax: 46, ay: 99 }); }
  function eelSprite(f) {
    return pixelize(24, 8, c => {
      c.lineWidth = 3.2; c.strokeStyle = '#4a5a50'; c.beginPath();
      for (let i = 0; i <= 20; i++) { const x = 2 + i, y = 4 + Math.sin(i * 0.5 + f * 1.6) * 1.6; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke();
      c.lineWidth = 1.2; c.strokeStyle = '#8a9a7a'; c.beginPath();
      for (let i = 0; i <= 20; i++) { const x = 2 + i, y = 5 + Math.sin(i * 0.5 + f * 1.6) * 1.6; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke();
    }, { post: c => px(c, 21, 3 + Math.round(Math.sin(10 + f * 1.6) * 1.6), '#ffe14a'), ax: 12, ay: 8 });
  }
  function bucketSprite() {
    return pixelize(13, 12, c => { c.fillStyle = '#6b4a2a'; c.beginPath(); c.moveTo(1, 2); c.lineTo(12, 2); c.lineTo(10.5, 12); c.lineTo(2.5, 12); c.fill();
      c.fillStyle = '#8a5c34'; c.fillRect(2, 5, 9, 1.4); c.fillRect(2.5, 9, 8, 1.4); E(c, 6.5, 2.2, 5.5, 1.5, '#1c3f63'); }, { ax: 6.5, ay: 12 });
  }
  function magSprite(tilt) {
    return pixelize(20, 20, c => { c.save(); c.translate(10, 10); c.rotate(tilt ? -0.7 : 0); c.translate(-10, -10);
      L(c, 4, 17, 9.5, 11, '#6b4a2a', 3); E(c, 12.5, 7.5, 6, 6, '#e2b048'); E(c, 12.5, 7.5, 4.2, 4.2, '#bfe4f7'); c.restore(); },
    { post: c => { if (!tilt) { px(c, 10, 5, '#ffffff'); px(c, 11, 4, '#ffffff'); } }, ax: 12, ay: 8 });
  }
  function iceHole() { return pixelize(30, 9, c => { E(c, 15, 4.5, 14.5, 4.2, '#e8f6fc'); E(c, 15, 4.7, 12, 3.2, '#1c3f63'); E(c, 15, 4, 9, 1.6, '#245a8a'); }, { ax: 15, ay: 6, outline: false }); }
  function gobHole(front) {
    return pixelize(36, 12, c => {
      if (!front) { E(c, 18, 6, 17.5, 5.6, '#4a3a40'); E(c, 18, 6, 15, 4.2, '#120c10'); }
      else { c.save(); c.beginPath(); c.rect(0, 6, 36, 6); c.clip(); E(c, 18, 6, 17.5, 5.6, '#4a3a40'); E(c, 18, 5.4, 15, 4.2, 'rgba(0,0,0,0)'); c.restore();
        c.globalCompositeOperation = 'destination-out'; E(c, 18, 5.2, 15, 4.2, '#000'); c.globalCompositeOperation = 'source-over'; }
    }, { ax: 18, ay: 6, outline: false });
  }
  function bowlSprite(big) {
    const w = big ? 28 : 16, h = big ? 11 : 7;
    return pixelize(w, h, c => { c.fillStyle = '#8a5c34'; c.beginPath(); c.ellipse(w / 2, 2.2, w / 2 - 0.5, 2, 0, 0, TAU); c.fill();
      c.beginPath(); c.moveTo(0.5, 2.2); c.quadraticCurveTo(w / 2, h * 1.5, w - 0.5, 2.2); c.fill(); c.fillStyle = '#6b4a2a'; c.fillRect(1.5, 3.5, w - 3, 1); E(c, w / 2, 2.2, w / 2 - 2, 1.3, '#3a2a1e'); },
    { ax: w / 2, ay: h });
  }

  // ------------------------------------------------------------------ feast helpers (original art, v2.4)
  // A small generic folk figure in a 20x26 box (feet at y 25, faces right). f = 1: the eating hand is at the mouth.
  function folkVec(c, o, f) {
    const b = o.big ? 1.25 : 1, sk = o.skin || '#f2c6a0';
    c.fillStyle = o.legs || '#3a2a1e'; c.fillRect(6.5, 19, 2.6, 6); c.fillRect(11, 19, 2.6, 6);
    c.fillStyle = o.body; c.beginPath(); c.moveTo(10 - 5 * b, 20.5); c.lineTo(10 - 3.8 * b, 11); c.lineTo(10 + 3.8 * b, 11); c.lineTo(10 + 5 * b, 20.5); c.closePath(); c.fill();
    if (o.stripe) { c.fillStyle = o.stripe; c.fillRect(7.2, 11, 1, 9.5); c.fillRect(11.8, 11, 1, 9.5); }
    if (o.bib) { c.fillStyle = o.bib; c.beginPath(); c.moveTo(7.4, 11); c.lineTo(12.6, 11); c.lineTo(10, 17.5); c.fill(); }
    if (o.belt) { c.fillStyle = o.belt; c.fillRect(10 - 4.6 * b, 16, 9.2 * b, 2.2); E(c, 10, 17.1, 1.9, 1.6, '#ffe08a'); }
    if (o.coat) { c.fillStyle = o.coat; c.fillRect(9.4, 11, 1.2, 9.5); }
    L(c, 10 - 3.6 * b, 12.5, 10 - 5.6 * b, 17, o.body, 2.4); E(c, 10 - 5.8 * b, 17.6, 1.3, 1.3, sk);
    if (o.shield) { E(c, 3.6, 16, 3.3, 3.3, '#f6efe2'); E(c, 3.6, 16, 2.1, 2.1, '#d9e2e8'); }
    E(c, 10, 7.4, 3.8, 3.6, sk);
    if (o.hat === 'horns') { c.fillStyle = '#6c7073'; c.beginPath(); c.ellipse(10, 6.6, 4.2, 3.4, 0, Math.PI, TAU); c.fill(); c.fillRect(5.6, 6.2, 8.8, 1.4);
      L(c, 6.4, 5, 4.2, 1.6, '#f6efe2', 1.4); L(c, 13.6, 5, 15.8, 1.6, '#f6efe2', 1.4); }
    if (o.hat === 'band') { c.fillStyle = o.hatCol || '#c8352e'; c.fillRect(6.1, 4.6, 7.8, 1.7); L(c, 6.4, 5.4, 4.2, 7.6, o.hatCol || '#c8352e', 1); }
    if (o.hat === 'foil') { c.fillStyle = '#d9e2e8'; c.beginPath(); c.moveTo(5.8, 6); c.lineTo(10.4, 0.4); c.lineTo(14.2, 6); c.fill(); c.fillStyle = '#9a8f7c'; c.fillRect(7.6, 3.6, 1, 1); c.fillRect(11, 2.6, 1, 1); }
    if (o.hat === 'cap') { c.fillStyle = o.hatCol || '#245a8a'; c.beginPath(); c.ellipse(10, 5.6, 4, 2.6, 0, Math.PI, TAU); c.fill(); c.fillRect(10, 4.8, 5.6, 1.3); }
    if (o.hat === 'crown') { c.fillStyle = '#f3c94a'; c.beginPath(); c.moveTo(6.4, 5.6); c.lineTo(6.4, 2); c.lineTo(8.2, 3.8); c.lineTo(10, 1.4); c.lineTo(11.8, 3.8); c.lineTo(13.6, 2); c.lineTo(13.6, 5.6); c.fill(); E(c, 10, 3.8, 0.8, 0.8, '#c8352e'); }
    if (o.hat === 'wizard') { c.fillStyle = o.hatCol || '#245a8a'; c.beginPath(); c.moveTo(5, 5.6); c.lineTo(10.6, -3); c.lineTo(15, 5.6); c.fill(); c.fillRect(4.4, 4.8, 11.2, 1.4); c.fillStyle = '#ffe08a'; c.fillRect(9, 1.4, 1.2, 1.2); c.fillRect(11.4, 3.2, 1, 1); }
    if (o.hat === 'bun') { c.fillStyle = '#d9e2e8'; c.beginPath(); c.ellipse(10, 5.4, 4.1, 2.6, 0, Math.PI, TAU); c.fill(); E(c, 10, 2.2, 2.2, 1.8, '#d9e2e8'); c.fillStyle = '#c8352e'; c.fillRect(6, 5.2, 8, 0.9); }
    if (o.hat === 'hood') { c.fillStyle = o.hatCol || '#e0782c'; c.beginPath(); c.ellipse(10, 6.4, 4.8, 4.6, 0, Math.PI * 0.95, Math.PI * 2.05); c.fill(); c.fillRect(5.2, 6, 1.4, 5); c.fillRect(13.4, 6, 1.4, 5); }
    if (o.hat === 'hair') { c.fillStyle = o.hatCol || '#5a3b24'; c.beginPath(); c.ellipse(10, 5.4, 4, 2.4, 0, Math.PI, TAU); c.fill(); }
    const it = o.item, sign = it === 'sign', hx = sign ? 15 : f ? 13.4 : 15.6, hy = sign ? (f ? 12 : 13) : f ? 9.4 : 16;
    L(c, 10 + 3.6 * b, 12.5, hx, hy, o.body, 2.4);
    if (it === 'spoon') { L(c, hx, hy, hx + 2.6, hy - 4.2, '#8a5c34', 1); E(c, hx + 3.1, hy - 5, 1.5, 1.1, '#8a5c34', -0.9); }
    if (it === 'bigspoon') { L(c, hx, hy, hx + 4, hy - 6.6, '#d9e2e8', 1.2); E(c, hx + 4.6, hy - 7.6, 1.9, 1.4, '#d9e2e8', -0.9); }
    if (it === 'mug') { c.fillStyle = '#8a5c34'; c.fillRect(hx - 0.6, hy - 3.6, 3.6, 4.2); c.fillStyle = '#f6f2ea'; c.fillRect(hx - 0.8, hy - 4.4, 4, 1.4); L(c, hx + 3, hy - 2.6, hx + 4, hy - 1.4, '#8a5c34', 0.8); }
    if (it === 'cheese') { c.fillStyle = '#a0522d'; c.fillRect(hx - 1.4, hy - 4.4, 5, 4); c.fillStyle = '#e0782c'; c.fillRect(hx - 1.4, hy - 4.4, 5, 1.2); L(c, hx + 3.8, hy - 5, hx + 5.6, hy - 7.4, '#d9e2e8', 0.9); }
    if (it === 'waffle') { c.fillStyle = '#e2b048'; c.beginPath(); c.moveTo(hx + 1.6, hy + 1); c.lineTo(hx - 1.6, hy - 2.6); c.arc(hx, hy - 3.2, 1.6, Math.PI, TAU); c.arc(hx + 3.2, hy - 3.2, 1.6, Math.PI, TAU); c.lineTo(hx + 1.6, hy + 1); c.fill(); c.fillStyle = '#9c6d16'; c.fillRect(hx, hy - 3, 0.6, 2.6); c.fillRect(hx + 2.2, hy - 3, 0.6, 2.6); }
    if (it === 'ladle') { L(c, hx, hy, hx + 1, hy - 6, '#9a8f7c', 0.9); E(c, hx + 1.6, hy - 6.6, 2, 1.4, '#9a8f7c'); E(c, hx + 1.6, hy - 7, 1.4, 0.7, '#e6d8b0'); }
    if (it === 'cup') { c.fillStyle = '#e85a8a'; c.fillRect(hx - 0.8, hy - 5, 3.4, 5); c.fillStyle = '#5e8f2e'; c.fillRect(hx - 0.8, hy - 5, 3.4, 1.2); L(c, hx + 1.4, hy - 5, hx + 2.4, hy - 8, '#f6efe2', 0.8); }
    if (it === 'toast') { c.fillStyle = '#e2b048'; c.fillRect(hx - 1.6, hy - 5, 5, 4.6); E(c, hx + 0.9, hy - 5, 2.6, 1.2, '#e2b048'); E(c, hx + 0.9, hy - 2.8, 1.8, 1.4, '#6fa23a'); }
    if (it === 'bottle') { c.fillStyle = '#e0782c'; c.fillRect(hx - 0.6, hy - 5.4, 2.6, 5); c.fillRect(hx, hy - 6.8, 1.4, 1.6); c.fillStyle = '#5e8f2e'; c.fillRect(hx - 0.6, hy - 3.6, 2.6, 1); }
    if (it === 'drum') { L(c, hx, hy, hx + 1.8, hy - 2.4, '#f6efe2', 1); E(c, hx + 2.8, hy - 3.6, 2.2, 1.7, '#a0522d', -0.7); }
    if (sign) { L(c, hx, hy, hx, hy - 10, '#6b4a2a', 1); c.fillStyle = '#d2c294'; c.fillRect(hx - 4, hy - 15.5, 8.4, 6.4);
      if (o.sign === 'komle') E(c, hx + 0.2, hy - 12.3, 2.2, 2.1, '#9a8f7c'); else { c.fillStyle = '#8a5c34'; c.beginPath(); c.moveTo(hx - 2.8, hy - 13.4); c.quadraticCurveTo(hx + 0.2, hy - 9.6, hx + 3.2, hy - 13.4); c.fill(); E(c, hx + 0.2, hy - 13.4, 3, 0.8, '#e6d8b0'); }
      L(c, hx - 3.2, hy - 14.8, hx + 3.6, hy - 9.8, '#c8352e', 0.9); L(c, hx + 3.6, hy - 14.8, hx - 3.2, hy - 9.8, '#c8352e', 0.9); }
    E(c, hx, hy, 1.3, 1.3, sk);
  }
  function folkPost(o, f) {
    return c => {
      if (o.shades) { px(c, 9, 6, '#1a1410', 5, 1); px(c, 9, 7, '#1a1410', 1, 1); px(c, 12, 7, '#1a1410', 1, 1); }
      else { px(c, 10, 6, '#1a1410'); px(c, 12, 6, '#1a1410'); }
      if (o.grumpy) { px(c, 9, 5, '#1a1410', 2, 1); px(c, 12, 5, '#1a1410', 2, 1); px(c, 10, 9, '#1a1410', 2, 1); }
      else px(c, 11, 9, f ? '#7a3412' : '#b05a6e', f ? 2 : 1, 1);
    };
  }
  function folkSprite(o, f) { return pixelize(20, 26, c => folkVec(c, o, f), { post: folkPost(o, f), ax: 10, ay: 25 }); }
  function spoonHelper(f) {   // a wooden spoon with a face, hopping into the bowl
    return pixelize(10, 16, c => { L(c, 5, 15, 5, 7, '#8a5c34', 1.8); E(c, 5, 4.6, 3.6, 4, '#8a5c34'); E(c, 5, 4.2, 2.6, 2.9, '#a0522d'); if (f) E(c, 5, 2.6, 2.4, 1.6, '#e6d8b0'); L(c, 5, 10, 2.4, 12.4, '#8a5c34', 0.9); L(c, 5, 10, 7.6, 12.4, '#8a5c34', 0.9); },
      { post: c => { px(c, 3, 4, '#1a1410'); px(c, 6, 4, '#1a1410'); px(c, 4, 6, '#7a3412', 2, 1); }, ax: 5, ay: 15 });
  }
  function devilHelper(f) {   // a small red imp with bat wings and a spoon-tipped pitchfork
    return pixelize(18, 18, c => {
      c.fillStyle = '#3a1a1a'; const wy = f ? 3 : 6; c.beginPath(); c.moveTo(7, 9); c.lineTo(1, wy); c.lineTo(3, 11); c.fill(); c.beginPath(); c.moveTo(10, 9); c.lineTo(16, wy); c.lineTo(14, 11); c.fill();
      L(c, 5, 14, 2, 15, '#c8352e', 1); c.fillStyle = '#c8352e'; c.beginPath(); c.moveTo(1, 14.2); c.lineTo(2.4, 16.4); c.lineTo(3, 14); c.fill();
      E(c, 8.5, 12, 3.6, 4, '#c8352e'); E(c, 8.5, 6.4, 3.4, 3.1, '#c8352e');
      c.fillStyle = '#f6efe2'; c.beginPath(); c.moveTo(5.6, 4.4); c.lineTo(5, 1.4); c.lineTo(7, 3.6); c.fill(); c.beginPath(); c.moveTo(11.4, 4.4); c.lineTo(12, 1.4); c.lineTo(10, 3.6); c.fill();
      L(c, 13, 16, 15, f ? 4 : 6, '#575b5e', 1); E(c, 15.2, f ? 3 : 5, 1.4, 1.1, '#d9e2e8'); L(c, 11.6, 11, 14, f ? 9 : 11, '#c8352e', 1.6);
      L(c, 7, 15.6, 6.6, 17.4, '#3a1a1a', 1.2); L(c, 10, 15.6, 10.4, 17.4, '#3a1a1a', 1.2);
    }, { post: c => { px(c, 7, 6, '#ffe14a'); px(c, 10, 6, '#ffe14a'); px(c, 8, 8, '#3a1a1a', 2, 1); }, ax: 9, ay: 17 });
  }
  function pokeDemon(f) {   // a floating purple demon with a poke bowl and chopsticks
    return pixelize(22, 22, c => {
      c.fillStyle = '#6a4f8a'; c.beginPath(); c.moveTo(5, 10); c.quadraticCurveTo(11, 26, 17, 10); c.fill(); E(c, 11, 9, 6.4, 6.2, '#6a4f8a');
      c.fillStyle = '#f3c94a'; c.beginPath(); c.moveTo(6, 5); c.lineTo(4, 0.6); c.lineTo(8, 3.6); c.fill(); c.beginPath(); c.moveTo(16, 5); c.lineTo(18, 0.6); c.lineTo(14, 3.6); c.fill();
      c.fillStyle = '#f6f2ea'; c.beginPath(); c.moveTo(4, 14); c.quadraticCurveTo(11, 22, 18, 14); c.fill(); E(c, 11, 14, 7, 1.8, '#f6f2ea');
      c.fillStyle = '#f0918a'; c.fillRect(6, 12.4, 2.2, 1.8); c.fillRect(9.6, 12, 2.2, 1.8); c.fillStyle = '#5aa84a'; c.fillRect(13.4, 12.6, 2, 1.4); c.fillStyle = '#f3c94a'; c.fillRect(8.6, 13.2, 1.2, 1);
      L(c, 17, f ? 7 : 9, 13, f ? 12 : 13, '#8a5c34', 0.8); L(c, 18, f ? 8 : 10, 14, f ? 12.6 : 13.6, '#8a5c34', 0.8);
    }, { post: c => { px(c, 8, 8, '#3ee0a0'); px(c, 13, 8, '#3ee0a0'); px(c, 9, 10, '#1a1410', 4, 1); }, ax: 11, ay: 21 });
  }
  function cuisinePot(f) {   // Destined Cuisine: a copper pot that was always meant to be eaten, under a swirl of starry steam
    return pixelize(22, 22, c => {
      c.strokeStyle = '#7a5cd6'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(11, 10); c.bezierCurveTo(f ? 6 : 16, 7, f ? 16 : 6, 4, 11, 1); c.stroke();
      E(c, 11, 11.4, 8, 2.2, '#e6d8b0'); c.fillStyle = '#c87a30'; c.beginPath(); c.moveTo(3, 11.5); c.quadraticCurveTo(3, 21, 11, 20.5); c.quadraticCurveTo(19, 21, 19, 11.5); c.fill();
      c.fillStyle = '#9c6d16'; c.fillRect(1, 12, 3, 1.6); c.fillRect(18, 12, 3, 1.6); c.fillRect(4, 19.6, 2, 2); c.fillRect(16, 19.6, 2, 2);
      c.fillStyle = '#ffe08a'; c.fillRect(f ? 4 : 16, f ? 2 : 4, 1.4, 1.4); c.fillRect(f ? 16 : 5, f ? 5 : 1, 1.2, 1.2);
    }, { post: c => { px(c, 8, 15, '#1a1410'); px(c, 13, 15, '#1a1410'); px(c, 10, 17, '#7a3412', 2, 1); }, ax: 11, ay: 21 });
  }
  function factory(f) {   // Fjordland Production Facility: a wooden porridge works with a blue roof, a chimney and a porridge pipe
    return pixelize(38, 32, c => {
      c.fillStyle = '#575b5e'; c.fillRect(22, 1, 4.5, 10);
      c.fillStyle = '#8a5c34'; c.fillRect(2, 13, 26, 18); c.fillStyle = '#6b4a2a'; for (let y = 16; y < 31; y += 4) c.fillRect(2, y, 26, 0.8);
      c.fillStyle = '#245a8a'; c.beginPath(); c.moveTo(0, 14); c.lineTo(15, 3); c.lineTo(30, 14); c.fill();
      c.fillStyle = f ? '#ffe08a' : '#ffd36a'; c.fillRect(5, 17, 5, 4); c.fillRect(19, 17, 5, 4); c.fillStyle = '#5a3b24'; c.fillRect(12, 22, 5, 9);
      c.fillStyle = '#f6efe2'; c.fillRect(8, 9.4, 14, 2.6);
      c.fillStyle = '#9a8f7c'; c.fillRect(28, 20, 7, 3); c.fillRect(33, 20, 3, 6); c.fillStyle = '#e6d8b0'; c.fillRect(34, 26, 1.4, f ? 3 : 2);
      E(c, 34.6, 30.4, 3.4, 1.4, '#8a5c34');
    }, { post: c => { px(c, 10, 10, '#245a8a', 1, 1); px(c, 14, 10, '#245a8a', 1, 1); px(c, 18, 10, '#245a8a', 1, 1); }, ax: 15, ay: 31 });
  }
  function miniSanta() { return pixelize(40, 44, c => { c.scale(0.43, 0.43); santaVec(c); }, { post: c => { px(c, 17, 14, '#1a1410'); px(c, 21, 14, '#1a1410'); }, ax: 20, ay: 43 }); }
  function goldBowl() {
    return pixelize(27, 15, c => { c.scale(1.5, 1.5); c.fillStyle = '#e2b048'; c.beginPath(); c.ellipse(9, 3, 8.4, 2.2, 0, 0, TAU); c.fill(); c.beginPath(); c.moveTo(0.6, 3); c.quadraticCurveTo(9, 15, 17.4, 3); c.fill();
      E(c, 9, 2.8, 7, 1.5, '#ffe08a'); E(c, 9, 1.6, 3.4, 1.6, '#fff3b8'); c.fillStyle = '#9c6d16'; c.fillRect(2, 5, 14, 0.9); }, { post: c => { px(c, 8, 10, '#ffffff'); px(c, 9, 10, '#ffffff'); }, ax: 13.5, ay: 14 });
  }

  function excavatorSprite(f) {   // Umami Excavator: a little yellow digger, its bucket heaped with savoury porridge and a mushroom
    return pixelize(46, 34, c => {
      c.fillStyle = '#3a2a1e'; c.fillRect(4, 26, 26, 7); E(c, 4, 29.5, 3.5, 3.5, '#3a2a1e'); E(c, 30, 29.5, 3.5, 3.5, '#3a2a1e');
      [8, 14, 20, 26].forEach(x => E(c, x, 29.5, 1.8, 1.8, '#6c7073'));
      c.fillStyle = '#f3c94a'; c.fillRect(3, 17, 28, 9); c.fillStyle = '#e2b048'; c.fillRect(3, 23, 28, 3);
      c.fillStyle = '#f3c94a'; c.fillRect(6, 6, 13, 12); c.fillStyle = '#8fd0e8'; c.fillRect(8, 8, 9, 6); c.fillStyle = '#1a1410'; c.fillRect(5, 5, 15, 1.6);
      E(c, 12.5, 3.6, 4, 2.2, '#c8352e'); E(c, 11, 3, 1, 0.8, '#f6efe2'); E(c, 14, 3.4, 0.9, 0.7, '#f6efe2'); c.fillStyle = '#f6efe2'; c.fillRect(11.7, 4.8, 1.6, 1.4);   // a mushroom on the cab
      const ex = f ? 37 : 39, ey = f ? 9 : 15;
      L(c, 24, 18, 32, f ? 5 : 8, '#e2b048', 3.2); L(c, 32, f ? 5 : 8, ex, ey, '#e2b048', 2.6);
      c.fillStyle = '#6c7073'; c.beginPath(); c.moveTo(ex - 4, ey); c.lineTo(ex + 5, ey); c.lineTo(ex + 3, ey + 7); c.lineTo(ex - 3, ey + 6); c.closePath(); c.fill();
      E(c, ex + 0.5, ey - 0.5, 4.6, 2.4, '#d2c294'); E(c, ex, ey - 1.2, 2.4, 1.3, '#e6d8b0'); E(c, ex + 2.6, ey - 1, 1, 0.8, '#5e8f2e');
    }, { ax: 20, ay: 33 });
  }
  function shakerSprite(f) {   // Xtreme Cinnamon Shaker: a big shaker jar with a lightning X, shaking cinnamon everywhere
    return pixelize(22, 32, c => {
      c.save(); c.translate(11, 18); c.rotate(f ? 0.18 : -0.18); c.translate(-11, -18);
      c.fillStyle = '#c8352e'; c.fillRect(4, 10, 14, 20); c.fillStyle = '#a0522d'; c.fillRect(5, 22, 12, 7);
      c.fillStyle = '#f6efe2'; c.fillRect(4, 12, 14, 7);
      L(c, 7, 13, 15, 18, '#1a1410', 1.6); L(c, 15, 13, 7, 18, '#1a1410', 1.6); L(c, 11, 12.4, 9.5, 15.6, '#f3c94a', 1); L(c, 9.5, 15.6, 12.5, 15.2, '#f3c94a', 1); L(c, 12.5, 15.2, 11, 18.6, '#f3c94a', 1);
      c.fillStyle = '#9a8f7c'; c.fillRect(3, 5, 16, 5.6); E(c, 11, 5, 8, 2.4, '#d9e2e8');
      c.fillStyle = '#3a2a1e'; [[8, 4.6], [11, 4], [14, 4.6], [9.5, 6], [12.5, 6]].forEach(([x, y]) => c.fillRect(x, y, 1, 1));
      c.restore();
      if (f) { c.fillStyle = '#a0522d'; [[3, 1], [8, 0], [15, 1], [19, 2]].forEach(([x, y]) => c.fillRect(x, y, 1.4, 1.4)); }
    }, { ax: 11, ay: 31 });
  }
  function ghostHelper(f) {   // Gluten Ghost: a pale floating sheet hugging a baguette
    return pixelize(18, 20, c => {
      c.fillStyle = '#e8f6fc'; c.beginPath(); c.moveTo(2, 18); c.quadraticCurveTo(1, 2, 9, 1.6); c.quadraticCurveTo(17, 2, 16, 18);
      for (let x = 16; x > 2; x -= 3.5) c.quadraticCurveTo(x - 0.9, f ? 15 : 16.5, x - 1.75, 18); c.fill();
      L(c, 3, 13, 15, 8, '#e0782c', 2.6); L(c, 4, 12.6, 14, 8.2, '#f3c94a', 0.8);
      E(c, 6.6, 7, 1.4, 1.8, '#1a1410'); E(c, 11.4, 7, 1.4, 1.8, '#1a1410'); E(c, 9, 10.6, 1.4, f ? 1.6 : 1, '#1a1410');
    }, { ax: 9, ay: 19 });
  }
  function cartonHelper(f) {   // Oat-Milk Overlord: a big oat-milk carton with a crown, a cape and a straw sceptre
    return pixelize(22, 30, c => {
      c.fillStyle = '#c8352e'; c.beginPath(); c.moveTo(3, 10); c.lineTo(0.6, 26); c.lineTo(21.4, 26); c.lineTo(19, 10); c.fill();
      c.fillStyle = '#f6efe2'; c.fillRect(4, 9, 14, 17); c.beginPath(); c.moveTo(4, 9); c.lineTo(11, 3.6); c.lineTo(18, 9); c.fill();
      c.fillStyle = '#8fc6e0'; c.fillRect(4, 15, 14, 5); c.fillStyle = '#d2c294'; E(c, 11, 17.4, 4, 1.6, '#d2c294');
      c.fillStyle = '#f3c94a'; c.beginPath(); c.moveTo(6.5, 4); c.lineTo(6.5, 0.6); c.lineTo(8.6, 2.4); c.lineTo(11, 0.2); c.lineTo(13.4, 2.4); c.lineTo(15.5, 0.6); c.lineTo(15.5, 4); c.fill();
      L(c, 18, 18, 21, f ? 8 : 10, '#e85a8a', 1.2);
      c.fillStyle = '#3a2a1e'; c.fillRect(6.4, 26, 2.6, 3.4); c.fillRect(13, 26, 2.6, 3.4);
    }, { post: c => { px(c, 9, 11, '#1a1410'); px(c, 13, 11, '#1a1410'); px(c, 9, 10, '#1a1410', 2, 1); px(c, 12, 10, '#1a1410', 2, 1); px(c, 10, 13, '#1a1410', 3, 1); }, ax: 11, ay: 29 });
  }
  function krakenHelper(f) {   // Lutefisk Kraken: a wobbly, pale, jelly-like squid rising out of the ground with tentacles up
    return pixelize(46, 40, c => {
      for (let k = 0; k < 4; k++) { const x = 6 + k * 11; c.strokeStyle = k % 2 ? '#d9e2e8' : '#c9e3f0'; c.lineWidth = 3.2; c.beginPath(); c.moveTo(x, 38);
        c.bezierCurveTo(x + (k < 2 ? -6 : 6), 30, x + (f ? 6 : -6) * (k % 2 ? 1 : -1), 18, x + (k < 2 ? -3 : 3), 10 + (k % 2) * 4); c.stroke(); }
      E(c, 23, 26, 11, 12, '#dfe9f2'); E(c, 23, 22, 8, 8, '#e8f6fc'); E(c, 19, 24, 2.6, 2.6, '#ffffff'); E(c, 27, 24, 2.6, 2.6, '#ffffff');
      c.fillStyle = '#5a3d2a'; c.fillRect(0, 36, 46, 4); E(c, 23, 36.4, 22, 2.6, '#3a2a1e');
    }, { post: c => { px(c, 19, 24, '#1a1410'); px(c, 27, 24, '#1a1410'); px(c, 21, 29, '#1a1410', 5, 1); }, ax: 23, ay: 39 });
  }
  // event props
  function butterSprite() {   // a pat of butter on a little parachute
    return pixelize(20, 24, c => {
      c.fillStyle = '#c8352e'; c.beginPath(); c.arc(10, 8, 8.4, Math.PI, TAU); c.fill(); c.fillStyle = '#f6efe2'; c.beginPath(); c.arc(10, 8, 8.4, Math.PI * 1.33, Math.PI * 1.66); c.lineTo(10, 8); c.fill();
      c.strokeStyle = '#3a2a1e'; c.lineWidth = 0.5; c.beginPath(); c.moveTo(2, 8); c.lineTo(7, 17); c.moveTo(18, 8); c.lineTo(13, 17); c.moveTo(10, 8); c.lineTo(10, 17); c.stroke();
      c.fillStyle = '#f3c94a'; c.fillRect(5.6, 16.6, 8.8, 5.6); c.fillStyle = '#ffe08a'; c.fillRect(5.6, 16.6, 8.8, 1.6);
    }, { ax: 10, ay: 23 });
  }
  function sledSprite(f) {   // an elf on a flying sled with a sack of presents
    return pixelize(34, 18, c => {
      c.strokeStyle = '#e2b048'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(2, 16); c.lineTo(26, 16); c.quadraticCurveTo(31, 16, 31, 11); c.stroke();
      c.fillStyle = '#c8352e'; c.beginPath(); c.moveTo(4, 9); c.lineTo(26, 9); c.lineTo(24, 15); c.lineTo(6, 15); c.fill(); c.fillStyle = '#f3c94a'; c.fillRect(5, 12, 20, 1);
      E(c, 9, 6, 5, 5, '#8a5c34'); c.fillStyle = '#e8f6fc'; c.fillRect(5.6, 3.4, 3, 2.4); c.fillStyle = '#3ee0a0'; c.fillRect(10, 3, 2.4, 2.4);
      E(c, 20, 5.6, 2.6, 2.6, '#f2c6a0'); c.fillStyle = '#2f8a4a'; c.beginPath(); c.moveTo(17, 4.4); c.lineTo(23, 4.4); c.lineTo(f ? 25 : 21, 0); c.fill();
      L(c, 22, 7, 25, f ? 4 : 6, '#2f8a4a', 1.2);
    }, { post: c => { px(c, 21, 5, '#1a1410'); }, ax: 17, ay: 17 });
  }
  function magpieSprite(f) {   // a sneaky magpie with a stolen spoon
    return pixelize(22, 16, c => {
      L(c, 2, 9, 8, 8, '#1a1410', 3); E(c, 11, 8.6, 5.4, 3.6, '#1a1410'); E(c, 11.6, 9.6, 3.4, 2, '#f6efe2');
      c.fillStyle = '#1c3f63'; c.beginPath(); c.moveTo(8, 7); c.lineTo(f ? 4 : 13, f ? 1 : 3); c.lineTo(14, 8); c.fill();
      E(c, 16.4, 6.4, 2.8, 2.6, '#1a1410'); c.fillStyle = '#575b5e'; c.beginPath(); c.moveTo(18.8, 6); c.lineTo(21.6, 7); c.lineTo(18.8, 7.6); c.fill();
      L(c, 19.6, 8.6, 20.6, 13.6, '#d9e2e8', 0.9); E(c, 20.8, 14.4, 1.2, 1, '#d9e2e8');
      L(c, 10, 12, 10, 15, '#575b5e', 0.7); L(c, 12.6, 12, 12.6, 15, '#575b5e', 0.7);
    }, { post: c => { px(c, 17, 6, '#ffffff'); }, ax: 11, ay: 15 });
  }
  function pigSprite() {   // the marzipan pig: pink, round, a red ribbon round its neck
    return pixelize(22, 16, c => {
      E(c, 11, 9.5, 8, 5.4, '#f4a3b8'); E(c, 18, 8.4, 3.6, 3.4, '#f4a3b8'); E(c, 20.6, 8.8, 1.5, 1.4, '#e07a96');
      c.fillStyle = '#e07a96'; c.fillRect(6, 13, 2, 2.6); c.fillRect(13, 13, 2, 2.6); c.fillRect(9, 13.4, 2, 2.2); c.fillRect(16, 12.6, 2, 2.6);
      c.beginPath(); c.moveTo(16, 5.6); c.lineTo(17.4, 2.4); c.lineTo(18.8, 5.6); c.fill();
      L(c, 15.6, 5.8, 15.6, 12, '#c8352e', 1.6); E(c, 15.6, 11.6, 1.4, 1, '#c8352e');
      c.strokeStyle = '#e07a96'; c.lineWidth = 0.8; c.beginPath(); c.arc(2.6, 7.6, 1.4, 0, TAU * 0.75); c.stroke();
      E(c, 9, 7, 2.4, 1.2, '#fbd3dd');
    }, { post: c => { px(c, 18, 7, '#1a1410'); }, ax: 11, ay: 15 });
  }
  function lutefiskSprite(f) {   // a wobbly, translucent slab of lutefisk with stink lines
    return pixelize(22, 18, c => {
      c.fillStyle = '#dfe9f2'; c.beginPath(); c.moveTo(2, 12); c.quadraticCurveTo(8, f ? 5 : 7, 16, 9); c.lineTo(21, 5); c.lineTo(20, 14); c.lineTo(16, 12); c.quadraticCurveTo(8, 17, 2, 12); c.fill();
      E(c, 8, 11, 4, 1.4, '#e8f6fc'); E(c, 4.6, 10.6, 1, 1, '#1a1410');
      c.strokeStyle = '#6fa23a'; c.lineWidth = 0.8; for (let k = 0; k < 3; k++) { const x = 6 + k * 4; c.beginPath(); c.moveTo(x, 6); c.quadraticCurveTo(x + (f ? 1.6 : -1.6), 3.6, x, 1); c.stroke(); }
    }, { ax: 11, ay: 15 });
  }

  // ------------------------------------------------------------------ scenery tools (v2.6)
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const bay = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
  const hexRgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  // A sky from [y, colour] stops, blended with ordered dithering so it stays pixel art.
  function skyCanvas(w, h, stops) {
    const cv0 = canvas(w, h), c = cv0.getContext('2d'), im = c.createImageData(w, h), d = im.data, cols = stops.map(s => hexRgb(s[1]));
    for (let y = 0, i = 0, o = 0; y < h; y++) {
      while (i < stops.length - 2 && y >= stops[i + 1][0]) i++;
      const u = Math.max(0, Math.min(1, ((y - stops[i][0]) / (stops[i + 1][0] - stops[i][0]) - 0.15) / 0.7));
      for (let x = 0; x < w; x++, o += 4) { const p = cols[u > bay(x, y) ? i + 1 : i]; d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = 255; }
    }
    c.putImageData(im, 0, 0);
    return cv0;
  }
  // Soft round light in a few dithered steps. Cached; draw it with glowAt.
  const glowCache = new Map();
  function glow(r, col) {
    const key = r + col; if (glowCache.has(key)) return glowCache.get(key);
    const s = r * 2 + 1, g = canvas(s, s), c = g.getContext('2d'), im = c.createImageData(s, s), d = im.data, p = hexRgb(col);
    for (let y = 0, o = 0; y < s; y++) for (let x = 0; x < s; x++, o += 4) {
      const v = Math.pow(Math.max(0, 1 - Math.hypot(x - r, y - r) / r), 1.5) * 5, q = Math.floor(v + bay(x, y)) / 5;
      d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = Math.min(255, q * 255);
    }
    c.putImageData(im, 0, 0); glowCache.set(key, g); return g;
  }
  function glowAt(c, x, y, r, col, a) { const old = c.globalAlpha; c.globalAlpha = a; c.drawImage(glow(r, col), Math.round(x) - r, Math.round(y) - r); c.globalAlpha = old; }
  // Contact shadow under anything standing on the ground.
  function shadow(x, y, w, a) { cx.globalAlpha = a || 0.28; for (let k = -1; k <= 1; k++) { const hw = Math.round(w / 2 * (k ? 0.72 : 1)); cx.fillStyle = '#0f1730'; cx.fillRect(Math.round(x) - hw, Math.round(y) + k, hw * 2, 1); } cx.globalAlpha = 1; }
  // A pine in tiers: lit on the left, dark on the right, with snow lying on each tier.
  function pine(c, x, by, h, hw, cols, snow) {
    const [dark, mid, lit] = cols, n = Math.max(3, Math.round(h / 11)), step = (h - 5) / (n + 0.6);
    c.fillStyle = '#3a2a1e'; c.fillRect(x - 1.3, by - 5, 2.6, 6);
    for (let k = 0; k < n; k++) {
      const yb = by - 3 - k * step, yt = k === n - 1 ? by - h : yb - step * 1.75, w = hw * (1 - k / (n + 0.5));
      c.fillStyle = mid; c.beginPath(); c.moveTo(x, yt); c.lineTo(x - w, yb);
      for (let j = 0; j < 4; j++) c.quadraticCurveTo(x - w + (j + 0.5) * w / 2, yb + 3, x - w + (j + 1) * w / 2, yb - (j === 1 ? 0.4 : 0));
      c.closePath(); c.fill();
      c.fillStyle = dark; c.beginPath(); c.moveTo(x, yt); c.lineTo(x + w, yb); c.quadraticCurveTo(x + w * 0.55, yb + 2, x + w * 0.1, yb + 0.6); c.closePath(); c.fill();
      if (lit) { c.strokeStyle = lit; c.lineWidth = 0.9; c.beginPath(); c.moveTo(x - w * 0.2, yb - step * 0.7); c.lineTo(x - w * 0.62, yb - 0.6); c.stroke(); }
      if (snow) { c.fillStyle = snow[0]; c.beginPath(); c.moveTo(x, yt - 0.4); c.lineTo(x - w * 0.98, yb - 0.2); c.quadraticCurveTo(x - w * 0.6, yb - step * 0.28, x - w * 0.34, yb - step * 0.5); c.quadraticCurveTo(x - w * 0.12, yb - step * 0.62, x + 0.4, yt + 3.4); c.closePath(); c.fill();
        c.fillStyle = snow[1]; c.beginPath(); c.moveTo(x, yt); c.lineTo(x + w * 0.72, yb - step * 0.5); c.lineTo(x + w * 0.3, yb - step * 0.75); c.lineTo(x + 0.4, yt + 3.4); c.closePath(); c.fill(); }
    }
  }
  // Mountains from [x, y of the top, half width], each with a lit side, a shaded side and a jagged snow cap.
  function peaks(c, list, base, lit, shade, cap) {
    list.forEach(([x, y, w]) => {
      const h = base - y;
      c.fillStyle = lit; c.beginPath(); c.moveTo(x - w, base); c.lineTo(x - w * 0.55, y + h * 0.5); c.lineTo(x - w * 0.42, y + h * 0.44); c.lineTo(x, y); c.lineTo(x + w * 0.1, base); c.fill();
      c.fillStyle = shade; c.beginPath(); c.moveTo(x, y); c.lineTo(x + w * 0.38, y + h * 0.38); c.lineTo(x + w * 0.52, y + h * 0.46); c.lineTo(x + w, base); c.lineTo(x - w * 0.12, base); c.lineTo(x + w * 0.1, y + h * 0.62); c.lineTo(x - w * 0.05, y + h * 0.34); c.fill();
      if (cap) {
        c.fillStyle = cap[0]; c.beginPath(); c.moveTo(x, y); c.lineTo(x - w * 0.36, y + h * 0.37); c.lineTo(x - w * 0.25, y + h * 0.33); c.lineTo(x - w * 0.19, y + h * 0.45); c.lineTo(x - w * 0.09, y + h * 0.31); c.lineTo(x - w * 0.03, y + h * 0.4); c.fill();
        c.fillStyle = cap[1]; c.beginPath(); c.moveTo(x, y); c.lineTo(x - w * 0.05, y + h * 0.36); c.lineTo(x + w * 0.08, y + h * 0.28); c.lineTo(x + w * 0.15, y + h * 0.4); c.lineTo(x + w * 0.24, y + h * 0.29); c.lineTo(x + w * 0.31, y + h * 0.31); c.fill();
      }
    });
  }
  function cloud(c, x, y, s, top, under) {
    [[0, 0, 17, 3], [-9, 0.6, 9, 2.2], [12, 0.8, 11, 2.2], [-2, -2.4, 8, 2.8], [6, -1.8, 7, 2.4]].forEach(([dx, dy, rx, ry]) => E(c, x + dx * s, y + dy * s, rx * s, ry * s, top));
    [[1, 1.6, 15, 1.5], [-8, 1.9, 7, 1.1], [13, 1.9, 9, 1.1]].forEach(([dx, dy, rx, ry]) => E(c, x + dx * s, y + dy * s, rx * s, ry * s, under));
  }
  function starList(r, n, w, h) { return Array.from({ length: n }, (_, i) => [Math.floor(r() * w), Math.floor(r() * h), i % 9 === 0 ? 2 : i % 3 === 0 ? 1 : 0, r() * TAU]); }
  function drawStars(list, t) {
    for (const [x, y, k, ph] of list) {
      const tw = Math.sin(t * (1.2 + k * 0.5) + ph); cx.globalAlpha = k === 2 ? 0.75 + tw * 0.25 : k ? 0.6 + tw * 0.3 : 0.42 + tw * 0.12;
      cx.fillStyle = k === 1 ? '#ffe9b8' : '#ffffff'; cx.fillRect(x, y, 1, 1);
      if (k === 2 && tw > 0.35) { cx.globalAlpha = 0.35 * tw; cx.fillRect(x - 1, y, 3, 1); cx.fillRect(x, y - 1, 1, 3); }
    }
    cx.globalAlpha = 1;
  }
  // Northern lights as hanging curtains: bright at the hem, fading upwards in rays. Tiles sideways (w must be the layer width).
  function auroraTile(w, h, bands) {
    const a = canvas(w, h), c = a.getContext('2d'), im = c.createImageData(w, h), d = im.data, k = TAU / w;
    bands.forEach(({ y, amp, tall, n, col, top, ph }) => {
      const p0 = hexRgb(col), p1 = hexRgb(top);
      for (let x = 0; x < w; x++) {
        const hem = y + Math.sin(k * n * x + ph) * amp + Math.sin(k * (n * 2 + 1) * x + ph * 2) * amp * 0.4;
        const ray = 0.62 + 0.22 * Math.sin(k * (n * 9 + 2) * x + ph) + 0.16 * Math.sin(k * (n * 23 + 1) * x + ph * 3), len = tall * (0.7 + 0.45 * ray);
        for (let q = -2; q < len; q++) {
          const yy = Math.round(hem - q); if (yy < 0 || yy >= h) continue;
          const v = q < 0 ? 0.35 : Math.pow(1 - q / len, 1.35) * ray, lv = Math.floor(v * 4 + bay(x, yy)) / 4; if (lv <= 0) continue;
          const o = (yy * w + x) * 4, u = Math.min(1, q / len * 1.25) > bay(x + 2, yy + 1) ? 1 : 0, p = u ? p1 : p0;
          if (d[o + 3] < lv * 235) { d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = lv * 235; }
        }
      }
    });
    c.putImageData(im, 0, 0); return a;
  }
  // Falling snow over the walking levels; it drifts with the camera so it feels like part of the scene.
  function snowfall(n, cam) {
    for (let i = 0; i < n; i++) {
      const a = (i * 0.618034) % 1, b = (i * 0.7548777) % 1, near = i % 4 === 0, v = near ? 24 : 13;
      let x = (a * GW + Math.sin(G.t * 0.8 + i) * (near ? 5 : 3) + G.t * 5 - cam * (near ? 1.1 : 0.6)) % GW; if (x < 0) x += GW;
      rect(x, (b * GH + G.t * v) % (GH + 8) - 4, near ? 2 : 1, near ? 2 : 1, near ? '#ffffff' : '#c9e3f0');
    }
  }
  function crystal(c, x, y, s, cols) {   // a cluster of three shards growing up from (x, y)
    [[-3.4, 5, 2, -0.35], [3.2, 6, 2, 0.32], [0, 10, 2.6, 0]].forEach(([dx, h, w, lean]) => {
      const bx = x + dx * s, tx = bx + lean * h * s, ty = y - h * s, ww = w * s;
      c.fillStyle = cols[0]; c.beginPath(); c.moveTo(bx - ww, y); c.lineTo(bx - ww * 0.8 + lean * 4 * s, ty + 3 * s); c.lineTo(tx, ty); c.lineTo(bx + ww, y); c.fill();
      c.fillStyle = cols[1]; c.beginPath(); c.moveTo(bx + ww * 0.1, y); c.lineTo(tx, ty); c.lineTo(bx + ww * 0.8 + lean * 4 * s, ty + 3 * s); c.lineTo(bx + ww, y); c.fill();
    });
  }

  // ------------------------------------------------------------------ backgrounds (320x180, tiling)
  function tile(draw, opt) { return pixelize(GW, GH, draw, Object.assign({ outline: false, ax: 0, ay: 0 }, opt || {})).img; }
  function wrap(fn) { fn(0); fn(-GW); fn(GW); }
  function stack(w, h, imgs) { const c = canvas(w, h), x = c.getContext('2d'); imgs.forEach(i => typeof i === 'function' ? i(x) : x.drawImage(i, 0, 0)); return c; }
  const BG = {};
  // Snowy ground: a lumpy white edge from y0, lying on whatever `below` draws.
  function snowEdge(c, r, y0, y1, cols) {
    const bumps = Array.from({ length: 22 }, (_, i) => [i * GW / 22 + r() * 6, 7 + r() * 9, r() * 3]);
    c.fillStyle = cols[0]; c.fillRect(0, y0, GW, y1 - y0);
    bumps.forEach(([x, w, d]) => wrap(o => E(c, o + x, y1, w, 1.6 + d, cols[0])));
    bumps.forEach(([x, w, d]) => wrap(o => E(c, o + x + 2, y1 + d * 0.6, w * 0.7, 0.8, cols[1])));
    c.fillStyle = cols[2]; c.fillRect(0, y0, GW, 1.2);
  }
  function buildForest() {
    if (BG.forest) return BG.forest;
    const r = rng(21);
    const far = stack(GW, GH, [skyCanvas(GW, GH, [[0, '#1b1a3c'], [36, '#2a2350'], [64, '#46305f'], [86, '#6a3f7a'], [104, '#a5536f'], [118, '#e08a6a'], [134, '#f3b985']]),
      c => { glowAt(c, 236, 122, 74, '#ffb870', 0.5); glowAt(c, 236, 124, 34, '#ffe08a', 0.55); },
      tile(c => {
        cloud(c, 52, 46, 1, '#53336b', '#cc7268'); cloud(c, 150, 66, 1.25, '#6a3f7a', '#f0b0a0'); cloud(c, 262, 36, 0.85, '#46305f', '#b05a6e'); cloud(c, 214, 84, 0.8, '#8a4a74', '#f0b0a0');
        const far1 = [[24, 100, 46], [86, 88, 50], [140, 104, 40], [196, 92, 48], [252, 106, 36], [300, 94, 48]];
        wrap(o => peaks(c, far1.map(([x, y, w]) => [o + x, y, w]), 146, '#6f5278', '#57426a', ['#f0b0a0', '#b98aa4']));
        const hills = [[0, 124, 60], [70, 116, 54], [130, 126, 50], [190, 118, 60], [262, 124, 54]];
        wrap(o => { c.fillStyle = '#463556'; hills.forEach(([x, y, w]) => { c.beginPath(); c.moveTo(o + x - w, 150); c.quadraticCurveTo(o + x, y * 2 - 150, o + x + w, 150); c.fill(); }); });
      })]);
    const back = tile(c => {   // hazy treeline
      for (let i = 0; i < 26; i++) { const x = i * GW / 26 + r() * 7, h = 20 + r() * 20; wrap(o => pine(c, o + x, 148, h, 6 + h * 0.1, ['#2b2646', '#352f52'], null)); }
    });
    const mid = tile(c => {
      const T = Array.from({ length: 13 }, (_, i) => [i * GW / 13 + r() * 11, 36 + r() * 32, r() < 0.45]).sort((a, b) => a[1] - b[1]);
      T.forEach(([x, h, dk]) => wrap(o => pine(c, o + x, 149, h, 9 + h * 0.11, dk ? ['#141f26', '#1c3530', '#24503a'] : ['#1c3530', '#24503a', '#2f6a45'], ['#c9e3f0', '#93a5cf'])));
    });
    const stones = Array.from({ length: 26 }, () => [r() * GW, 160 + r() * 18, 1 + r() * 2.4]), roots = Array.from({ length: 7 }, () => [r() * GW, 6 + r() * 8]);
    const tufts = Array.from({ length: 34 }, (_, i) => [r() * GW, i % 5 === 0, 2 + r() * 2]);
    const near = tile(c => {
      c.fillStyle = '#5a3b24'; c.fillRect(0, 150, GW, 30); c.fillStyle = '#4a2f1c'; c.fillRect(0, 168, GW, 12);
      for (let i = 0; i < 46; i++) { c.fillStyle = i % 2 ? '#6b4a2a' : '#4a2f1c'; const x = r() * GW, y = 156 + r() * 22, w = 4 + r() * 9; wrap(o => c.fillRect(o + x, y, w, 1)); }
      roots.forEach(([x, l]) => wrap(o => P(c, `M${o + x} 154q3 ${l * 0.5} -1 ${l}m1 -${l * 0.5}q4 2 5 ${l * 0.4}`, null, '#8a5c34', 0.9)));
      stones.forEach(([x, y, s]) => wrap(o => { E(c, o + x, y, s * 1.4, s, '#6c7073'); E(c, o + x + 0.4, y + 0.6, s * 1.1, s * 0.6, '#463e34'); E(c, o + x - s * 0.4, y - s * 0.4, s * 0.5, s * 0.3, '#9a8f7c'); }));
      snowEdge(c, r, 147, 153, ['#dfe9f2', '#93a5cf', '#ffffff']);
      tufts.forEach(([x, berry, h]) => wrap(o => { L(c, o + x, 148, o + x - 1.4, 148 - h, '#3f8a3a', 0.8); L(c, o + x + 1, 148, o + x + 1, 147 - h, '#5aa84a', 0.8); L(c, o + x + 2, 148, o + x + 3.4, 148 - h, '#24503a', 0.8);
        if (berry) { E(c, o + x + 1, 146 - h, 1.1, 1.1, '#c8352e'); E(c, o + x + 3.6, 147 - h, 0.9, 0.9, '#c8352e'); } }));
    });
    const fg = tile(c => {   // dark, out-of-focus plants right in front of the camera
      [[34, 17], [196, 21]].forEach(([x, h]) => wrap(o => { for (let k = -3; k <= 3; k++) { P(c, `M${o + x + k * 3} 182q${k * 2} -${h * 0.7} ${k * 5} -${h - Math.abs(k) * 2}`, null, '#141c2b', 2); } E(c, o + x, 182, 17, 5, '#141c2b'); }));
    });
    return (BG.forest = { far, back, mid, near, fg, ground: 150, stars: starList(r, 44, GW, 64), snow: 46 });
  }
  function buildLake() {
    if (BG.lake) return BG.lake;
    const r = rng(33);
    const far = stack(GW, GH, [skyCanvas(GW, GH, [[0, '#0b1026'], [50, '#0f1730'], [92, '#16264a'], [134, '#24507a']]),
      tile(c => {
        const pk = [[14, 100, 44], [70, 92, 46], [118, 108, 34], [164, 98, 40], [214, 84, 52], [272, 102, 44]];
        wrap(o => peaks(c, pk.map(([x, y, w]) => [o + x, y, w]), 142, '#6f82b0', '#43517c', ['#e8f6fc', '#93a5cf']));
        wrap(o => { c.fillStyle = '#2c3a62'; for (let k = 0; k < 7; k++) { c.beginPath(); c.moveTo(o + k * 50 - 34, 144); c.quadraticCurveTo(o + k * 50, 118 + (k % 3) * 5, o + k * 50 + 36, 144); c.fill(); } });
      })]);
    const aur = auroraTile(GW, 100, [{ y: 50, amp: 9, tall: 44, n: 1, col: '#3ee0a0', top: '#4ab0c8', ph: 0.6 }]);
    const aur2 = auroraTile(GW, 100, [{ y: 70, amp: 8, tall: 40, n: 2, col: '#5fe0b0', top: '#7a5cd6', ph: 2.4 }]);
    const mid = tile(c => {
      const T = Array.from({ length: 17 }, (_, i) => [i * GW / 17 + r() * 9, 16 + r() * 20]).sort((a, b) => a[1] - b[1]);
      T.forEach(([x, h]) => wrap(o => pine(c, o + x, 140, h, 6 + h * 0.12, ['#0f1c28', '#1c3530', '#24503a'], ['#dfe9f2', '#6f82b0'])));
      c.fillStyle = '#c9e3f0'; c.fillRect(0, 138, GW, 4); for (let i = 0; i < 14; i++) { const x = r() * GW, w = 8 + r() * 12; wrap(o => E(c, o + x, 139, w, 2, '#dfe9f2')); }
    });
    const cracks = Array.from({ length: 9 }, () => [r() * GW, 147 + r() * 13, r() < 0.5 ? 1 : -1]), shine = Array.from({ length: 16 }, () => [r() * GW, 144 + r() * 18, 8 + r() * 24]);
    const near = stack(GW, GH, [c => { c.drawImage(skyCanvas(GW, 27, [[0, '#6fa6cc'], [10, '#8fc6e0'], [27, '#b4dcef']]), 0, 141); }, tile(c => {
      c.fillStyle = '#e8f6fc'; c.fillRect(0, 141, GW, 1.4);
      shine.forEach(([x, y, w]) => wrap(o => { c.fillStyle = '#c9e3f0'; c.fillRect(o + x, y, w, 0.9); c.fillStyle = '#e8f6fc'; c.fillRect(o + x + 2, y, w * 0.4, 0.9); }));
      cracks.forEach(([x, y, s]) => wrap(o => { P(c, `M${o + x} ${y}l6 ${2 * s}l5 -1l7 ${2 * s}m-7 ${-2 * s}l3 ${-3 * s}`, null, '#e8f6fc', 0.8); P(c, `M${o + x} ${y + 1}l6 ${2 * s}l5 -1l7 ${2 * s}`, null, '#5f97c0', 0.6); }));
      c.fillStyle = '#dfe9f2'; c.fillRect(0, 167, GW, 13);
      for (let i = 0; i < 15; i++) { const x = r() * GW, w = 12 + r() * 14; wrap(o => { E(c, o + x, 168, w, 3.6, '#e8f6fc'); }); }
      for (let i = 0; i < 12; i++) { const x = r() * GW, w = 8 + r() * 10; wrap(o => { E(c, o + x, 166.4, w, 1.6, '#ffffff'); E(c, o + x + 4, 174 + (i % 3) * 2, w, 1, '#b4c4e2'); }); }
    })]);
    return (BG.lake = { far, mid, near, aur, aur2, ground: 156, stars: starList(r, 70, GW, 96), snow: 30, ice: [142, 24] });
  }
  function buildCave() {
    if (BG.cave) return BG.cave;
    const r = rng(45);
    const gems = [[34, 74, 0.9, 'v'], [92, 92, 0.8, 'c'], [150, 60, 0.7, 'v'], [206, 88, 1, 'c'], [262, 70, 0.8, 'c'], [300, 94, 0.9, 'v']];
    const far = tile(c => {
      c.fillStyle = '#1a1322'; c.fillRect(0, 0, GW, GH);
      for (let i = 0; i < 74; i++) { const x = r() * GW, y = r() * 118, rx = 8 + r() * 13, ry = 5 + r() * 7; wrap(o => { E(c, o + x, y, rx, ry, '#120c10'); E(c, o + x, y - 1, rx - 1, ry - 1, i % 3 ? '#231a2c' : '#2a2036'); E(c, o + x - rx * 0.25, y - ry * 0.45, rx * 0.5, ry * 0.25, '#33273f'); }); }
      gems.forEach(([x, y, s, k]) => wrap(o => crystal(c, o + x, y, s, k === 'v' ? ['#9a7ae0', '#6a4f8a'] : ['#8fe0f0', '#4ab0c8'])));
    }, { opaque: true });
    const lanterns = [], cols = Array.from({ length: 4 }, (_, i) => 40 + i * 80 + r() * 20);
    const mid = tile(c => {
      const drips = Array.from({ length: 24 }, (_, i) => [i * GW / 24 + r() * 7, 7 + r() * 24, 4 + r() * 3]);
      wrap(o => drips.forEach(([x, h, w]) => { c.fillStyle = '#4a3a50'; c.beginPath(); c.moveTo(o + x - w, 0); c.quadraticCurveTo(o + x - 1, h * 0.5, o + x, h); c.lineTo(o + x + w, 0); c.fill(); c.fillStyle = '#2e2236'; c.beginPath(); c.moveTo(o + x, 0); c.lineTo(o + x, h); c.quadraticCurveTo(o + x + 1.4, h * 0.5, o + x + w, 0); c.fill(); }));
      c.fillStyle = '#3a2c40'; c.fillRect(0, 0, GW, 3);
      cols.forEach(x => { lanterns.push(x + 15.5); wrap(o => {   // rock columns from floor to roof, each with an iron lantern
        const cx0 = o + x;
        c.fillStyle = '#40314a'; c.beginPath(); c.moveTo(cx0 - 17, 0); c.bezierCurveTo(cx0 - 9, 24, cx0 - 9, 74, cx0 - 15, 102); c.lineTo(cx0 + 15, 102); c.bezierCurveTo(cx0 + 9, 74, cx0 + 9, 24, cx0 + 17, 0); c.fill();
        c.fillStyle = '#2a2036'; c.beginPath(); c.moveTo(cx0 + 2, 0); c.bezierCurveTo(cx0 + 4, 30, cx0 + 2, 70, cx0 + 5, 102); c.lineTo(cx0 + 15, 102); c.bezierCurveTo(cx0 + 9, 74, cx0 + 9, 24, cx0 + 17, 0); c.fill();
        c.strokeStyle = '#57465c'; c.lineWidth = 1; [[-8, 20, 9], [-7, 46, 7], [-8, 82, 8]].forEach(([dx, y, w]) => P(c, `M${cx0 + dx} ${y}q${w * 0.5} 2 ${w} -1`, null, '#57465c', 1));
        [[-2, 32, 7], [0, 62, 6], [-3, 92, 9]].forEach(([dx, y, w]) => P(c, `M${cx0 + dx} ${y}q${w * 0.5} 2 ${w} 0`, null, '#1a1322', 1));
        P(c, `M${cx0 + 7} 60h9v3`, null, '#9c6d16', 1.4); c.fillStyle = '#1a1410'; c.fillRect(cx0 + 12, 65, 7, 11); c.fillStyle = '#ffd36a'; c.fillRect(cx0 + 13, 67, 5, 7); c.fillStyle = '#ffffff'; c.fillRect(cx0 + 15, 69, 1.4, 3); c.fillStyle = '#9c6d16'; c.fillRect(cx0 + 12, 65, 7, 1.4); c.fillRect(cx0 + 12, 75, 7, 1.2); }); });
    }, { alphaCut: 60 });
    const slabs = Array.from({ length: 60 }, () => [r() * GW, 128 + r() * 50, 5 + r() * 8]), lip = Array.from({ length: 26 }, (_, i) => [i * GW / 26 + r() * 5, 6 + r() * 5]);
    const near = tile(c => {
      c.fillStyle = '#33273f'; c.fillRect(0, 99, GW, 28); lip.forEach(([x, w]) => wrap(o => { E(c, o + x, 100, w, 2.6, '#57465c'); E(c, o + x + 1, 101.6, w, 2.4, '#40314a'); }));
      for (let i = 0; i < 22; i++) { const x = r() * GW, y = 108 + r() * 14, w = 5 + r() * 8; wrap(o => { E(c, o + x, y, w, 2.6, '#2a2036'); E(c, o + x, y - 0.8, w - 1, 1.7, '#40314a'); }); }
      c.fillStyle = '#3a2c36'; c.fillRect(0, 124, GW, 56);
      slabs.sort((a, b) => a[1] - b[1]).forEach(([x, y, w]) => wrap(o => { E(c, o + x, y + 1, w, 2.8, '#231a24'); E(c, o + x, y, w, 2.4, '#4a3a44'); E(c, o + x - w * 0.2, y - 0.9, w * 0.5, 0.8, '#6b5866'); }));
    });
    const glints = Array.from({ length: 11 }, () => [Math.floor(r() * GW), Math.floor(156 + r() * 20), r() * TAU]);
    const eyes = [[62, 50], [128, 86], [182, 40], [236, 56], [286, 40]];   // somebody is watching from the dark
    return (BG.cave = { far, mid, near, ground: 150, lanterns, glints, eyes, gems });
  }
  function buildHome() {
    if (BG.home) return BG.home;
    const r = rng(57);
    const far = stack(GW, GH, [skyCanvas(GW, GH, [[0, '#1b1a3c'], [30, '#2a2350'], [54, '#53336b'], [78, '#8a4a74'], [98, '#cc7268'], [116, '#f0a878'], [140, '#ffd36a']]), c => { glowAt(c, 160, 128, 80, '#ffb870', 0.5); },
      tile(c => {
        cloud(c, 60, 34, 1.1, '#46305f', '#b05a6e'); cloud(c, 214, 50, 1.3, '#6a3f7a', '#f0b0a0'); cloud(c, 128, 72, 0.9, '#8a4a74', '#f0b0a0');
        peaks(c, [[20, 104, 50], [84, 94, 54], [140, 110, 40], [196, 100, 50], [262, 92, 60]], 146, '#6f5278', '#57426a', ['#f0b0a0', '#b98aa4']);
        for (let i = 0; i < 20; i++) pine(c, i * 17 + r() * 8, 150, 18 + r() * 16, 8, ['#2b2646', '#352f52'], ['#93a5cf', '#55648f']);
        c.fillStyle = '#93a5cf'; c.fillRect(0, 142, GW, 8); for (let i = 0; i < 12; i++) E(c, r() * GW, 142, 14 + r() * 12, 2.4, '#b4c4e2');
      })]);
    const lamps = Array.from({ length: 12 }, (_, i) => { const x = 10 + i * 22; return [x, Math.round(97 + Math.sin((x % 86) / 86 * Math.PI) * 6)]; });
    const mid = pixelize(GW, GH, c => {
      [[30, '#c8352e', '#f6efe2'], [110, '#2f6b5a', '#e2b048'], [190, '#6a3f7a', '#ffd36a']].forEach(([x, a, b], q) => {
        c.fillStyle = '#3a2a1e'; c.fillRect(x + 3, 116, 54, 16);   // the dark inside of the stall
        c.fillStyle = '#5a3b24'; c.fillRect(x, 112, 3, 38); c.fillRect(x + 57, 112, 3, 38);
        c.fillStyle = '#6b4a2a'; c.fillRect(x, 131, 60, 18); c.fillStyle = '#8a5c34'; c.fillRect(x - 2, 129, 64, 3); c.fillStyle = '#5a3b24'; for (let k = 1; k < 5; k++) c.fillRect(x + k * 12, 133, 1, 16); c.fillRect(x, 146, 60, 3);
        for (let k = 0; k < 6; k++) { const x0 = x - 4 + k * 11.3; c.fillStyle = k % 2 ? b : a; c.beginPath(); c.moveTo(x0, 105); c.lineTo(x0 + 11.3, 105); c.lineTo(x0 + 11.3, 116); c.quadraticCurveTo(x0 + 5.6, 120.5, x0, 116); c.fill(); c.fillStyle = 'rgba(20,16,30,.28)'; c.fillRect(x0, 113, 11.3, 2); }
        E(c, x + 30, 104.6, 36, 2.6, '#e8f6fc'); E(c, x + 12, 103.6, 14, 2.4, '#ffffff'); E(c, x + 48, 104, 12, 2, '#ffffff');
        for (let k = 0; k < 4; k++) { const gx = x + 9 + k * 14; if (q === 0) { E(c, gx, 126, 3.4, 3.4, ['#f3c94a', '#c8352e', '#f3c94a', '#c8352e'][k]); E(c, gx - 1, 125, 1, 1, '#ffffff'); c.fillStyle = '#9c6d16'; c.fillRect(gx - 0.8, 121.4, 1.6, 1.6); }   // baubles
          if (q === 1) { c.fillStyle = ['#8fc6e0', '#e85a8a', '#8fe0f0', '#5aa84a'][k]; c.fillRect(gx - 2.6, 123, 5.2, 6); c.fillStyle = '#f6efe2'; c.fillRect(gx - 1.4, 120.4, 2.8, 2.6); }   // potions
          if (q === 2) { c.fillStyle = ['#c8352e', '#245a8a', '#2f8a4a', '#e2b048'][k]; c.fillRect(gx - 3.4, 123, 6.8, 6); c.fillStyle = '#ffe08a'; c.fillRect(gx - 0.7, 123, 1.4, 6); E(c, gx - 1.4, 122.4, 1.4, 0.9, '#ffe08a'); E(c, gx + 1.4, 122.4, 1.4, 0.9, '#ffe08a'); } }   // presents
      });
      // Pip's house: round logs, a snowed-in roof, warm windows and a wreath on the door
      c.fillStyle = '#575b5e'; c.fillRect(303, 62, 9, 22); c.fillStyle = '#6c7073'; c.fillRect(303, 62, 4, 22); E(c, 307.5, 62, 6.4, 2.2, '#e8f6fc');
      c.fillStyle = '#6b4a2a'; c.beginPath(); c.moveTo(262, 149); c.lineTo(262, 96); c.lineTo(290, 74); c.lineTo(318, 96); c.lineTo(318, 149); c.fill();
      for (let y = 98; y < 149; y += 6) { c.fillStyle = '#4a2f1c'; c.fillRect(262, y + 4.6, 56, 1.4); c.fillStyle = '#8a5c34'; c.fillRect(262, y, 56, 1.2); E(c, 262, y + 2.4, 2.4, 2.4, '#8a5c34'); E(c, 318, y + 2.4, 2.4, 2.4, '#5a3b24'); }
      P(c, 'M253 100L290 68L327 100L322 104L290 77L258 104Z', '#c8352e'); P(c, 'M253 99L290 66L327 99L320 98L290 74L274 86L268 85L260 97Z', '#e8f6fc'); P(c, 'M290 66L327 99L322 99L290 72Z', '#b4c4e2');
      [[267, 106], [302, 106]].forEach(([x, y]) => { c.fillStyle = '#3a2a1e'; c.fillRect(x - 1, y - 1, 12, 13); c.fillStyle = '#ffd36a'; c.fillRect(x, y, 10, 11); c.fillStyle = '#ffe08a'; c.fillRect(x, y, 5, 5); c.fillStyle = '#5a3b24'; c.fillRect(x + 4.4, y, 1.2, 11); c.fillRect(x, y + 5, 10, 1.2); E(c, x + 5, y + 12, 7, 1.6, '#ffffff'); });
      P(c, 'M280 149V130Q280 120 290 120Q300 120 300 130V149Z', '#3a2a1e'); P(c, 'M282 149V131Q282 122 290 122Q298 122 298 131V149Z', '#2f6b5a'); c.fillStyle = '#24503a'; c.fillRect(286, 124, 0.9, 25); c.fillRect(293, 124, 0.9, 25); E(c, 296, 138, 1, 1, '#f3c94a');
      c.strokeStyle = '#3f8a3a'; c.lineWidth = 2; c.beginPath(); c.arc(290, 131, 3.8, 0, TAU); c.stroke(); E(c, 290, 135, 1.6, 1.2, '#c8352e');
    }, { outline: false, ax: 0, ay: 0 }).img;
    const near = tile(c => {
      c.fillStyle = '#463e34'; c.fillRect(0, 148, GW, 32);
      for (let y = 149, q = 0; y < 180; y += 5, q++) for (let x = (q % 2) * -5; x < GW; x += 10) { const k = r(); E(c, x + 5, y + 2.4, 4.7, 2.2, k < 0.35 ? '#5a4a3a' : k < 0.8 ? '#6b5a48' : '#7c705f'); E(c, x + 4, y + 1.5, 2.6, 0.6, '#8a7a64'); }
      for (let i = 0; i < 16; i++) { const x = r() * GW, y = i < 9 ? 148.6 : 152 + r() * 26, w = 9 + r() * 13; wrap(o => { E(c, o + x, y + 0.8, w, 2, '#93a5cf'); E(c, o + x, y, w - 1, 1.7, '#e8f6fc'); }); }
    });
    return (BG.home = { far, mid, near, ground: 150, stars: starList(r, 40, GW, 58), snow: 40, lamps, wire: true });
  }

  function buildDen() {
    if (BG.den) return BG.den;
    const r = rng(77);
    const far = tile(c => {
      c.fillStyle = '#5a3b24'; c.fillRect(0, 0, GW, 140);
      for (let x = 0; x < GW; x += 16) { c.fillStyle = '#3a2a1e'; c.fillRect(x, 0, 1, 140); c.fillStyle = '#6b4a2a'; c.fillRect(x + 1, 0, 2, 140); P(c, `M${x + 8} ${20 + (x * 7) % 60}q3 9 0 18m-3 -30q3 12 1 40`, null, '#4a2f1c', 0.8); if ((x / 16) % 3 === 1) E(c, x + 9, 30 + (x * 5) % 80, 1.6, 2.4, '#3a2a1e'); }
      c.fillStyle = '#3a2a1e'; c.fillRect(0, 0, GW, 8); c.fillStyle = '#6b4a2a'; c.fillRect(0, 6, GW, 2);   // roof beam
      for (let x = 0; x < GW; x += 40) { P(c, `M${x} 8q20 11 40 0`, null, '#24503a', 3.4); P(c, `M${x} 7q20 11 40 0`, null, '#3f8a3a', 1.6); E(c, x, 9, 2.6, 2, '#c8352e'); E(c, x + 20, 14, 1.4, 1.4, '#f3c94a'); E(c, x + 10, 12, 1.2, 1.2, '#c8352e'); E(c, x + 30, 12, 1.2, 1.2, '#c8352e'); }   // spruce garland
      c.fillStyle = '#3a2a1e'; c.fillRect(0, 134, GW, 6); c.fillStyle = '#8a5c34'; c.fillRect(0, 133, GW, 1.4);
      c.fillStyle = '#6b4a2a'; c.fillRect(0, 140, GW, 40); for (let y = 146, q = 0; y < 180; y += 8, q++) { c.fillStyle = '#4a2f1c'; c.fillRect(0, y, GW, 1); c.fillStyle = '#7b5230'; c.fillRect(0, y - 6, GW, 1); for (let x = (q % 2) * 34; x < GW; x += 68) { c.fillStyle = '#4a2f1c'; c.fillRect(x, y - 7, 1, 7); } }
      E(c, 160, 167, 111, 11.4, '#4a2f1c'); E(c, 160, 166, 110, 11, '#c8352e'); E(c, 160, 166, 98, 9, '#e2b048'); E(c, 160, 166, 94, 8, '#7a3412'); E(c, 160, 166, 80, 6, '#c8352e'); for (let k = 0; k < 28; k++) { const a = k / 28 * TAU; E(c, 160 + Math.cos(a) * 87, 166 + Math.sin(a) * 7, 1.8, 0.9, '#f6efe2'); }
      // stone fireplace
      c.save(); c.beginPath(); c.rect(8, 52, 74, 88); c.clip(); c.fillStyle = '#463e34'; c.fillRect(8, 52, 74, 88);
      for (let row = 0; row < 8; row++) for (let k = -1; k < 6; k++) { const x = 8 + k * 16 + (row % 2) * 8, y = 53 + row * 11.4, sh = r(); c.fillStyle = sh < 0.4 ? '#575b5e' : sh < 0.85 ? '#6c7073' : '#7c705f'; c.fillRect(x + 0.8, y, 14.4, 9.8); c.fillStyle = sh < 0.4 ? '#6c7073' : '#9a8f7c'; c.fillRect(x + 1.4, y, 13, 1.2); }
      c.restore();
      P(c, 'M21 140V104Q21 92 45 92Q69 92 69 104V140Z', '#463e34'); P(c, 'M24 140V106Q24 96 45 96Q66 96 66 106V140Z', '#120c10');
      c.fillStyle = '#4a2f1c'; c.fillRect(2, 50, 86, 4); c.fillStyle = '#8a5c34'; c.fillRect(0, 45, 90, 6); c.fillStyle = '#c87a30'; c.fillRect(0, 45, 90, 1.2);
      [[18, '#c8352e'], [36, '#2f8a4a'], [54, '#c8352e'], [72, '#245a8a']].forEach(([x, col]) => { P(c, `M${x - 3} 53h6v10l3.6 2.6q0 3 -4 3h-3.6q-2 0 -2 -2z`, col); c.fillStyle = '#f6efe2'; c.fillRect(x - 3.6, 52, 7.2, 3); });   // stockings
      [[14, '#c8352e'], [22, '#f6efe2'], [74, '#f6efe2']].forEach(([x, col], k) => { c.fillStyle = col; c.fillRect(x, 37 + k % 2 * 2, 4, 8 - k % 2 * 2); c.fillStyle = '#ffe08a'; c.fillRect(x + 1.2, 33 + k % 2 * 2, 1.6, 3); });
      c.fillStyle = '#6b4a2a'; c.fillRect(36, 31, 20, 14); c.fillStyle = '#8fc6e0'; c.fillRect(38, 33, 16, 10); E(c, 46, 43, 7, 5, '#e0782c'); c.fillStyle = '#e0782c'; c.beginPath(); c.moveTo(40, 40); c.lineTo(41, 34.6); c.lineTo(44, 38); c.fill(); c.beginPath(); c.moveTo(52, 40); c.lineTo(51, 34.6); c.lineTo(48, 38); c.fill(); c.fillStyle = '#6b4a2a'; c.fillRect(36, 43, 20, 2);   // family portrait
      // round window: night, moon and snow outside
      E(c, 252, 60, 25, 25, '#3a2a1e'); E(c, 252, 60, 23, 23, '#8a5c34'); E(c, 252, 60, 20, 20, '#2a2350');
      c.save(); c.beginPath(); c.arc(252, 60, 20, 0, TAU); c.clip(); E(c, 260, 52, 5, 5, '#f6efe2'); peaks(c, [[242, 58, 22], [264, 62, 20]], 84, '#6f82b0', '#43517c', ['#e8f6fc', '#93a5cf']); pine(c, 238, 82, 18, 6, ['#0f1c28', '#1c3530'], ['#dfe9f2', '#6f82b0']); pine(c, 268, 82, 14, 5, ['#0f1c28', '#1c3530'], ['#dfe9f2', '#6f82b0']); E(c, 252, 82, 22, 6, '#c9e3f0'); c.restore();
      c.fillStyle = '#5a3b24'; c.fillRect(250.6, 40, 2.8, 40); c.fillRect(232, 58.6, 40, 2.8); E(c, 252, 83, 20, 2.4, '#8a5c34');
      // wreath
      E(c, 160, 52, 15, 15, '#24503a'); for (let k = 0; k < 16; k++) { const a = k / 16 * TAU; E(c, 160 + Math.cos(a) * 12, 52 + Math.sin(a) * 12, 3.4, 2.2, k % 2 ? '#3f8a3a' : '#2f8a4a', a + 0.6); } E(c, 160, 52, 8.4, 8.4, '#5a3b24'); for (let k = 0; k < 7; k++) E(c, 160 + Math.cos(k * 0.9 + 0.4) * 12, 52 + Math.sin(k * 0.9 + 0.4) * 12, 1.4, 1.4, '#c8352e');
      P(c, 'M160 64l-8 -4v8zM160 64l8 -4v8zM159 64l-4 9h3zM161 64l4 9h-3z', '#c8352e'); E(c, 160, 64, 2, 2, '#f0918a');
      // Christmas tree with presents
      pine(c, 294, 144, 62, 21, ['#1c3530', '#24503a', '#3f8a3a'], null); P(c, 'M294 77l1.6 3.6l3.8 .3l-3 2.4l1 3.8l-3.4 -2l-3.4 2l1 -3.8l-3 -2.4l3.8 -.3z', '#ffe08a');
      P(c, 'M284 102q10 6 19 0M279 117q15 7 29 0M275 132q18 8 38 0', null, '#e2b048', 1);
      [[288, 98], [299, 106], [284, 111], [293, 116], [305, 122], [280, 127], [291, 131], [303, 135]].forEach(([x, y], k) => E(c, x, y, 1.8, 1.8, ['#c8352e', '#8fe0f0', '#f3c94a', '#e85a8a'][k % 4]));
      [[272, 141, 12, 9, '#245a8a', '#f6efe2'], [286, 144, 10, 7, '#c8352e', '#ffe08a'], [299, 142, 14, 9, '#2f8a4a', '#c8352e']].forEach(([x, y, w, h, a, b]) => { c.fillStyle = a; c.fillRect(x, y, w, h); c.fillStyle = 'rgba(20,16,30,.3)'; c.fillRect(x + w - 3, y, 3, h); c.fillStyle = b; c.fillRect(x + w / 2 - 1, y, 2, h); c.fillRect(x, y + h / 2 - 0.8, w, 1.6); E(c, x + w / 2 - 2, y - 0.6, 2, 1.2, b); E(c, x + w / 2 + 2, y - 0.6, 2, 1.2, b); });
      c.fillStyle = '#3a2a1e'; c.fillRect(159, 0, 2, 14);
    }, { opaque: true });
    return (BG.den = { far, mid: null, near: null, ground: 140 });
  }

  // ------------------------------------------------------------------ things standing in the levels
  // Drawn once per kind and size. (0, 0) is the top left of the solid, so the art always matches where Pip can stand.
  const propCache = new Map(), ICY = [58, 74, 112];
  function prop(k, w, h, v) {
    const key = [k, w, h, v].join(); if (propCache.has(key)) return propCache.get(key);
    const M = { branch: [30, 100, 30], igloo: [12, 6, 12], bush: [4, 6, 4], snowman: [14, 6, 14] }[k] || [8, 8, 8], [ml, mt, mr] = M, W = w + ml + mr, H = h + mt + 8;
    const r = rng(w * 31 + h * 7), icy = k === 'snow' || k === 'igloo' || k === 'snowman';
    const s = pixelize(W, H, c => { c.translate(ml, mt); PROPS[k](c, w, h, r, v); }, { ax: ml, ay: mt, outlineCol: icy ? ICY : undefined });
    propCache.set(key, s); return s;
  }
  const PROPS = {
    log(c, w, h) {
      const m = h / 2 + 0.5; c.fillStyle = '#6b4a2a'; c.beginPath(); c.moveTo(3, 0); c.lineTo(w - 4, 0); c.lineTo(w - 4, h + 1); c.lineTo(3, h + 1); c.quadraticCurveTo(-1, m, 3, 0); c.fill();
      c.fillStyle = '#4a2f1c'; c.fillRect(2, h - 1.6, w - 6, 2.6); [[5, 0.45, 12], [20, 0.62, 9], [w - 18, 0.42, 9]].forEach(([x, y, l]) => { c.fillRect(x, h * y, l, 0.9); }); c.fillStyle = '#8a5c34'; c.fillRect(8, h * 0.32, 14, 0.9); c.fillRect(w - 22, h * 0.7, 10, 0.9);
      E(c, w - 4, m, 3.6, h / 2 + 0.6, '#d2c294'); E(c, w - 4, m, 2.3, h / 2 - 1, '#b29c80'); E(c, w - 4, m, 1.1, h / 2 - 2.6, '#8a5c34');
      L(c, 13, 1, 11, -3, '#6b4a2a', 2); E(c, w * 0.36, 0.4, w * 0.24, 1.5, '#e8f6fc'); E(c, w * 0.72, 0.4, w * 0.14, 1.2, '#e8f6fc'); E(c, 16, 0.2, 5, 1.2, '#ffffff');
    },
    rock(c, w, h) {
      P(c, `M-3 ${h + 2}Q-2 ${h * 0.45} ${w * 0.18} ${h * 0.12}Q${w * 0.3} 0 ${w * 0.5} 0Q${w * 0.76} 0 ${w * 0.88} ${h * 0.2}Q${w + 3} ${h * 0.6} ${w + 3} ${h + 2}Z`, '#6c7073');
      P(c, `M${w * 0.6} 0Q${w * 0.8} 2 ${w * 0.88} ${h * 0.2}Q${w + 3} ${h * 0.6} ${w + 3} ${h + 2}H${w * 0.42}Q${w * 0.7} ${h * 0.6} ${w * 0.6} 0Z`, '#4a4a52'); P(c, `M2 ${h}Q3 ${h * 0.5} ${w * 0.24} ${h * 0.24}Q${w * 0.16} ${h * 0.6} ${w * 0.2} ${h}Z`, '#8b9093');
      P(c, `M${w * 0.4} ${h * 0.4}l4 5l-2 6M${w * 0.72} ${h * 0.45}l-3 4l3 5`, null, '#2a2a2d', 0.9); E(c, 4, h - 1, 5, 2.4, '#3f8a3a'); E(c, w - 7, h, 7, 2, '#24503a');
      P(c, `M${w * 0.12} ${h * 0.24}Q${w * 0.26} -1.6 ${w * 0.5} -1.2Q${w * 0.78} -1.4 ${w * 0.9} ${h * 0.24}Q${w * 0.78} ${h * 0.14} ${w * 0.7} ${h * 0.26}Q${w * 0.58} ${h * 0.12} ${w * 0.46} ${h * 0.2}Q${w * 0.34} ${h * 0.32} ${w * 0.27} ${h * 0.16}Z`, '#e8f6fc'); P(c, `M${w * 0.6} -1Q${w * 0.8} 0 ${w * 0.9} ${h * 0.24}Q${w * 0.78} ${h * 0.14} ${w * 0.7} ${h * 0.24}Z`, '#b4c4e2');
    },
    stump(c, w, h) {
      P(c, `M1 1L0 ${h - 3}Q-1 ${h} -5 ${h + 1.5}H${w + 5}Q${w + 1} ${h} ${w} ${h - 3}L${w - 1} 1Z`, '#6b4a2a'); P(c, `M${w * 0.65} 1H${w - 1}L${w} ${h - 3}Q${w + 1} ${h} ${w + 5} ${h + 1.5}H${w * 0.7}Z`, '#4a2f1c');
      P(c, `M4 5v${h - 7}M8 4v${h - 9}`, null, '#8a5c34', 0.9); E(c, w / 2, 1.4, w / 2, 2, '#d2c294'); E(c, w / 2, 1.4, w / 2 - 2.6, 1.1, '#b29c80'); E(c, w * 0.32, 0.4, w * 0.36, 1.5, '#e8f6fc');
    },
    branch(c, w, h) {   // a tall old pine whose lowest bough is the platform
      const x0 = w + 2, sn = '#e8f6fc';
      const bough = (x, y, l, d) => {   // drooping, so nobody tries to stand on them
        P(c, `M${x} ${y}Q${x + d * l * 0.6} ${y + 2} ${x + d * l} ${y + 11}Q${x + d * l * 0.8} ${y + 11} ${x + d * l * 0.72} ${y + 15}Q${x + d * l * 0.58} ${y + 12} ${x + d * l * 0.46} ${y + 17}Q${x + d * l * 0.32} ${y + 12} ${x + d * l * 0.2} ${y + 16}Q${x + d * 3} ${y + 12} ${x} ${y + 12}Z`, d < 0 ? '#24503a' : '#1c3530');
        P(c, `M${x} ${y + 5}Q${x + d * l * 0.5} ${y + 6} ${x + d * l * 0.8} ${y + 11}M${x} ${y + 9}l${d * l * 0.4} 4`, null, d < 0 ? '#2f6a45' : '#24503a', 1);
        P(c, `M${x} ${y - 1}Q${x + d * l * 0.6} ${y + 1} ${x + d * l} ${y + 10.5}Q${x + d * l * 0.6} ${y + 5} ${x + d * l * 0.4} ${y + 5}Q${x + d * l * 0.2} ${y + 2} ${x} ${y + 3}Z`, sn); };
      P(c, `M${x0} -100H${x0 + 9}V${h - 8}Q${x0 + 10} ${h} ${x0 + 15} ${h + 2}H${x0 - 6}Q${x0 - 1} ${h} ${x0} ${h - 8}Z`, '#5a3b24'); P(c, `M${x0 + 6} -100H${x0 + 9}V${h - 8}Q${x0 + 10} ${h} ${x0 + 15} ${h + 2}H${x0 + 7}Z`, '#3a2a1e');
      for (let y = -96; y < h - 6; y += 9) { P(c, `M${x0 + 1.4} ${y}v5M${x0 + 4} ${y + 4}v5`, null, '#7b5230', 0.9); P(c, `M${x0 + 2.8} ${y + 2}v4`, null, '#3a2a1e', 0.8); } E(c, x0 + 4, 22, 1.8, 2.8, '#1a1410');
      bough(x0 + 1, -58, 28, -1); bough(x0 + 8, -46, 20, 1); bough(x0 + 1, -84, 22, -1); bough(x0 + 8, -76, 18, 1);
      P(c, `M${x0 + 3} 0H4Q-2 .6 -3 2.4Q0 4.6 6 4H${x0 - 8}L${x0 + 3} 12Z`, '#6b4a2a'); P(c, `M${x0 + 2} 4H10`, null, '#3a2a1e', 1);
      for (let k = 0; k < 7; k++) { const bx = 2 + k * (w - 6) / 6; P(c, `M${bx - 5} 2Q${bx} 1 ${bx + 5} 2Q${bx + 3} 8 ${bx} ${9 + (k % 3) * 2}Q${bx - 3} 7 ${bx - 5} 2Z`, k % 2 ? '#24503a' : '#2f6a45'); }
      P(c, `M-3 1.6Q0 -1 6 -1H${w - 2}Q${w + 2} -1 ${w + 2} 1Q${w * 0.8} 3.6 ${w * 0.66} 1.6Q${w * 0.5} 4 ${w * 0.36} 1.8Q${w * 0.2} 3.8 -3 1.6Z`, sn);
    },
    snow(c, w, h) { P(c, `M-3 ${h + 3}Q-2 1 7 0Q${w / 2} -1.4 ${w - 7} 0Q${w + 2} 1 ${w + 3} ${h + 3}Z`, '#e8f6fc'); P(c, `M-3 ${h + 3}Q-1 ${h * 0.6} 6 ${h * 0.62}Q${w * 0.4} ${h + 1} ${w * 0.7} ${h * 0.55}Q${w} ${h * 0.6} ${w + 3} ${h + 3}Z`, '#b4c4e2'); E(c, w * 0.36, 1.2, w * 0.24, 1.1, '#ffffff'); E(c, w * 0.72, 2.4, 3, 0.8, '#ffffff'); },
    igloo(c, w, h) {
      const x0 = w / 2, R = w / 2 + 6;
      c.save(); c.beginPath(); c.moveTo(x0 - R, h + 1); c.bezierCurveTo(x0 - R, -h * 0.34, x0 + R, -h * 0.34, x0 + R, h + 1); c.closePath(); c.fillStyle = '#e8f6fc'; c.fill(); c.clip();
      P(c, `M${x0 + 4} -4Q${x0 + 12} ${h * 0.5} ${x0 + 8} ${h + 2}H${x0 + R + 2}V-4Z`, '#c9d8ee');
      for (let q = 1; q < 5; q++) { const y = h + 1 - q * 6; P(c, `M${x0 - R} ${y + 1.6}Q${x0} ${y - 1.6} ${x0 + R} ${y + 1.6}`, null, '#93a5cf', 0.9); } for (let q = 0; q < 5; q++) for (let j = -3; j < 4; j++) { const x = x0 + j * 9 + (q % 2) * 4.5; L(c, x, h - q * 6, x - j * 0.3, h - q * 6 - 5, '#93a5cf', 0.8); }
      c.restore();
      P(c, `M${x0 - 9} ${h + 1}V${h - 6}Q${x0 - 9} ${h - 14} ${x0} ${h - 14}Q${x0 + 9} ${h - 14} ${x0 + 9} ${h - 6}V${h + 1}Z`, '#ffffff'); P(c, `M${x0 - 6} ${h + 1}V${h - 5}Q${x0 - 6} ${h - 11} ${x0} ${h - 11}Q${x0 + 6} ${h - 11} ${x0 + 6} ${h - 5}V${h + 1}Z`, '#16233a'); P(c, `M${x0 - 4} ${h + 1}Q${x0 - 3} ${h - 6} ${x0} ${h - 6}Q${x0 + 3} ${h - 6} ${x0 + 4} ${h + 1}Z`, '#e2b048'); E(c, x0, h, 2, 2.4, '#ffe08a');
    },
    snowman(c, w, h, r, knocked) {
      const ball = (y, R) => { E(c, 0, y, R, R, '#e8f6fc'); c.save(); c.beginPath(); c.arc(0, y, R, 0, TAU); c.clip(); E(c, R * 0.75, y + R * 0.5, R, R, '#b4c4e2'); c.restore(); };
      L(c, -6, h - 18, -13, h - 24, '#5a3b24', 1.2); L(c, -11, h - 22, -13, h - 20, '#5a3b24', 1); L(c, 6, h - 18, 12, h - 23, '#5a3b24', 1.2);
      ball(h - 6, 9); ball(h - 17, 7); [h - 20, h - 16, h - 12].forEach(y => E(c, -0.6, y, 0.9, 0.9, '#1a1410'));
      if (knocked) return; ball(h - 26, 5.4);
      P(c, `M-6 ${h - 23}Q0 ${h - 19.6} 6 ${h - 23}V${h - 20.6}Q0 ${h - 17.6} -6 ${h - 20.6}ZM3 ${h - 21}l4 7h-3.4l-2.6 -6z`, '#c8352e'); E(c, -2, h - 28, 0.9, 0.9, '#1a1410'); E(c, 2, h - 28, 0.9, 0.9, '#1a1410'); P(c, `M0 ${h - 26.6}l6 1.2l-6 1z`, '#e0782c');
      P(c, `M-7 ${h - 30.6}h14v1.8h-14zM-4.4 ${h - 38}h8.8v8h-8.8z`, '#3a2a1e'); c.fillStyle = '#c8352e'; c.fillRect(-4.4, h - 32.6, 8.8, 1.6); E(c, 0, h - 38, 4.6, 1.2, '#ffffff');
    },
    stal(c, w, h) {
      P(c, `M${w / 2 - 0.5} -1Q${w / 2 - 2} ${h * 0.6} -5 ${h + 2}H${w + 5}Q${w / 2 + 3} ${h * 0.6} ${w / 2 + 1} -1Z`, '#8d7690'); P(c, `M${w / 2 + 0.6} -1Q${w / 2 + 1} ${h * 0.6} ${w / 2 + 1} ${h + 2}H${w + 5}Q${w / 2 + 3} ${h * 0.6} ${w / 2 + 1} -1Z`, '#57465c');
      [0.4, 0.62, 0.82].forEach(u => { const q = 1 + u * u * w * 0.42; P(c, `M${w / 2 - q} ${h * u}q${q} 2 ${q * 2} 0`, null, '#40314a', 0.9); }); crystal(c, -1, h + 1.6, 0.5, ['#8fe0f0', '#4ab0c8']);
    },
    crate(c, w, h) {
      const one = (x, ww) => { c.fillStyle = '#8a5c34'; c.fillRect(x, 0, ww, h + 1); c.fillStyle = '#6b4a2a'; for (let y = 5; y < h; y += 5) c.fillRect(x, y, ww, 1); L(c, x + 3, h - 2, x + ww - 3, 3, '#a0703c', 2.6); L(c, x + 3, h - 0.4, x + ww - 1, 4.6, '#5a3b24', 0.8);
        c.fillStyle = '#c87a30'; c.fillRect(x, 0, ww, 2.4); c.fillRect(x, 0, 2.4, h + 1); c.fillStyle = '#5a3b24'; c.fillRect(x, h - 1.4, ww, 2.4); c.fillRect(x + ww - 2.4, 1, 2.4, h); [[1.2, 1.2], [ww - 1.2, 1.2], [1.2, h - 0.4], [ww - 1.2, h - 0.4]].forEach(([dx, dy]) => E(c, x + dx, dy, 0.7, 0.7, '#ffe08a')); };
      if (w > 30) { one(0, w / 2 - 0.5); one(w / 2 + 0.5, w / 2 - 0.5); c.fillStyle = '#1a1410'; c.fillRect(w / 2 - 0.5, 0, 1, h + 1); } else one(0, w);
    },
    ledge(c, w) {
      P(c, `M-3 0H${w + 3}L${w + 1} 5L${w - 6} 7L${w - 10} 14L${w - 15} 8L${w * 0.62} 9L${w * 0.5} 18L${w * 0.42} 9L16 8L12 12L8 7L0 5Z`, '#6d5a70'); P(c, `M-1 4H${w + 1}L${w - 6} 7L${w - 10} 14L${w - 15} 8L${w * 0.62} 9L${w * 0.5} 18L${w * 0.42} 9L16 8L12 12L8 7Z`, '#40314a'); c.fillStyle = '#a08ca4'; c.fillRect(-2, 0, w + 4, 1.4);
      [6, 22, 40].forEach((x, k) => { P(c, `M${x} 1q-1 4 0 ${5 + k}`, null, '#5e8f2e', 1); }); E(c, 9, 0.4, 5, 1, '#6fa23a'); E(c, w - 12, 0.4, 6, 1, '#6fa23a');
    },
    bush(c, w, h, r) {   // a snow-dusted holly bush, (0, 0) = top left of a w x h box
      c.beginPath(); c.rect(-4, -8, w + 8, h + 5); c.clip(); const lumps = [[0.24, 0.62, 0.3], [0.76, 0.62, 0.3], [0.5, 0.44, 0.36]]; lumps.forEach(([u, v, s]) => E(c, w * u, h * v + 1, w * s, h * 0.56, '#1c3530')); lumps.forEach(([u, v, s]) => E(c, w * u - 1, h * v - 0.6, w * s - 2, h * 0.48, '#24503a'));
      for (let i = 0; i < 26; i++) { const a = r() * TAU, q = Math.sqrt(r()), x = w / 2 + Math.cos(a) * q * w * 0.44, y = h * 0.56 + Math.sin(a) * q * h * 0.4; E(c, x, y, 2, 1.1, i % 3 ? '#3f8a3a' : '#5aa84a', a); }
      lumps.forEach(([u, v, s]) => E(c, w * u - 1, h * (v - 0.4), w * s * 0.7, 1.7, '#e8f6fc')); for (let i = 0; i < 8; i++) E(c, w * (0.14 + r() * 0.72), h * (0.45 + r() * 0.45), 1.1, 1.1, '#c8352e');
    },
  };
  // sprite set, built lazily once
  let S = null;
  function buildSprites() {
    if (S) return S;
    S = {};
    S.pipWalk = [0, 1, 2, 3].map(i => pipSprite({ leg: [24, 0, -24, 0][i], bob: [0, -1, 0, -1][i], tail: [-7, 0, 7, 0][i], larm: [18, 0, -18, 0][i], arm: [-8, 0, 8, 0][i] }));
    S.pipIdle = pipSprite({});
    S.pipIdles = [S.pipIdle, pipSprite({ tail: 7 }), pipSprite({ tail: -6 }), pipSprite({ eyes: 'blink' })];
    S.pipEat = [pipSprite({ item: 'spoon', arm: 0, mouth: 'open' }), pipSprite({ item: 'spoon', arm: -55, cheeks: true, eyes: 'happy' })];
    S.pipFish = pipSprite({ item: 'rod', arm: -18 });
    S.pipReel = pipSprite({ item: 'rod', arm: -30, mouth: 'open' });
    S.pipMag = pipSprite({ item: 'mag', arm: -40 });
    S.pipCheer = pipSprite({ arm: -110, larm: 110, eyes: 'happy', mouth: 'wide', bob: -2 });
    S.pipSad = pipSprite({ eyes: 'sad', arm: 20 });
    S.pipWalkL = S.pipWalk.map(flip);
    S.troll = { down: trollSprite({ arm: 'down', eyes: 'closed' }), up: trollSprite({ arm: 'up', mouth: 'chew', eyes: 'closed' }),
      happy: trollSprite({ arm: 'down', arms: 'up', eyes: 'closed', mouth: 'smile' }), sad: trollSprite({ arm: 'down', eyes: 'open', mouth: 'frown' }),
      angry: trollSprite({ arm: 'up', eyes: 'angry', mouth: 'chew' }) };
    S.elf = {};
    ['skateA', 'skateB', 'fish', 'cheer'].forEach(p => { S.elf['r' + p] = elfSprite({ pose: p, hat: '#c8352e' }); });
    S.elf.gfish = elfSprite({ pose: 'fish', hat: '#e2b048' }); S.elf.gcheer = elfSprite({ pose: 'cheer', hat: '#e2b048' });
    S.elfL = {}; Object.keys(S.elf).forEach(k => { S.elfL[k] = flip(S.elf[k]); });
    S.gob = { up: gobSprite({ pose: 'up' }), grab: gobSprite({ pose: 'grab' }), hit: gobSprite({ pose: 'hit' }), decoy: decoySprite() };
    S.fam = {
      papa: [pipSprite({ s: 0.58, coat: '#5a3b24', trim: '#d2c294', item: 'spoon' }), pipSprite({ s: 0.58, coat: '#5a3b24', trim: '#d2c294', item: 'spoon', arm: -55, eyes: 'happy', cheeks: true })],
      mama: [pipSprite({ s: 0.54, coat: '#6a3f7a', trim: '#f6efe2', dress: true, flower: '#e85a8a', item: 'spoon' }), pipSprite({ s: 0.54, coat: '#6a3f7a', trim: '#f6efe2', dress: true, flower: '#e85a8a', item: 'spoon', arm: -55, eyes: 'happy', cheeks: true })],
      kit1: [pipSprite({ s: 0.36, coat: '#c8352e', trim: '#f6efe2', item: 'spoon' }), pipSprite({ s: 0.36, coat: '#c8352e', trim: '#f6efe2', item: 'spoon', arm: -55, eyes: 'happy', cheeks: true }), pipSprite({ s: 0.36, coat: '#c8352e', trim: '#f6efe2', arm: -110, larm: 110, eyes: 'happy', mouth: 'wide' })],
      kit2: [pipSprite({ s: 0.34, coat: '#245a8a', trim: '#ffe08a', scarf: '#f3c94a', item: 'spoon' }), pipSprite({ s: 0.34, coat: '#245a8a', trim: '#ffe08a', scarf: '#f3c94a', item: 'spoon', arm: -55, eyes: 'happy', cheeks: true }), pipSprite({ s: 0.34, coat: '#245a8a', trim: '#ffe08a', scarf: '#f3c94a', arm: -110, larm: 110, eyes: 'happy', mouth: 'wide' })],
    };
    S.pipEatHappy = pipSprite({ item: 'spoon', arm: -55, cheeks: true, eyes: 'happy' });
    S.pipJump = pipSprite({ leg: 34, arm: -60, larm: 40, mouth: 'open' }); S.pipJumpL = flip(S.pipJump);
    S.pipDuck = pipSprite({ bob: 9, arm: 35, larm: -35, eyes: 'happy' });
    S.pipLean = [pipSprite({ item: 'rod', arm: -45, mouth: 'open', leg: -12 }), pipSprite({ item: 'rod', arm: -5, mouth: 'open', leg: 12 })];
    S.secret = [secretSprite(0), secretSprite(1)];
    S.elf.gsneak = elfSprite({ pose: 'skateB', hat: '#2f8a4a' }); S.elfL.gsneak = flip(S.elf.gsneak);
    S.santa = santaSprite();
    S.pipPour = pipSprite({ arm: -70, eyes: 'happy', mouth: 'wide' });
    S.coin = [coinSprite(0), coinSprite(1)];
    S.eel = [eelSprite(0), eelSprite(1)];
    S.bucket = bucketSprite();
    S.mag = [magSprite(false), magSprite(true)];
    S.iceHole = iceHole();
    S.holeBack = gobHole(false); S.holeFront = gobHole(true);
    S.bowl = bowlSprite(false); S.bigBowl = bowlSprite(true);
    const two = fn => [fn(0), fn(1)], folk = o => [folkSprite(o, 0), folkSprite(o, 1)];
    S.feast = {   // Pip's helpers, then the troll's, each with two frames (eating / resting), in HELPERS / TROLL_HELPERS order
      me: [two(spoonHelper), [elfSprite({ pose: 'stand', hat: '#2f8a4a' }), elfSprite({ pose: 'cheer', hat: '#2f8a4a' })],
        folk({ body: '#575b5e', bib: '#f6efe2', hat: 'horns', item: 'bigspoon', shield: true }),
        folk({ body: '#c8352e', belt: '#f3c94a', big: true, hat: 'band', hatCol: '#f6f2ea', item: 'mug', skin: '#e08a6a' }),
        folk({ body: '#7a3412', belt: '#f3c94a', big: true, hat: 'crown', item: 'cheese' }),
        two(cuisinePot),
        folk({ body: '#3a4a70', stripe: '#ffe08a', hat: 'wizard', hatCol: '#245a8a', item: 'waffle' }),
        two(factory),
        folk({ body: '#c8352e', bib: '#f6f2ea', hat: 'bun', item: 'ladle' }),
        two(excavatorSprite), two(shakerSprite), [miniSanta(), miniSanta()]],
      tr: [two(devilHelper), folk({ body: '#245a8a', stripe: '#f6f2ea', hat: 'band', hatCol: '#e85a8a', item: 'drum' }),
        folk({ body: '#6a4f8a', hat: 'hair', hatCol: '#3a2a1e', item: 'sign', sign: 'komle', grumpy: true }),
        folk({ body: '#8a7d60', coat: '#5a3b24', hat: 'foil', item: 'sign', sign: 'bowl', shades: true }),
        folk({ body: '#f6efe2', stripe: '#e85a8a', hat: 'cap', hatCol: '#e85a8a', item: 'cup', shades: true }),
        two(pokeDemon),
        folk({ body: '#5e8f2e', hat: 'hair', hatCol: '#e0782c', item: 'toast' }),
        folk({ body: '#e0782c', hat: 'hood', hatCol: '#e0782c', item: 'bottle', grumpy: true }),
        two(ghostHelper), two(cartonHelper), two(krakenHelper)],
      ev: { butter: butterSprite(), sled: two(sledSprite), magpie: two(magpieSprite), fisk: two(lutefiskSprite), pig: pigSprite() },
      gold: goldBowl(),
    };
    return S;
  }
  function spr(c, sp, x, y) { c.drawImage(sp.img, Math.round(x - sp.ax), Math.round(y - sp.ay)); }

  // ------------------------------------------------------------------ audio
  const AU = (function () {
    let A = null, M, MG, SG, noiseB, timer = null, song = null, next = 0, step = 0;
    let musicOn = load('pip-adv-music', '1') === '1', sfxOn = load('pip-adv-sfx', '1') === '1';
    const NM = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    function hz(n) { const m = /^([A-G])(#?)(\d)$/.exec(n); return 440 * Math.pow(2, ((+m[3] + 1) * 12 + NM[m[1]] + (m[2] ? 1 : 0) - 69) / 12); }
    function init() {
      if (!A) {
        const AC = global.AudioContext || global.webkitAudioContext; if (!AC) return false;
        A = new AC(); M = A.createGain(); M.gain.value = 0.55; M.connect(A.destination);
        MG = A.createGain(); MG.gain.value = musicOn ? 1 : 0; MG.connect(M);
        SG = A.createGain(); SG.gain.value = sfxOn ? 1 : 0; SG.connect(M);
        noiseB = A.createBuffer(1, A.sampleRate, A.sampleRate); const d = noiseB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (A.state === 'suspended') A.resume();
      return true;
    }
    function tone(f, t, d, type, vol, out, cut, slide) {
      const o = A.createOscillator(), g = A.createGain(), fl = A.createBiquadFilter();
      o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + d);
      fl.type = 'lowpass'; fl.frequency.value = cut || 4000;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, t + d);
      o.connect(fl); fl.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.05);
    }
    function bell(f, t, vol, out) { tone(f, t, 0.8, 'sine', vol, out); tone(f * 2.01, t, 0.35, 'sine', vol * 0.35, out); tone(f * 3, t, 0.18, 'sine', vol * 0.12, out); }
    function noise(t, d, vol, out, hp, lp) {
      const s = A.createBufferSource(), g = A.createGain(), fl = A.createBiquadFilter(); s.buffer = noiseB;
      fl.type = lp ? 'lowpass' : 'highpass'; fl.frequency.value = lp || hp || 6000;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + d); s.connect(fl); fl.connect(g); g.connect(out); s.start(t); s.stop(t + d + 0.02); return fl;
    }
    function kick(t) { const o = A.createOscillator(), g = A.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); g.gain.setValueAtTime(0.45, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15); o.connect(g); g.connect(MG); o.start(t); o.stop(t + 0.2); }
    const sp = s => s.split(/\s+/).filter(Boolean);
    const SONGS = {
      forest: { bpm: 132, lead: sp('E5 G5 C6 G5 E5 G5 A5 G5 C6 B5 A5 E5 C5 E5 A5 . F5 A5 C6 A5 F5 A5 G5 F5 D5 G5 B5 D6 B5 G5 F5 D5 E5 . G5 E5 C6 . G5 . A5 . C6 . E6 D6 C6 A5 F5 G5 A5 C6 A5 G5 F5 A5 G5 . B5 . D6 . . .'), bass: sp('C3 . G3 . C3 . G3 . A2 . E3 . A2 . E3 . F2 . C3 . F2 . C3 . G2 . D3 . G2 . D3 .'), perc: sp('k . h . k . h .') },
      ice: { bpm: 116, bell: true, lead: sp('G5 B5 D6 B5 G6 . D6 . E6 . B5 G5 E5 G5 B5 . C6 E6 G6 E6 C6 . E6 D6 D6 . F#6 . A6 . F#6 D6 B5 . D6 G6 . D6 B5 . G5 B5 E6 . D6 . B5 . E6 D6 C6 E6 G6 . E6 . F#6 E6 D6 . A5 . . .'), bass: sp('G2 . . . D3 . . . E2 . . . B2 . . . C3 . . . G2 . . . D3 . . . A2 . . .'), perc: sp('s s s s s s s s') },
      cave: { bpm: 140, lead: sp('A4 . C5 A4 E5 . C5 A4 F4 . A4 C5 F5 . E5 C5 G4 . B4 D5 G5 F5 E5 D5 E5 . G#4 . B4 . E5 . A5 . E5 . C5 . A4 . C5 D5 E5 F5 E5 D5 C5 A4 B4 . D5 . G5 . F5 D5 E5 D5 C5 B4 G#4 . E4 .'), bass: sp('A2 . A2 . E3 . A2 . F2 . F2 . C3 . F2 . G2 . G2 . D3 . G2 . E2 . E2 . B2 . E2 .'), perc: sp('k h . h k h . h') },
      home: { bpm: 112, lead: sp('C5 E5 G5 E5 C6 . G5 . A5 G5 F5 E5 D5 . . . F5 A5 C6 A5 F5 . A5 . G5 F5 E5 D5 C5 . . .'), bass: sp('C3 . G3 . A2 . E3 . F2 . C3 . G2 . D3 .'), perc: sp('k . h . . . h .') },
    };
    function playSong(name) {
      if (!A) return; if (song === name) return; stopSong(); song = name; step = 0; next = A.currentTime + 0.06;
      const s = SONGS[name], st = 60 / s.bpm / 2;
      timer = setInterval(() => {
        if (!A) return;
        while (next < A.currentTime + 0.15) {
          const n = s.lead[step % s.lead.length], b = s.bass[step % s.bass.length], p = s.perc[step % s.perc.length];
          if (n !== '.') { if (s.bell) bell(hz(n), next, 0.11, MG); else { tone(hz(n), next, 0.16, 'square', 0.055, MG, 2600); tone(hz(n), next, 0.16, 'triangle', 0.05, MG); } }
          if (b !== '.') tone(hz(b), next, 0.22, 'triangle', 0.14, MG);
          if (p === 'k') kick(next); else if (p === 'h') noise(next, 0.04, 0.05, MG); else if (p === 's') noise(next, 0.05, 0.03, MG, 8000);
          next += st; step++;
        }
      }, 25);
    }
    function stopSong() { clearInterval(timer); timer = null; song = null; }
    const FX = {
      nom: t => { tone(330 + Math.random() * 40, t, 0.05, 'square', 0.09, SG, 1500); tone(250, t + 0.05, 0.06, 'square', 0.08, SG, 1200); },
      tnom: t => { tone(120, t, 0.08, 'square', 0.06, SG, 700); },
      beep: t => tone(660, t, 0.12, 'square', 0.08, SG, 3000),
      go: t => { tone(990, t, 0.25, 'square', 0.09, SG, 3500); tone(1320, t + 0.02, 0.22, 'triangle', 0.06, SG); },
      splash: t => { const s = A.createBufferSource(), g = A.createGain(), f = A.createBiquadFilter(); s.buffer = noiseB; f.type = 'lowpass'; f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(300, t + 0.4); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45); s.connect(f); f.connect(g); g.connect(SG); s.start(t); s.stop(t + 0.5); },
      bite: t => { bell(hz('A6'), t, 0.16, SG); bell(hz('E7'), t + 0.06, 0.12, SG); },
      tick: t => tone(1800, t, 0.02, 'square', 0.025, SG, 5000),
      catch: t => ['C6', 'E6', 'G6', 'C7'].forEach((n, k) => bell(hz(n), t + k * 0.07, 0.13, SG)),
      escape: t => { tone(600, t, 0.3, 'triangle', 0.1, SG, 3000, 200); },
      elf: t => { tone(hz('E6'), t, 0.08, 'square', 0.04, SG, 3000); tone(hz('A6'), t + 0.08, 0.1, 'square', 0.04, SG, 3000); },
      bonk: t => { tone(520, t, 0.12, 'square', 0.16, SG, 4000, 110); noise(t, 0.05, 0.1, SG, 2000); },
      whiff: t => { noise(t, 0.12, 0.06, SG, 0, 1200); },
      pop: t => tone(300, t, 0.09, 'square', 0.05, SG, 2500, 700),
      jump: t => tone(330, t, 0.12, 'square', 0.05, SG, 3000, 660),
      secret: t => ['E6', 'G6', 'B6', 'E7', 'G7'].forEach((n, k) => bell(hz(n), t + k * 0.06, 0.12, SG)),
      splat: t => { noise(t, 0.18, 0.18, SG, 0, 1800); tone(180, t, 0.1, 'square', 0.06, SG, 900, 80); },
      snap: t => { tone(1400, t, 0.05, 'square', 0.08, SG, 6000, 300); noise(t, 0.08, 0.1, SG, 3000); },
      woosh: t => { const s = A.createBufferSource(), g = A.createGain(), f = A.createBiquadFilter(); s.buffer = noiseB; f.type = 'bandpass'; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(3000, t + 0.5); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.12, t + 0.25); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6); s.connect(f); f.connect(g); g.connect(SG); s.start(t); s.stop(t + 0.65); },
      choir: t => { ['C5', 'E5', 'G5', 'C6'].forEach((n, k) => { const o = A.createOscillator(), g = A.createGain(); o.type = 'triangle'; o.frequency.value = hz(n); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05, t + 0.6 + k * 0.1); g.gain.exponentialRampToValueAtTime(0.0008, t + 2.6); o.connect(g); g.connect(SG); o.start(t); o.stop(t + 2.7); }); },
      creak: t => tone(220, t, 0.14, 'sawtooth', 0.035, SG, 900, 260),
      thunk: t => { tone(160, t, 0.12, 'square', 0.12, SG, 800, 90); noise(t, 0.06, 0.12, SG, 0, 700); },
      steal: t => { ['B6', 'G6', 'D6'].forEach((n, k) => tone(hz(n), t + k * 0.06, 0.12, 'square', 0.05, SG, 3000)); tone(hz('E4'), t + 0.2, 0.2, 'square', 0.06, SG, 1200); },
      coin: t => { tone(hz('B5'), t, 0.07, 'square', 0.05, SG, 4000); tone(hz('E6'), t + 0.07, 0.15, 'square', 0.05, SG, 4000); },
      step: t => noise(t, 0.03, 0.02, SG, 0, 900),
      click: t => tone(880, t, 0.04, 'square', 0.05, SG, 3000),
      talk: t => tone(500 + Math.random() * 300, t, 0.025, 'square', 0.02, SG, 2500),
      win: t => { [['C5', 0], ['E5', 0.1], ['G5', 0.2], ['C6', 0.3], ['G5', 0.45], ['C6', 0.55]].forEach(([n, d]) => { tone(hz(n), t + d, 0.25, 'square', 0.06, SG, 2800); tone(hz(n), t + d, 0.25, 'triangle', 0.06, SG); }); tone(hz('C4'), t + 0.55, 0.5, 'triangle', 0.13, SG); },
      lose: t => { ['G4', 'F#4', 'F4', 'E4'].forEach((n, k) => tone(hz(n), t + k * 0.22, k === 3 ? 0.6 : 0.2, 'triangle', 0.16, SG, 4000, hz(n) * 0.96)); },
      fanfare: t => { [['G4', 0], ['C5', 0.12], ['E5', 0.24], ['G5', 0.36], ['E5', 0.52], ['G5', 0.62], ['C6', 0.74]].forEach(([n, d]) => { tone(hz(n), t + d, 0.3, 'square', 0.06, SG, 3000); tone(hz(n), t + d, 0.3, 'triangle', 0.06, SG); }); tone(hz('C3'), t + 0.74, 0.8, 'triangle', 0.15, SG); },
    };
    return {
      init, playSong, stopSong,
      sfx(name) { if (A && sfxOn && FX[name]) FX[name](A.currentTime + 0.01); },
      get music() { return musicOn; }, get sound() { return sfxOn; },
      setMusic(v) { musicOn = v; save('pip-adv-music', v ? '1' : '0'); if (MG) MG.gain.value = v ? 1 : 0; },
      setSound(v) { sfxOn = v; save('pip-adv-sfx', v ? '1' : '0'); if (SG) SG.gain.value = v ? 1 : 0; },
      suspend() { if (A && A.state === 'running') A.suspend(); }, resume() { if (A && A.state === 'suspended') A.resume(); },
    };
  })();
  function load(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }

  // ------------------------------------------------------------------ local feast board (used when no shared board is given)
  const LocalFeast = {   // the feast board in this browser, when no shared board is given
    async get() { try { return JSON.parse(load('pip-feast-local-scores', '[]')); } catch (e) { return []; } },
    async submit(name, ms) {
      const list = await this.get(); const me = { name, ms, t: Date.now() }; list.push(me); list.sort((a, b) => a.ms - b.ms);
      const top = list.slice(0, 10); save('pip-feast-local-scores', JSON.stringify(top));
      return { top, rank: list.indexOf(me) + 1 };
    },
  };

  // ------------------------------------------------------------------ DOM + styles
  const CSS = `
.pa{position:fixed;inset:0;z-index:3000;background:#0a0d12;display:flex;align-items:center;justify-content:center;touch-action:none;
 -webkit-user-select:none;user-select:none;-webkit-touch-callout:none;font-family:"Press Start 2P",ui-monospace,Menlo,Consolas,monospace;color:#f6efe2}
.pa[hidden],.pa [hidden]{display:none!important}.pa *{box-sizing:border-box}
.pa-wrap{display:flex;flex-direction:column;align-items:center;gap:8px}
.pa-stage{position:relative;background:#000;box-shadow:0 0 0 3px #1a1410,0 0 0 6px #6a5426,0 10px 40px #000a;--u:2px}
.pa-cv{display:block;width:100%;height:100%;image-rendering:pixelated;image-rendering:crisp-edges}
.pa-hud{position:absolute;left:0;right:0;top:0;display:flex;justify-content:space-between;align-items:flex-start;gap:6px;padding:calc(var(--u)*3);pointer-events:none;
 font-size:clamp(8px,calc(var(--u)*5.2),15px);text-shadow:2px 2px 0 #1a1410}
.pa-hud span{background:#1a1410cc;padding:4px 6px;border-radius:2px}.pa-hud .pa-time{color:#ffe08a}.pa-hud:empty{display:none}
.pa-score{position:absolute;left:50%;transform:translateX(-50%);top:calc(var(--u)*3 + 26px);font-size:clamp(8px,calc(var(--u)*4.6),14px);
 background:#1a1410cc;padding:4px 8px;border-radius:2px;white-space:nowrap;pointer-events:none;text-shadow:2px 2px 0 #1a1410}.pa-score:empty{display:none}
.pa-top{position:absolute;right:calc(var(--u)*3);bottom:calc(100% + 8px);display:flex;gap:6px}
.pa-btn{font:inherit;font-size:clamp(9px,1.6vw,13px);line-height:1.2;color:#ffe08a;background:#2a2416;border:3px solid #e2b048;border-radius:3px;padding:10px 14px;cursor:pointer;
 box-shadow:0 4px 0 #9c6d16;text-transform:uppercase;letter-spacing:.04em;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.pa-btn:hover,.pa-btn:focus-visible{background:#3a3018;outline:none;color:#fff3b8}.pa-btn:active,.pa-btn.on{transform:translateY(3px);box-shadow:0 1px 0 #9c6d16}
.pa-btn.big{font-size:clamp(12px,2.4vw,18px);padding:14px 22px}.pa-btn.ghost{border-color:#6a5426;color:#cfc5ae;box-shadow:0 4px 0 #3a3018}
.pa-btn.small{padding:6px 8px;font-size:11px;box-shadow:0 3px 0 #9c6d16;border-width:2px}.pa-btn.off{opacity:.55}
.pa-talk{position:absolute;left:3%;right:3%;bottom:4%;background:#1a1410f2;border:3px solid #e2b048;border-radius:3px;
 padding:calc(var(--u)*5 + 6px) calc(var(--u)*4 + 6px) calc(var(--u)*4 + 8px);font-size:clamp(8px,calc(var(--u)*4.6),15px);line-height:1.75;
 letter-spacing:.02em;word-spacing:.15em;box-shadow:0 4px 0 #9c6d16;cursor:pointer}
.pa-talk b{position:absolute;left:calc(var(--u)*3 + 4px);top:0;transform:translateY(-55%);color:#1a1410;background:#ffe08a;padding:3px 8px;border:2px solid #9c6d16;
 font-weight:400;font-size:.92em;line-height:1.3}
.pa-talk span{display:block;min-height:3.5em}
.pa-talk i{position:absolute;right:10px;bottom:5px;font-style:normal;color:#e2b048;animation:pablink 1s steps(2) infinite}
.pa-say{position:absolute;transform:translate(-50%,-100%);background:#f6efe2;color:#1a1410;border:2px solid #1a1410;border-radius:3px;padding:5px 8px;
 font-size:clamp(7px,calc(var(--u)*3.6),12px);line-height:1.5;max-width:42%;width:max-content;text-align:center;pointer-events:none;box-shadow:0 2px 0 #1a1410}
.pa-say::after{content:"";position:absolute;left:50%;bottom:-7px;margin-left:-5px;border:5px solid transparent;border-top-color:#1a1410;border-bottom:0}
.pa-say.pip{background:#ffe08a}.pa-say.elf{background:#e8f6fc}.pa-say.fam,.pa-say.kit{background:#f6efe2}
@keyframes pablink{50%{opacity:0}}
.pa-panel{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#0a0d12aa;padding:4%}
.pa-card{background:#1a1410f5;border:3px solid #e2b048;border-radius:4px;box-shadow:0 6px 0 #9c6d16;padding:18px 20px;max-width:92%;max-height:100%;overflow:auto;text-align:center;
 font-size:clamp(9px,calc(var(--u)*4.6),14px);line-height:1.8}
.pa-card h2{font-size:clamp(14px,calc(var(--u)*9),30px);color:#ffe08a;margin:0 0 10px;text-shadow:3px 3px 0 #9c6d16;font-weight:400;line-height:1.3}
.pa-card h3{font-size:clamp(11px,calc(var(--u)*6),18px);color:#ffe08a;margin:0 0 8px;font-weight:400}
.pa-card p{margin:0 0 12px}.pa-card .pa-row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:8px}
/* the buttons stay in view when a card is taller than a small screen: its text scrolls behind them */
.pa-card>.pa-row:last-child,.pa-card>.pa-foot{position:sticky;bottom:-18px;margin:8px -20px -18px;padding:8px 10px 12px;background:#1a1410;border-top:2px solid #3a2e1c}.pa-foot>.pa-row:first-child{margin-top:0}
@media (max-height:520px),(max-width:520px){.pa-panel{position:fixed;z-index:5;padding:3%}.pa-card{padding:10px 12px;max-width:96%}.pa-card>.pa-row:last-child,.pa-card>.pa-foot{bottom:-10px;margin:6px -12px -10px;padding:6px 8px 8px}}
.pa-keys{display:inline-block;color:#1a1410;background:#f6efe2;border-radius:2px;padding:1px 5px;margin:0 2px;box-shadow:0 2px 0 #8a7d60}
.pa-card table{margin:6px auto 10px;border-collapse:collapse}.pa-card td{padding:3px 8px;text-align:left}.pa-card td:last-child{text-align:right;color:#ffe08a}
.pa-card tr.me td{color:#3ee0a0}.pa-card input{font:inherit;font-size:clamp(10px,2vw,14px);background:#0a0d12;color:#ffe08a;border:3px solid #6a5426;padding:8px;width:min(260px,70vw);text-align:center;text-transform:uppercase}
.pa-card input:focus{outline:none;border-color:#e2b048}.pa-err{color:#f0918a;min-height:1.5em;margin:4px 0}
.pa-ctrl{display:flex;gap:10px;justify-content:center;align-items:center;min-height:64px;flex-wrap:wrap;color:#cfc5ae;font-size:clamp(9px,1.4vw,12px);text-align:center}
.pa-ctrl .pa-btn{min-width:150px;min-height:52px}
.pa-ctrl .pa-btn.pa-arrow{min-width:64px}
.pa-turn{display:none;width:100%;color:#8a7d60;font-size:10px;margin-top:6px}
@media (orientation:portrait) and (max-width:640px){.pa-turn{display:block}}
.pa-toast{position:absolute;left:50%;top:22%;transform:translateX(-50%);font-size:clamp(12px,calc(var(--u)*9),32px);color:#ffe08a;text-shadow:3px 3px 0 #1a1410,0 0 12px #e2b04888;pointer-events:none;white-space:nowrap}
.pa.pa-feast .pa-toast{white-space:normal;width:max-content;max-width:94%;text-align:center;line-height:1.5}
.pa-toast.small{font-size:clamp(9px,calc(var(--u)*5),16px)}
.pa-tcard{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;pointer-events:none;text-align:center}
.pa-tcard small{font-size:clamp(9px,calc(var(--u)*5),16px);color:#e2b048;letter-spacing:.2em}.pa-tcard b{font-weight:400;font-size:clamp(14px,calc(var(--u)*10),34px);color:#ffe08a;text-shadow:3px 3px 0 #9c6d16}
.pa-ctx .pa-btn{animation:pablink .5s steps(2) infinite;border-color:#ffe14a}
.pa-logo{font-size:clamp(18px,calc(var(--u)*13),46px)!important}
@media (max-width:640px){.pa-ctrl .pa-btn{min-width:120px;min-height:60px}.pa-top{right:0}}
.pa-say.troll{background:#f0b0a0}
.pa.pa-feast.pa-stack{align-items:flex-start;overflow:auto}
.pa-head{font-size:clamp(12px,2.6vw,20px)!important;padding:16px 22px!important;border-color:#ffe14a!important;box-shadow:0 5px 0 #9c6d16,0 0 18px #e2b04866!important}
.pa-sub{font-size:.8em;color:#cfc5ae;margin:6px 0 10px!important}
.pa.pa-feast .pa-ctrl{display:block;min-height:0;overflow:auto;padding:2px 4px 8px;text-align:left;color:#f6efe2;-webkit-overflow-scrolling:touch;touch-action:pan-y}
.pa-wrap.side{flex-direction:row;align-items:flex-start;gap:14px}
.pa-shop{display:flex;flex-direction:column;gap:7px;font-size:clamp(8px,1.05vw,11px);line-height:1.5}
.pa-shop h4{margin:4px 0 0;font-weight:400;font-size:1em;color:#e2b048}.pa-shop h4 span{color:#8a7d60}
.pa-shop-top{display:flex;gap:10px;align-items:center;position:sticky;top:0;background:#0a0d12;padding:4px 0;z-index:1}
.pa-ctrl .pa-btn.pa-eat{min-width:120px;min-height:56px}
.pa-wallet small{display:block;color:#cfc5ae;font-size:.9em}.pa-wallet b{display:block;color:#ffe08a;font-weight:400;font-size:1.45em;line-height:1.4}
.pa-list{display:grid;grid-template-columns:1fr;gap:5px}
.pa-wrap:not(.side) .pa-list{grid-template-columns:repeat(auto-fill,minmax(210px,1fr))}
.pa-buy{display:grid;grid-template-columns:30px 1fr auto;grid-template-rows:auto auto;column-gap:8px;align-items:center;text-align:left;font:inherit;font-size:1em;line-height:1.5;color:#f6efe2;
 background:#2a2416;border:2px solid #6a5426;border-radius:3px;padding:5px 8px;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.pa-buy img{grid-row:1/3;width:30px;height:30px;image-rendering:pixelated;object-fit:contain}
.pa-buy .nm{color:#ffe08a}.pa-buy .ow{grid-row:1/3;grid-column:3;font-size:1.6em;color:#cfc5ae}.pa-buy .ct{color:#3ee0a0;font-size:.9em}
.pa-buy.no .ct{color:#f0918a}.pa-buy.no{opacity:.72}.pa-buy.lock{opacity:.45;cursor:default}
.pa .pa-buy.best,.pa .pa-up.best{border-color:#3ee0a0;box-shadow:0 0 10px #3ee0a066}
.pa-buy.best .nm::after,.pa-up.best b::after{content:" · Pip’s pick";color:#3ee0a0;font-size:.75em}
.pa-buy:hover:not(.no):not(.lock),.pa-buy:focus-visible{border-color:#e2b048;background:#3a3018;outline:none}.pa-buy:active:not(.no){transform:translateY(2px)}
.pa-ups{display:flex;flex-wrap:wrap;gap:5px}.pa-ups h4{width:100%}
.pa-up{font:inherit;font-size:.95em;text-align:left;color:#f6efe2;background:#2a2416;border:2px solid #e2b048;border-radius:3px;padding:5px 7px;cursor:pointer;box-shadow:0 0 10px #e2b04855;touch-action:manipulation}
.pa-up b{display:block;color:#ffe08a;font-weight:400}.pa-up span{color:#cfc5ae;font-size:.9em}.pa-up.no{opacity:.55;box-shadow:none;border-color:#6a5426}
.pa-rival{display:flex;flex-wrap:wrap;gap:4px 10px;color:#f0b0a0;font-size:.92em}.pa-rival span{display:inline-flex;align-items:center;gap:4px}.pa-rival img{width:20px;height:20px;image-rendering:pixelated;object-fit:contain}.pa-rival i{font-style:normal;color:#ffe08a}
.pa-score small{color:#cfc5ae}`;
  let root, stage, cv, cx, hud, scoreEl, talkEl, panel, ctrl, toastEl, topEl, sayEls, tcardEl;
  function buildDom() {
    if (root) return;
    if (!document.getElementById('pa-style')) {
      const st = document.createElement('style'); st.id = 'pa-style'; st.textContent = CSS; document.head.appendChild(st);
      if (!document.querySelector('link[data-pa-font]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.dataset.paFont = '1'; l.href = 'https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap'; document.head.appendChild(l); }
    }
    root = document.createElement('div'); root.className = 'pa'; root.hidden = true;
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', "Pip's Adventure");
    root.innerHTML = `<div class="pa-wrap"><div class="pa-stage"><canvas class="pa-cv" width="${GW}" height="${GH}" aria-hidden="true"></canvas>
      <div class="pa-hud"></div><div class="pa-score" aria-live="polite"></div><div class="pa-toast" hidden></div>
      <div class="pa-talk" hidden role="status" aria-live="polite"><b></b><span></span><i>▼</i></div><div class="pa-say elf" hidden aria-live="polite"></div><div class="pa-say skate elf" hidden></div><div class="pa-say fam" hidden aria-live="polite"></div><div class="pa-say kit" hidden></div><div class="pa-say pip" hidden></div><div class="pa-say troll" hidden></div><div class="pa-panel" hidden></div><div class="pa-tcard" hidden><small></small><b></b></div>
      <div class="pa-top"><button type="button" class="pa-btn small" data-a="music" aria-label="Music on or off">♪ Music</button><button type="button" class="pa-btn small" data-a="sound" aria-label="Sound effects on or off">SFX</button><button type="button" class="pa-btn small" data-a="pause" aria-label="Pause">II</button><button type="button" class="pa-btn small" data-a="close" aria-label="Close the game">✕</button></div>
      </div><div class="pa-ctrl"></div><div class="pa-turn">Tip: turn your phone sideways for a bigger view</div></div>`;
    document.body.appendChild(root);
    stage = root.querySelector('.pa-stage'); cv = root.querySelector('.pa-cv'); cx = cv.getContext('2d'); cx.imageSmoothingEnabled = false;
    hud = root.querySelector('.pa-hud'); scoreEl = root.querySelector('.pa-score'); talkEl = root.querySelector('.pa-talk');
    tcardEl = root.querySelector('.pa-tcard');
    sayEls = { elf: root.querySelector('.pa-say.elf:not(.skate)'), skate: root.querySelector('.pa-say.skate'), fam: root.querySelector('.pa-say.fam'), kit: root.querySelector('.pa-say.kit'), pip: root.querySelector('.pa-say.pip'), troll: root.querySelector('.pa-say.troll') };
    panel = root.querySelector('.pa-panel'); ctrl = root.querySelector('.pa-ctrl'); toastEl = root.querySelector('.pa-toast'); topEl = root.querySelector('.pa-top');
    topEl.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; AU.init(); const a = b.dataset.a;
      if (a === 'music') { AU.setMusic(!AU.music); syncTop(); } else if (a === 'sound') { AU.setSound(!AU.sound); syncTop(); }
      else if (a === 'pause') togglePause(); else if (a === 'close') close(); });
    talkEl.addEventListener('pointerdown', e => { e.preventDefault(); advanceTalk(); });
    ctrl.addEventListener('click', e => { const b = e.target.closest('[data-buy],[data-up]'); if (!b) return; AU.init();
      if (b.dataset.buy !== undefined) feastBuy(+b.dataset.buy); else { const [i, j] = b.dataset.up.split(':').map(Number); feastBuyUp(i, j); } });
    cv.addEventListener('pointerdown', onCanvasDown); cv.addEventListener('pointermove', onCanvasMove);
    window.addEventListener('pointerup', () => { G.hold = false; }); window.addEventListener('pointercancel', () => { G.hold = false; });
    root.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('resize', layout); document.addEventListener('visibilitychange', () => { if (document.hidden && G.open && !G.paused && (G.mode === 'play' || G.mode === 'feast')) togglePause(); });
    window.addEventListener('pagehide', () => { if (G.open) feastSave(); });
  }
  function syncTop() {
    const [m, s] = topEl.querySelectorAll('[data-a="music"],[data-a="sound"]');
    m.classList.toggle('off', !AU.music); s.classList.toggle('off', !AU.sound);
    m.setAttribute('aria-pressed', AU.music); s.setAttribute('aria-pressed', AU.sound);
  }
  function layout() {
    if (!root || root.hidden) return;
    const vw = window.innerWidth, vh = window.innerHeight, feast = root.classList.contains('pa-feast'), side = feast && vw >= 900 && vw / vh > 1.3;
    root.querySelector('.pa-wrap').classList.toggle('side', side); root.classList.toggle('pa-stack', feast && !side);
    let w = feast ? (side ? Math.min(vw - 360, (vh - 70) * 16 / 9, 1100) : Math.min(vw - 12, (vh - 300) * 16 / 9, 1100)) : Math.min(vw - 12, (vh - 140) * 16 / 9, 1280);
    if (w / GW >= 2) w = Math.floor(w / GW * 2) / 2 * GW;   // keep big pixel scales at a multiple of 0.5
    w = Math.max(240, Math.floor(w));
    stage.style.width = w + 'px'; stage.style.height = Math.round(w * 9 / 16) + 'px';
    stage.style.setProperty('--u', (w / GW) + 'px');
    stage.style.marginTop = '40px';
    if (feast) { const sh = Math.round(w * 9 / 16); if (side) { ctrl.style.width = '320px'; ctrl.style.maxHeight = (sh + 40) + 'px'; ctrl.style.marginTop = '0'; }
      else { ctrl.style.width = w + 'px'; ctrl.style.maxHeight = Math.max(160, vh - sh - 70) + 'px'; ctrl.style.marginTop = ''; } }
  }

  // ------------------------------------------------------------------ game state
  const G = { open: false, mode: 'title', paused: false, t: 0, hold: false, keys: {}, scene: 0, cam: 0, pipX: 0, face: 1,
    total: 0, splits: [0, 0, 0], found: 0, got: {}, reveal: {}, lvl: null, talk: null, parts: [], shake: 0, pointer: null, opts: {} };
  const SCENES = [
    { name: 'The forest', bg: buildForest, song: 'forest', len: 960, stop: 760 },
    { name: 'The frozen lake', bg: buildLake, song: 'ice', len: 960, stop: 736 },
    { name: 'Goblin mountain', bg: buildCave, song: 'cave', len: 960, stop: 696 },
    { name: 'Home', bg: buildHome, song: 'home', len: GW, stop: 250 },
    { name: 'Home sweet home', bg: buildDen, song: 'home', len: GW, stop: 0 },
  ];
  const EOFF = i => SCENES[i].len - 640;   // the encounter sits on the last screen; its art was laid out for a 640-wide world
  // Walk obstacles and the five secret coins. solids: x = left edge, top = standing height; 'branch'/'ledge' are one-way platforms.
  const WORLD = [
    { solids: [{ x: 150, w: 40, top: 142, k: 'log' }, { x: 246, w: 40, top: 128, k: 'rock' }, { x: 300, w: 50, top: 98, k: 'branch' }, { x: 520, w: 44, top: 140, k: 'log' }, { x: 604, w: 16, top: 132, k: 'stump' }],
      gaps: [], bushes: [{ x: 430 }, { x: 96 }], secrets: [{ x: 326, y: 86 }, { x: 430, y: 142, hide: 'bush' }] },
    { solids: [{ x: 120, w: 56, top: 148, k: 'snow' }, { x: 330, w: 32, top: 128, k: 'igloo' }, { x: 470, w: 40, top: 148, k: 'snow' }],
      gaps: [{ x: 230, w: 26 }, { x: 410, w: 22 }, { x: 600, w: 26 }], snowman: { x: 560 }, secrets: [{ x: 352, y: 112 }, { x: 560, y: 150, hide: 'snowman' }] },
    { solids: [{ x: 170, w: 14, top: 132, k: 'stal' }, { x: 300, w: 16, top: 128, k: 'stal' }, { x: 404, w: 40, top: 130, k: 'crate' }, { x: 456, w: 56, top: 98, k: 'ledge' }, { x: 590, w: 14, top: 134, k: 'stal' }],
      gaps: [{ x: 352, w: 24 }], secrets: [{ x: 486, y: 86 }] },
    { solids: [], gaps: [], secrets: [] },
  ];
  const SECRETS_TOTAL = WORLD.reduce((n, w) => n + w.secrets.length, 0);
  const isTouch = () => window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const fmt = ms => { const s = ms / 1000, m = Math.floor(s / 60); return m + ':' + (s - m * 60).toFixed(1).padStart(4, '0'); };
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const gold = c => { c = Math.round(c); const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, k = c % 100; return g ? `${g}g ${s}s` : s ? `${s}s ${k}c` : `${k}c`; };

  function setHud(left, right) { const h = left || right ? `<span>${left || ''}</span><span class="pa-time">${right || ''}</span>` : ''; if (hud._h !== h) { hud._h = h; hud.innerHTML = h; } }
  function setScore(html) { html = html || ''; if (scoreEl._h !== html) { scoreEl._h = html; scoreEl.innerHTML = html; } }
  function toast(text, ms, small) { toastEl.textContent = text; toastEl.classList.toggle('small', !!small); toastEl.hidden = false; clearTimeout(toastEl._t); if (ms) toastEl._t = setTimeout(() => { toastEl.hidden = true; }, ms); }
  function hideToast() { toastEl.hidden = true; }
  // little speech bubbles over the scene, at game coordinates (x, y = bottom of the bubble)
  function say(who, text, x, y, ms, follow) {
    const el = sayEls[who]; if (!el) return; el._follow = follow || null;
    el.textContent = text; el.hidden = false; el._half = Math.min(48, el.offsetWidth / Math.max(1, stage.clientWidth) * 50 + 1); placeSay(el, x, y);
    clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, ms || 2200);
  }
  function placeSay(el, x, y) { el.style.left = Math.max(el._half, Math.min(100 - el._half, x / cv.width * 100)) + '%'; el.style.top = (y / cv.height * 100) + '%'; }
  function followSays() {
    if (!sayEls) return;
    for (const el of Object.values(sayEls)) if (!el.hidden && el._follow) placeSay(el, ...el._follow());
  }
  function hideSays() { if (sayEls) Object.values(sayEls).forEach(el => { el.hidden = true; clearTimeout(el._t); }); }
  function showPanel(html) { G.guardUntil = performance.now() + 250; panel.innerHTML = `<div class="pa-card">${html}</div>`; panel.hidden = false; const f = panel.querySelector('input, .pa-btn'); if (f) setTimeout(() => f.focus({ preventScroll: true }), 30); }
  function hidePanel() { panel.hidden = true; panel.innerHTML = ''; }
  function controls(html) { ctrl.innerHTML = html || ''; bindHolds(); }
  function bindHolds(scope) {
    scope = scope || ctrl;
    scope.querySelectorAll('[data-hold]').forEach(b => {
      b.addEventListener('pointerdown', e => { e.preventDefault(); AU.init(); b.setPointerCapture && b.setPointerCapture(e.pointerId); b.classList.add('on'); G.keys[b.dataset.hold] = true; press(b.dataset.hold); });
      const up = () => { b.classList.remove('on'); G.keys[b.dataset.hold] = false; };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    });
    scope.querySelectorAll('[data-tap]').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); AU.init(); press(b.dataset.tap); b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 90); }));
  }
  panelClick();
  function panelClick() {
    document.addEventListener('click', e => {
      if (!root || !panel.contains(e.target)) return; const b = e.target.closest('[data-go]'); if (!b) return;
      if (e.isTrusted && performance.now() < (G.guardUntil || 0)) return;   // the tap that opened this panel lands here too
      AU.init(); AU.sfx('click'); const go = b.dataset.go;
      if (go === 'play') startGame(); else if (/^lv\d$/.test(go)) startGame(+go[2]); else if (go === 'title') toTitle();
      else if (go === 'feast') feastMenu(); else if (go === 'feast-new') { feastClear(); feastStart(false); } else if (go === 'feast-resume') feastStart(true);
      else if (go === 'feast-board') showFeastBoard(); else if (go === 'feast-back') feastHowto(G.feastFrom); else if (go === 'feast-continue') feastContinue();
      else if (go === 'start') { hidePanel(); startCountdown(); } else if (go === 'retry') { hidePanel(); startCountdown(); }
      else if (go === 'resume') togglePause(); else if (go === 'quit') toTitle(); else if (go === 'close') close();
    });
    document.addEventListener('submit', e => { if (root && panel.contains(e.target)) { e.preventDefault(); submitFeast(); } });
  }

  // ------------------------------------------------------------------ transitions (iris wipe + title card)
  function transition(card, go) {
    hideSays(); controls(''); hideToast(); hidePanel(); AU.sfx('woosh');
    const sp = G.arena ? [AR.pip[0], AR.pip[1] - 20] : G.mode === 'title' ? [70, SCENES[0].bg().ground - 20] : [G.pipX - G.cam, (G.pipY || 150) - 20];
    G.trans = { ph: 'out', t: 0, card, go, cx: sp[0], cy: sp[1], after: null };
  }
  function updateTrans(dt) {
    const T = G.trans; T.t += dt;
    if (T.ph === 'out' && T.t >= 0.6) { T.ph = 'card'; T.t = 0; hidePanel(); T.go(); tcardEl.querySelector('small').textContent = T.card[0] || ''; tcardEl.querySelector('b').textContent = T.card[1] || ''; tcardEl.hidden = false; }
    else if (T.ph === 'card' && T.t >= 1.4) { T.ph = 'in'; T.t = 0; tcardEl.hidden = true; T.cx = G.arena ? AR.pip[0] : G.scene === 4 ? 80 : G.pipX - G.cam; T.cy = (G.arena ? AR.pip[1] : G.scene === 4 ? 140 : G.pipY || 150) - 20; AU.sfx('woosh'); }
    else if (T.ph === 'in' && T.t >= 0.6) { G.trans = null; if (T.after) T.after(); }
  }
  function drawTrans() {
    const T = G.trans; if (!T) return;
    const e = x => x * x * (3 - 2 * x), R = cv.width * 1.125;
    const r = T.ph === 'out' ? R * (1 - e(Math.min(1, T.t / 0.6))) : T.ph === 'in' ? R * e(Math.min(1, T.t / 0.6)) : 0;
    cx.fillStyle = '#000'; cx.beginPath(); cx.rect(0, 0, cv.width, cv.height);
    if (r > 0.5) { cx.moveTo(T.cx + r, T.cy); cx.arc(T.cx, T.cy, r, 0, TAU, true); }
    cx.fill('evenodd');
  }

  // ------------------------------------------------------------------ flow
  function toTitle() {
    feastExit(); G.feast = null;
    G.mode = 'title'; G.paused = false; hidePanel(); hideTalk(); hideToast(); hideSays(); setHud(); setScore(); controls('');
    G.scene = 0; G.bg = SCENES[0].bg(); G.cam = 0; G.pipX = 120; G.face = 1; G.lvl = null; G.parts = [];
    AU.playSong('forest');
    const sv = feastLoad();
    showPanel(`<h2 class="pa-logo">Pip's<br>Adventure</h2>
      <div class="pa-row"><button type="button" class="pa-btn big pa-head" data-go="feast">🥣 Troll's Porridge Feast</button></div>
      <p class="pa-sub">${sv ? `Your feast is waiting: ${pct(sv.me.eaten)}% eaten, ${fmt(sv.ms || 0)} played.` : 'Eat a billion spoonfuls before the troll does. Hire helpers!'}</p>
      <div class="pa-row"><button type="button" class="pa-btn" data-go="play">▶ Full adventure</button><button type="button" class="pa-btn" data-go="lv1">Ice fishing</button><button type="button" class="pa-btn" data-go="lv2">Goblin bonk</button></div>
      <div class="pa-row"><button type="button" class="pa-btn small ghost" data-go="feast-board">Feast board</button></div>
      <p style="margin:12px 0 0;color:#8a7d60;font-size:.85em">${isTouch() ? 'Works with the buttons on screen' : 'Keyboard or mouse'}</p>`);
  }
  function startGame(level) {
    G.total = 0; G.splits = [0, 0, 0]; G.practice = !!level; G.found = 0; G.got = {}; G.blessed = false; level = level || 0;
    transition([`Level ${level + 1}`, SCENES[level].name], () => { beginScene(level); if (level) G.pipX = SCENES[level].stop - 60; });
  }
  function beginScene(i) {
    hideSays(); G.scene = i; const sc = SCENES[i]; G.bg = sc.bg(); G.skateT = 2; G.skateFirstDone = false; G.cam = 0; G.pipX = 28; G.face = 1; G.lvl = null; G.parts = [];
    G.pipY = G.bg.ground; G.vy = 0; G.onGround = true; G.safeX = 28; G.reveal = {};
    G.mode = 'walk'; AU.playSong(sc.song);
    walkHud(); setScore('');
    controls(`<button type="button" class="pa-btn big pa-arrow" data-hold="left" aria-label="Walk left">◀</button><button type="button" class="pa-btn big" data-hold="jump">Jump</button><button type="button" class="pa-btn big pa-arrow" data-hold="right" aria-label="Walk right">▶</button>${isTouch() ? '' : '<span><span class="pa-keys">A</span><span class="pa-keys">D</span> walk · <span class="pa-keys">W</span> jump</span>'}`);
    const intro = [
      [{ who: '', text: "It’s Christmas Eve. Pip is carrying his gold home from the Night Market, and the shortcut goes through the forest… what could go wrong?" }, { who: '', text: 'Walk with A and D, jump with W. Five secret coins are hidden along the way…' }],
      [{ who: '', text: 'Past the forest, the path crosses a frozen lake under the northern lights. Someone is laughing out on the ice…' }],
      [{ who: '', text: 'The last stretch runs through a mountain tunnel. It smells of… goblin.' }],
      [{ who: '', text: 'Pip can see his house! The lanterns of the Night Market are still glowing.' }],
    ][i];
    talk(intro, () => { G.mode = 'walk'; });
  }
  function walkHud() { const i = G.scene; setHud(i < 3 ? `Level ${i + 1} · ${SCENES[i].name}` : 'Home', `★ ${G.found || 0}/${SECRETS_TOTAL}${G.total ? ' · ' + fmt(G.total) : ''}`); }
  function arrive() {
    G.mode = 'talk'; controls(''); G.face = 1; G.pipY = G.bg.ground; G.vy = 0;
    const lines = [
      [{ who: 'Troll', text: 'HOHO! A little fox in MY forest, on Christmas Eve! Nobody passes without a rice porridge feast.' }, { who: 'Troll', text: 'A BILLION spoonfuls each! First to a billion wins. My friends will help me, and you can hire your own.' }, { who: 'Pip', text: 'Rice porridge with cinnamon, sugar and butter? A billion? I’ll need a bigger spoon.' }],
      [{ who: 'Elf', text: 'Ho ho! A visitor! We are having a fishing contest on the ice.' }, { who: 'Elf', text: 'First to catch 10 Stonescale Eels wins. Dare to join, fox?' }, { who: 'Pip', text: 'I know a thing or two about eels.' }],
      [{ who: 'Goblins', text: 'Shiny! Shiny coins! Give us the shiny coins!' }, { who: 'Pip', text: 'Not a chance. Back, you greedy goblins!' }, { who: 'Goblins', text: 'Hee hee. Some of us are made of wood. Bonk the wrong one and we take a coin!' }],
      [{ who: 'Pip', text: 'Home at last, with every coin. What an adventure!' }],
    ][G.scene];
    talk(lines, () => { if (G.scene < 3) howTo(); else if ((G.found || 0) >= SECRETS_TOTAL) startSanta(); else transition(['', 'Home sweet home'], startEnding); });
  }
  function howTo() {
    const t = isTouch(), lv = G.scene;
    if (lv === 0) { transition(['', "Troll's Porridge Feast"], () => { setArena(true); feastHowto('adv'); }); return; }
    const txt = [
      '',   // level 1 is the feast (feastHowto)
      `<h3>Ice fishing</h3><p>Catch 10 Stonescale Eels before the elves.</p><p>When the float dips and <b>!</b> appears, ${t ? 'tap <b>REEL</b>' : 'press <span class="pa-keys">Space</span>'} to hook the eel.</p><p><b>Tug-of-war:</b> pull the way the arrow points (${t ? '◀ ▶' : '<span class="pa-keys">A</span> <span class="pa-keys">D</span>'}). Pulling the wrong way strains the line, and it snaps if the line meter fills up. When the eel tires, mash ${t ? 'REEL' : '<span class="pa-keys">Space</span>'} to land it.</p><p><b>Mind the elves:</b> ${t ? 'tap Duck for snowballs, Shoo for eel thieves, and ◀ ▶ ◀ ▶ to untangle your line' : '<span class="pa-keys">S</span> ducks snowballs, <span class="pa-keys">W</span> shoos eel thieves, and ◀ ▶ ◀ ▶ untangles your line'}.</p>`,
      `<h3>Goblin bonk</h3><p>Bonk 30 goblins before they steal all 8 of Pip's coins.</p><p>${t ? 'Tap a goblin to bonk it with the magnifying glass.' : 'Click a goblin, or use <span class="pa-keys">Q</span><span class="pa-keys">W</span><span class="pa-keys">E</span><span class="pa-keys">R</span> / <span class="pa-keys">A</span><span class="pa-keys">S</span><span class="pa-keys">D</span><span class="pa-keys">F</span> for the holes.'}</p><p><b>Watch out for wooden decoys!</b> Bonking one costs a coin.</p>`,
    ][lv];
    G.mode = 'howto';
    showPanel(`${txt}<div class="pa-row"><button type="button" class="pa-btn big" data-go="start">Start!</button></div>`);
  }
  function startCountdown() {
    initLevel(G.scene); G.mode = 'count'; G.countT = 0; G.countN = 3; toast('3'); AU.sfx('beep');
    levelControls(); levelHud();
  }
  function levelControls() {
    const t = isTouch();
    if (G.scene === 1) controls(`<span class="pa-ctx"></span><button type="button" class="pa-btn big pa-arrow" data-hold="left" aria-label="Pull left">◀</button><button type="button" class="pa-btn big" data-tap="reel" style="min-width:150px">REEL</button><button type="button" class="pa-btn big pa-arrow" data-hold="right" aria-label="Pull right">▶</button>${t ? '' : '<span><span class="pa-keys">Space</span> reel · <span class="pa-keys">A</span><span class="pa-keys">D</span> pull</span>'}`);
    else controls(`<span>${t ? 'Tap the goblins! Skip the wooden decoys.' : 'Click the goblins, or <span class="pa-keys">Q</span><span class="pa-keys">W</span><span class="pa-keys">E</span><span class="pa-keys">R</span> <span class="pa-keys">A</span><span class="pa-keys">S</span><span class="pa-keys">D</span><span class="pa-keys">F</span>. Skip the wooden decoys!'}</span>`);
  }
  function levelHud() { setHud(`Level ${G.scene + 1} · ${SCENES[G.scene].name}`, fmt(G.total)); }
  function winLevel() {
    hideSays(); G.mode = 'won'; AU.sfx('win'); controls(''); toast(['', 'Ten eels!', 'Goblins bonked!'][G.scene], 1600);
    burst(G.pipX - G.cam, SCENES[G.scene].bg().ground - 30, 24, ['#ffe08a', '#f3c94a', '#3ee0a0']);
    setTimeout(() => {
      hideToast(); setScore('');
      const lines = [
        null,   // level 1 is the feast (feastEnd)
        [{ who: 'Elf', text: 'Ten already? You fish like a polar bear!' }].concat(G.opts.eelPrice ? [{ who: 'Pip', text: `Ten Stonescale Eels… about ${gold(G.opts.eelPrice * 10)} at today's Night Market prices!` }] : []),
        [{ who: 'Goblins', text: 'Ouch! Ow! Run away, run away!' }],
      ][G.scene];
      const n = G.scene + 1;
      talk(lines, () => transition(n < 3 ? [`Level ${n + 1}`, SCENES[n].name] : ['Almost there', 'The road home'], () => beginScene(n)));
    }, 1700);
  }
  function loseLevel() {
    hideSays(); G.mode = 'lost'; AU.sfx('lose'); controls('');
    const msg = ['', 'The elves caught 10 eels first!', 'The goblins ran off with your coins!'][G.scene];
    setTimeout(() => showPanel(`<h3>Oh no!</h3><p>${msg}</p><p style="color:#8a7d60">Your time keeps running: ${fmt(G.total)}</p><div class="pa-row"><button type="button" class="pa-btn big" data-go="retry">Try again</button><button type="button" class="pa-btn ghost" data-go="quit">Quit</button></div>`), 900);
  }
  // secret cutscene: all five coins found → the God Santa Investor descends with his greetings
  function startSanta() {
    G.mode = 'santa'; G.santa = { y: -110, ph: 'down', t: 0 }; controls(''); AU.sfx('choir'); hideSays();
  }
  function updateSanta(dt) {
    const s = G.santa; s.t += dt;
    if (Math.random() < dt * 30) G.parts.push({ x: 140 + Math.random() * 40, y: 20 + Math.random() * 110, vx: (Math.random() - 0.5) * 8, vy: -8, g: 0, life: 0.8, col: Math.random() < 0.5 ? '#ffe08a' : '#ffffff' });
    if (s.ph === 'down') { s.y = Math.min(104, s.y + dt * 80); if (s.y >= 104) { s.ph = 'talk'; AU.sfx('secret');
      talk([{ who: 'God Santa Investor', text: 'HO HO HO! Little fox, you found all five secret coins!' },
        { who: 'God Santa Investor', text: 'I am the God Santa Investor. From the clouds I have watched every trade on the Night Market.' },
        { who: 'God Santa Investor', text: 'Remember my three rules: buy when the herbs are cheap, sell when the raiders are hungry, and never panic-sell your eels!' },
        { who: 'God Santa Investor', text: 'Merry Christmas, Pip! May your bags be heavy and your auction cut be small!' },
        { who: 'Pip', text: 'Th-thank you, your Jolliness!' }], () => { s.ph = 'up'; G.blessed = true; AU.sfx('fanfare'); burst(G.pipX - G.cam, G.pipY - 24, 30, ['#ffe08a', '#ffffff', '#f3c94a']); }); } }
    else if (s.ph === 'up') { s.y -= dt * 110; if (s.y < -110) { s.ph = 'gone'; transition(['', 'Home sweet home'], startEnding); } }
  }
  function drawSanta() {
    const s = G.santa; if (!s || s.ph === 'gone') return;
    const beam = Math.min(1, s.t / 1.2);
    for (let k = 0; k < 4; k++) { cx.globalAlpha = 0.09 * beam; cx.fillStyle = '#ffe08a'; const a = 16 + k * 7, b = 30 + k * 13; cx.beginPath(); cx.moveTo(160 - a, 0); cx.lineTo(160 + a, 0); cx.lineTo(160 + b, 150); cx.lineTo(160 - b, 150); cx.fill(); } cx.globalAlpha = 1; glowAt(cx, 160, s.y - 50, 78, '#ffe08a', 0.5 * beam);
    spr(cx, buildSprites().santa, 160, Math.round(s.y + Math.sin(G.t * 2) * 2));
  }
  // ending cinematic: Pip at home with his family, his coins and a big pot of porridge (about 15 s, skippable)
  const END_CUES = [
    [0.2, () => toast('Pip opens the door…', 2200, true)],
    [2.6, () => { G.pour = 2.2; say('kit', 'Wow! Look at all the coins!', 204, 78, 2200); }],
    [5.0, () => say('fam', 'Welcome home, love. The rice porridge is ready!', 144, 66, 2600)],
    [5.6, () => { G.eating = true; }],
    [6.4, () => toast('…with every single coin.', 2600, true)],
    [8.0, () => say('pip', 'Best rice porridge in the whole forest!', 74, 70, 2400)],
    [9.6, () => toast('And the whole family shared a big pot of Christmas rice porridge.', 3000, true)],
    [10.8, () => say('kit', G.blessed ? 'Is that a coin from the God Santa Investor?!' : 'Can we go on an adventure next time?', 228, 82, 2400)],
    [13.0, () => toast('The End', 0)],
    [15.5, () => finishEnding()],
  ];
  function startEnding() {
    hideSays(); hideToast(); G.scene = 4; G.bg = buildDen(); G.cam = 0; G.mode = 'ending'; G.endT = 0; G.cue = 0; G.pile = 0; G.pour = 0; G.pourT = 0; G.eating = false; G.parts = []; G.fade = G.trans ? 0 : 1;
    setHud(); setScore(); AU.playSong('home');
    controls(`<button type="button" class="pa-btn" data-tap="skip">Skip ▶</button>`);
  }
  function finishEnding() { if (G.mode !== 'ending') return; hideSays(); controls(''); G.eating = true; G.pile = 24; G.pour = 0; G.endT = Math.max(G.endT, 16); G.fade = 0; setTimeout(hideToast, 550); finish(); }
  function updateEnding(dt) {
    G.endT += dt; G.fade = Math.max(0, Math.min(G.fade, 1 - G.endT / 1.2));
    while (G.cue < END_CUES.length && G.endT >= END_CUES[G.cue][0]) END_CUES[G.cue++][1]();
    if (G.pour > 0) {
      G.pour -= dt; G.pourT -= dt;
      if (G.pourT <= 0) { G.pourT = 0.09; const sp = buildSprites();
        G.parts.push({ x: 82, y: 100, vx: 14 + Math.random() * 10, vy: -40 - Math.random() * 10, g: 260, life: 0.6, sprite: sp.coin[Math.random() < 0.5 ? 0 : 1], onEnd: () => { G.pile = Math.min(24, G.pile + 1); AU.sfx('coin'); } }); }
    }
    if (Math.random() < dt * 6) G.parts.push({ x: 170 + Math.random() * 6, y: 112, vx: (Math.random() - 0.5) * 6, vy: -14, g: -4, life: 1.6, col: '#d9e2e8' });
  }
  function drawEnding() {
    const sp = buildSprites(), t = G.endT || 0, T = 128;   // table top
    // fire
    rect(29, 134, 32, 4, '#4a2f1c'); rect(33, 131, 24, 4, '#6b4a2a'); rect(33, 131, 24, 1, '#c8352e');
    [[13, 21, '#c8352e'], [10, 17, '#e0782c'], [7, 12, '#ffd36a'], [4, 6, '#ffffff']].forEach(([hw, hh, col], q) => {   // layered flames that lick upwards
      for (let x = -hw; x <= hw; x++) { const k = 1 - Math.abs(x) / (hw + 1), h = Math.round(hh * Math.pow(k, 0.7) * (0.72 + 0.28 * Math.sin(G.t * (9 + q) + x * 0.8) + 0.12 * Math.sin(G.t * 15 + x * 1.9))); if (h > 0) rect(45 + x, 134 - h, 1, h, col); } });
    glowAt(cx, 45, 122, 62, '#ff9a4a', 0.42 + Math.sin(G.t * 8) * 0.05 + Math.sin(G.t * 13) * 0.03);
    if (Math.random() < 0.12) G.parts.push({ x: 38 + Math.random() * 14, y: 116, vx: (Math.random() - 0.5) * 8, vy: -16, g: -6, life: 0.7, col: '#ffd36a' });
    // lantern, candles and the lights on the tree
    glowAt(cx, 160, 24, 40, '#ffd36a', 0.46); rect(153, 14, 14, 15, '#1a1410'); rect(155, 16, 10, 11, '#ffd36a'); rect(158, 19, 4, 6, '#ffffff'); rect(152, 13, 16, 2, '#9c6d16'); rect(153, 27, 14, 2, '#9c6d16');
    [[16, 34], [24, 36], [76, 34]].forEach(([x, y], i) => glowAt(cx, x, y, 10, '#ffd36a', 0.5 + Math.sin(G.t * 9 + i * 2) * 0.12));
    [[290, 93], [297, 101], [285, 108], [301, 113], [289, 121], [279, 131], [298, 129], [309, 134]].forEach(([x, y], i) => { const lit = Math.sin(G.t * 2.4 + i * 2.1) > -0.2; if (lit) glowAt(cx, x, y, 8, ['#ffd36a', '#f0918a', '#8fe0f0'][i % 3], 0.7); rect(x, y, 1, 1, lit ? '#ffffff' : '#9c6d16'); });
    glowAt(cx, 294, 82, 14, '#ffe08a', 0.5 + Math.sin(G.t * 3) * 0.15);
    for (let i = 0; i < 12; i++) { const a = (i * 0.618) % 1, y = 42 + (G.t * 9 + i * 13) % 36, x = 236 + a * 32; if (Math.hypot(x - 252, y - 60) < 18 && Math.abs(x - 252) > 2 && Math.abs(y - 60) > 2) rect(x, y, 1, 1, '#ffffff'); }   // snow outside the window
    // family behind the table
    const eat = (name, x, off) => { const f = sp.fam[name]; const up = G.eating && Math.floor(G.t * 3.2 + off) % 2 === 0; const cheer = !G.eating && f[2] && t > 2.6 && t < 5;
      spr(cx, cheer ? f[2] : up ? f[1] : f[0], x, T + 4 - (cheer ? Math.abs(Math.round(Math.sin(G.t * 12) * 3)) : 0)); };
    eat('papa', 116, 0); eat('mama', 144, 0.5); eat('kit1', 204, 0.25); eat('kit2', 228, 0.75);
    // table, pot, bowls
    shadow(161, T + 29, 190, 0.3); [72, 245].forEach(x => { rect(x - 1, T + 11, 7, 19, '#1a1410'); rect(x, T + 11, 5, 18, '#6b4a2a'); rect(x + 3, T + 11, 2, 18, '#4a2f1c'); });
    rect(65, T - 1, 192, 13, '#1a1410'); rect(66, T, 190, 5, '#8a5c34'); rect(66, T, 190, 1, '#c87a30'); rect(66, T + 5, 190, 6, '#6b4a2a'); rect(66, T + 10, 190, 1, '#4a2f1c');
    rect(100, T, 144, 6, '#c8352e'); for (let k = 0; k < 24; k++) { rect(101 + k * 6, T + 5, 4, 2, '#f6efe2'); rect(102 + k * 6, T + 2, 2, 1, '#f3c94a'); }   // the Christmas runner
    rect(160, T - 15, 26, 16, '#1a1410'); rect(161, T - 13, 24, 13, '#3a3f46'); rect(163, T - 13, 4, 12, '#6c7073'); rect(179, T - 13, 6, 13, '#2a2a2d'); rect(158, T - 15, 30, 3, '#1a1410'); rect(159, T - 14, 28, 1, '#6c7073'); rect(163, T - 17, 20, 3, '#e6d8b0'); rect(165, T - 18, 16, 1, '#f6efe2'); rect(170, T - 18, 5, 1, '#f3c94a');
    [116, 144, 204, 228].forEach(x => { spr(cx, sp.bowl, x - 6, T + 1); });
    // coin pile

    for (let i = 0; i < G.pile; i++) { const row = i < 9 ? 0 : i < 16 ? 1 : i < 21 ? 2 : 3, k = i - [0, 9, 16, 21][row], n = [9, 7, 5, 3][row];
      spr(cx, sp.coin[0], 92 - (n * 4) / 2 + k * 4 + 2, T + 1 - row * 3); }
    if (G.blessed && G.pile >= 24) { const gl = 0.5 + Math.sin(G.t * 5) * 0.3; cx.globalAlpha = gl * 0.45; rect(100, T - 24, 14, 14, '#ffe08a'); cx.globalAlpha = 1; spr(cx, sp.secret[Math.floor(G.t * 3) % 2], 107, T - 11); }
    // Pip: walks in from the left, pours, then eats
    let px0 = 80, ps = sp.pipIdle;
    if (t < 5) ps = idlePip(sp);
    if (t < 2.4) { px0 = -20 + Math.min(1, t / 2.2) * 100; ps = sp.pipWalk[Math.floor(G.t * 9) % 4]; }
    else if (G.pour > 0 || t < 5) ps = sp.pipPour;
    else if (G.eating) ps = Math.floor(G.t * 3.2 + 0.4) % 2 ? sp.pipEatHappy : sp.pipEat[0];
    shadow(px0, T + 12, 20); spr(cx, ps, Math.round(px0), T + 12);
  }
  function finish() {
    G.mode = 'done'; AU.sfx('fanfare'); controls(''); setScore('');
    const rows = [['Porridge Feast', G.splits[0]], ['Ice fishing', G.splits[1]], ['Goblin bonk', G.splits[2]]].filter(r => r[1] > 0).map(([n, ms]) => `<tr><td>${n}</td><td>${fmt(ms)}</td></tr>`).join('');
    setTimeout(() => showPanel(`<h2>You made it!</h2><p>Pip is home with every coin${G.found >= SECRETS_TOTAL ? ', and all five secret coins' : ''}!</p>${rows ? `<table>${rows}</table>` : ''}
      <div class="pa-row"><button type="button" class="pa-btn big" data-go="play">Play again</button><button type="button" class="pa-btn" data-go="feast">The feast</button><button type="button" class="pa-btn ghost" data-go="title">Title</button></div>`), 600);
  }
  function togglePause() {
    if (G.mode === 'title' || G.mode === 'done' || G.mode === 'ending' || G.mode === 'feasthowto' || G.mode === 'feastwon' || G.mode === 'feastlost' || G.trans) return;
    G.paused = !G.paused;
    if (G.paused) { AU.suspend(); if (G.mode === 'feast') feastSave(); showPanel(`<h3>Paused</h3><div class="pa-row"><button type="button" class="pa-btn big" data-go="resume">Resume</button><button type="button" class="pa-btn ghost" data-go="quit">Quit</button></div>`); }
    else { AU.resume(); hidePanel(); if (G.mode === 'howto') howTo(); else if (G.mode === 'lost') loseLevel(); }
  }

  // ------------------------------------------------------------------ dialogue
  function talk(lines, done) { if (G.trans) { G.trans.after = () => talk(lines, done); return; } G.talk = { lines, i: 0, ch: 0, done, prevMode: G.mode }; showLine(); }
  function showLine() {
    const T = G.talk, l = T.lines[T.i]; talkEl.hidden = false; talkEl.querySelector('b').textContent = l.who || '…';
    talkEl.querySelector('b').style.visibility = l.who ? 'visible' : 'hidden'; T.ch = 0; T.full = l.text; talkEl.querySelector('span').textContent = '';
  }
  function hideTalk() { talkEl.hidden = true; G.talk = null; }
  function advanceTalk() {
    const T = G.talk; if (!T || G.paused) return; AU.init();
    if (T.ch < T.full.length) { T.ch = T.full.length; talkEl.querySelector('span').textContent = T.full; return; }
    AU.sfx('click'); T.i++;
    if (T.i < T.lines.length) showLine(); else { const d = T.done; hideTalk(); if (d) d(); }
  }

  // ------------------------------------------------------------------ levels
  function initLevel(i) {
    const R = Math.random;
    if (i === 1) G.lvl = { pip: 0, elves: 0, target: 10, st: 'cast', t: 0, wait: 0, stam: 1, tension: 0, pull: 1, pullT: 1, grace: 0, fin: 0, diff: 0,
      elfNext: 9.6 + R() * 1.8, elfT: 0, elfCatch: 0, flying: [], chatT: 3 + R() * 2, chatCool: 0, said: {},
      misT: 8 + R() * 4, mis: null, stun: 0, duck: 0, lastDir: 0 };
    if (i === 2) G.lvl = { bonks: 0, target: 30, coins: 8, holes: HOLES.map((_, k) => ({ k, st: 'down', t: 0, up: 1.2, decoy: false })), spawnT: 0.7, swing: 0, flyCoins: [], mag: [200, 120] };
  }
  const HOLES = [[112, 112], [166, 112], [220, 112], [274, 112], [112, 150], [166, 150], [220, 150], [274, 150]];
  function press(what) {
    if (G.paused) return;
    if (what === 'skip') { finishEnding(); return; }
    if (G.talk && ['act', 'eat', 'reel', 'right', 'left', 'jump'].includes(what)) { advanceTalk(); return; }
    if (what === 'jump') { G.jumpBuf = 0.15; return; }
    if (G.mode === 'feast') { if (what === 'eat' || what === 'act') feastEat(); return; }
    if (G.mode !== 'play') return;
    const v = G.lvl;
    if (G.scene === 1) {
      const m = v.mis;
      if (what === 'duck' && m && m.k === 'snowball' && m.t > 0.25 && !v.stun) { v.duck = 0.8; AU.sfx('whiff'); return; }
      if (what === 'shoo' && m && m.k === 'thief' && !m.flee) { shooThief(); return; }
      if ((what === 'left' || what === 'right') && m && m.k === 'tangle' && m.tangled) {
        const d = what === 'left' ? -1 : 1; if (d !== m.last) { m.last = d; m.n++; AU.sfx('tick'); if (m.n >= 6) { m.tangled = false; v.mis = null; v.misT = 12 + Math.random() * 7; hideToast(); setCtx(''); pipSays('Untangled!'); } } return;
      }
      if (v.stun > 0) return;
      if (what === 'reel' || what === 'act') {
        if (v.st === 'bite') { v.st = 'fight'; v.stam = 1; v.tension = 0.15; v.pull = Math.random() < 0.5 ? -1 : 1; v.pullT = 1; v.grace = 0.3; AU.sfx('splash'); }
        else if (v.st === 'finish') { v.stam -= 0.05; AU.sfx('tick'); G.parts.push({ x: holeSx() + (Math.random() - 0.5) * 8, y: SCENES[1].bg().ground, vx: (Math.random() - 0.5) * 40, vy: -40, life: 0.4, col: '#bfe4f7' }); }
        else if (v.st === 'wait') pipSays('Patience…');
      }
    }
    if (G.scene === 2 && what.startsWith('hole')) bonk(+what.slice(4));
  }
  // elf banter on the ice (original lines)
  const BANTER = {
    idle: ['Ho ho! The eels love us!', 'Brr! Cold paws, fox?', 'Santa wants eels for Christmas dinner!', 'We practise every winter!',
      'Is that a fishing rod or a twig?', 'Shh! You will scare the eels!', 'Hot cocoa for the winners!', 'Our grandpa caught a whale here once.',
      'The ice is singing tonight!', 'Look, the northern lights are cheering for us!'],
    catch: ['Another one! That makes {n}!', 'Ho ho! {n} for the elves!', 'Splash! Eel number {n}!', 'Into the bucket you go! {n}!'],
    near: ['Just {left} more, lads!', 'Nearly there! {left} to go!', 'Warm up the cocoa, we are winning!'],
    pipcatch: ['Lucky fox!', "Hmph. Beginner's luck.", 'Not bad… for a fox!', 'Hey, that one was ours!', 'Show-off!'],
    escape: ['Hee hee! It got away!', 'Butterfingers!', 'Paws too slippery?', 'The eels are laughing at you!'],
    slow: ['Wake up, fox!', 'Snoozing on the ice?', 'It nibbled and left!'],
    behind: ['How is the fox so quick?!', 'Faster, faster! The fox is ahead!', 'Hmph. We let him win the first ones.'],
  };
  Object.assign(BANTER, {
    throw: ['Incoming!', 'Snowball fight!', 'Catch, fox!', 'Duck, duck… fox!'],
    bullseye: ['Bullseye!', 'Ho ho! Right on the nose!', 'Snow fox!'],
    missed: ['Aww, missed!', 'Quick paws, fox!', 'Hmph. Lucky dodge.'],
    thief: ['Shh… just borrowing an eel…', 'Tiptoe, tiptoe…'],
    stole: ['Thank you kindly!', 'One for the elves!', 'Finders keepers!'],
    shooed: ['Eep!', 'Run awaaay!', "I wasn't doing anything!"],
    tangle: ['Oops! Sorry, not sorry!', 'Wheee! Oh… was that your line?'],
  });
  const holeSx = () => 448 + EOFF(1) - G.cam;
  function setCtx(html) { const c = ctrl.querySelector('.pa-ctx'); if (!c) return; c.innerHTML = html; bindHolds(c); }
  function startMischief() {
    const v = G.lvl, R = Math.random, kinds = ['snowball', 'thief'];
    if (v.st === 'cast' || v.st === 'wait') kinds.push('tangle');
    const k = kinds[R() * kinds.length | 0], t = isTouch();
    if (k === 'snowball') { v.mis = { k, t: 0, hit: 1.5 }; elfBanter('throw', true); toast(t ? 'DUCK!' : 'DUCK! (S)', 0, true); setCtx('<button type="button" class="pa-btn big" data-tap="duck">Duck!</button>'); }
    if (k === 'thief') { v.mis = { k, t: 0, x: -12, flee: false }; elfBanter('thief', true, 30); toast(t ? 'An elf is after your eels! SHOO!' : 'Eel thief! SHOO! (W)', 0, true); setCtx('<button type="button" class="pa-btn big" data-tap="shoo">Shoo!</button>'); }
    if (k === 'tangle') { v.mis = { k, t: 0, n: 0, last: 0, tangled: false }; elfBanter('tangle', true); }
  }
  function shooThief() { const m = G.lvl.mis; m.flee = true; AU.sfx('whiff'); hideToast(); setCtx(''); elfBanter('shooed', true, m.x); }
  function updateMischief(dt) {
    const v = G.lvl, m = v.mis, gy = SCENES[1].bg().ground;
    v.duck = Math.max(0, v.duck - dt); if (v.stun > 0) v.stun -= dt;
    if (!m) { v.misT -= dt; if (v.misT <= 0 && v.t > 0) startMischief(); return; }
    m.t += dt;
    const end = () => { v.mis = null; v.misT = 12 + Math.random() * 7; hideToast(); setCtx(''); };
    if (m.k === 'snowball' && m.t >= m.hit) {
      if (v.duck > 0) { elfBanter('missed', true); for (let i = 0; i < 8; i++) G.parts.push({ x: 60, y: gy - 20, vx: (Math.random() - 0.5) * 60, vy: -40 * Math.random(), life: 0.5, col: '#ffffff' }); }
      else { v.stun = 1.4; AU.sfx('splat'); G.shake = 0.2; pipSays('Brr! Snow in my ears!'); elfBanter('bullseye', true); if (v.st === 'fight') v.tension = Math.min(0.95, v.tension + 0.25);
        for (let i = 0; i < 14; i++) G.parts.push({ x: 96, y: gy - 30, vx: (Math.random() - 0.5) * 90, vy: -60 * Math.random(), life: 0.6, col: '#ffffff' }); }
      end();
    }
    if (m.k === 'thief') {
      m.x += (m.flee ? -95 : 15) * dt;
      if (!m.flee && m.x >= 56) { if (v.pip > 0) { v.pip--; AU.sfx('steal'); elfBanter('stole', true, m.x); } m.flee = true; m.stole = true; hideToast(); setCtx(''); }
      if (m.flee && m.x < -20) end();
    }
    if (m.k === 'tangle') {
      if (!m.tangled && m.t > 0.9) { m.tangled = true; AU.sfx('snap'); toast(isTouch() ? 'Tangled! Tap ◀ ▶ ◀ ▶' : 'Tangled! Press ◀ ▶ ◀ ▶ (A D)', 0, true); if (v.st === 'bite') v.st = 'wait'; }
    }
  }
  function skater() {
    const m = G.lvl && G.lvl.mis, gy = SCENES[1].bg().ground;
    if (G.scene === 1 && m && m.k === 'tangle' && m.t < 1.4) { const x = GW + 20 - m.t * 260; return [Math.round(x), gy - 6, x > 96 ? 0.75 : 0.25]; }   // swoops through Pip's line
    const sk = (G.t * 0.35) % 1; return [Math.round(230 + 640 + Math.sin(sk * TAU) * 90 - G.cam), Math.round(gy - 16 + Math.cos(sk * TAU) * 3), sk];
  }
  const SKATE = ["Wheee! I'm having a blast!", 'Look, no paws!', 'Ho ho! Watch me spin!', 'Wheee! Best. Winter. Ever!', 'Race you to the shore!'];
  function skaterShout(first) {
    const line = first ? SKATE[0] : SKATE[Math.random() * SKATE.length | 0];
    say('skate', line, 0, 0, 2600, () => { const [x, y] = skater(); return [x, y - 28]; });
  }
  function elfBanter(kind, force, atX) {
    const v = G.lvl; if (!v || G.scene !== 1 || G.mode !== 'play') return;
    if (!force && v.chatCool > 0) return; v.chatCool = 2.2;
    const list = BANTER[kind] || BANTER.idle; let line = list[Math.random() * list.length | 0];
    if (v.said[kind] === line && list.length > 1) line = list[(list.indexOf(line) + 1) % list.length]; v.said[kind] = line;
    line = line.replace('{n}', v.elves).replace('{left}', v.target - v.elves);
    const which = Math.random() < 0.5, x = atX !== undefined ? atX + G.cam - (SCENES[1].len - GW) : which ? 262 : 222;
    say('elf', line, x + (SCENES[1].len - GW) - G.cam, SCENES[1].bg().ground - 32, 2600);
  }
  function pipSays(text) { say('pip', text, G.pipX - G.cam, SCENES[G.scene].bg().ground - 44, 1400); }
  function bonk(k) {
    const v = G.lvl, h = v.holes[k]; v.swing = 0.15; v.mag = [HOLES[k][0] + 10, HOLES[k][1] - 22];
    if ((h.st === 'rising' || h.st === 'up') && h.decoy) {   // bonked a wooden decoy: a sneaky goblin grabs a coin in the confusion
      h.st = 'hit'; h.t = 0; AU.sfx('thunk'); v.coins--; v.flyCoins.push({ k, t: 0 }); pipSays('A decoy! Ouch, my coin!');
      for (let i = 0; i < 5; i++) G.parts.push({ x: HOLES[k][0], y: HOLES[k][1] - 18, vx: (Math.random() - 0.5) * 70, vy: -30 - Math.random() * 40, life: 0.5, col: '#c87a30' });
      if (v.coins <= 0) endLevel(false);
    } else if (h.st === 'rising' || h.st === 'up') {
      h.st = 'hit'; h.t = 0; v.bonks++; AU.sfx('bonk'); G.shake = 0.12;
      for (let i = 0; i < 6; i++) G.parts.push({ x: HOLES[k][0], y: HOLES[k][1] - 22, vx: (Math.random() - 0.5) * 80, vy: -30 - Math.random() * 50, life: 0.5, col: ['#ffe14a', '#ffffff'][i % 2] });
      if (v.bonks >= v.target) endLevel(true);
    } else AU.sfx('whiff');
  }
  function endLevel(won) {
    G.splits[G.scene] += G.attemptMs; G.attemptMs = 0;
    if (won) winLevel(); else loseLevel();
  }
  function updateLevel(dt) {
    const v = G.lvl, R = Math.random;
    G.total += dt * 1000; G.attemptMs += dt * 1000;
    if (G.scene === 1) {
      v.t += dt;
      if (!v.mis) v.elfT += dt;   // the elves stop fishing while they make mischief
      if (v.elfT >= v.elfNext) { v.elfT = 0; v.elfNext = 9.6 + R() * 1.8; v.elves++; v.elfCatch = 0.9; AU.sfx('elf');
        elfBanter(v.elves >= v.target - 2 && v.elves < v.target ? 'near' : 'catch', true); }
      v.elfCatch = Math.max(0, v.elfCatch - dt);
      v.chatCool -= dt; v.chatT -= dt; if (v.chatT <= 0 && !v.mis) { v.chatT = 6 + R() * 4; elfBanter(v.pip > v.elves + 1 ? 'behind' : 'idle'); }
      updateMischief(dt);
      const tangled = v.mis && v.mis.k === 'tangle' && v.mis.tangled;
      if (v.st === 'cast') { if (v.t > 0.4) { v.st = 'wait'; v.t = 0; v.wait = 0.9 + R() * 1.4; AU.sfx('splash'); } }
      else if (v.st === 'wait') { if (tangled) v.t = Math.min(v.t, v.wait - 0.2); if (v.t > v.wait) { v.st = 'bite'; v.t = 0; AU.sfx('bite'); } }
      else if (v.st === 'bite') { if (v.t > 1.0) { v.st = 'cast'; v.t = 0; pipSays('Too slow! Recasting…'); elfBanter('slow'); } }
      else if (v.st === 'fight') {
        const pd = v.stun > 0 ? 0 : (G.keys.right ? 1 : 0) - (G.keys.left ? 1 : 0); v.lastDir = pd;
        v.pullT -= dt; if (v.pullT <= 0) { v.pull = R() < 0.75 ? -v.pull : v.pull; v.pullT = Math.max(0.5, 1.15 - v.diff * 0.05) + R() * 0.5; v.grace = 0.22; AU.sfx('tick'); }
        if (v.grace > 0) v.grace -= dt;
        if (pd === v.pull) { v.stam -= 0.21 * dt; v.tension = Math.max(0, v.tension - 0.5 * dt); }
        else if (pd === 0) { v.tension += 0.2 * dt; v.stam = Math.min(1, v.stam + 0.02 * dt); }
        else if (v.grace <= 0) { v.tension += 0.75 * dt; v.stam = Math.min(1, v.stam + 0.05 * dt); }
        if (v.tension >= 1) { v.st = 'cast'; v.t = 0; v.tension = 0; AU.sfx('snap'); pipSays('SNAP! The line broke!'); setTimeout(() => elfBanter('escape'), 600); }
        else if (v.stam <= 0.28) { v.st = 'finish'; v.fin = 0; AU.sfx('bite'); }
        if (R() < dt * 4) G.parts.push({ x: holeSx() + v.pull * 6, y: SCENES[1].bg().ground + 2, vx: v.pull * 30, vy: -30, life: 0.35, col: '#bfe4f7' });
      }
      else if (v.st === 'finish') {
        v.fin += dt; v.stam = Math.min(0.6, v.stam + 0.07 * dt);
        if (v.stam <= 0) { v.pip++; v.st = 'cast'; v.t = 0; v.diff++; AU.sfx('catch'); v.flying.push({ t: 0 });
          pipSays(v.pip >= v.target ? 'Ten!' : v.pip === 1 ? 'Got one!' : `That's ${v.pip}!`); if (v.pip >= v.target) endLevel(true); else if (R() < 0.6) setTimeout(() => elfBanter('pipcatch'), 700); }
        else if (v.fin > 5) { v.st = 'cast'; v.t = 0; AU.sfx('escape'); pipSays('It dove back down!'); setTimeout(() => elfBanter('escape'), 600); }
      }
      v.flying.forEach(f => { f.t += dt; }); v.flying = v.flying.filter(f => f.t < 0.7);
      setScore(`PIP <span style="color:#3ee0a0">${v.pip}</span>/10 &nbsp; ELVES <span style="color:#f0918a">${v.elves}</span>/10`);
      if (v.elves >= v.target && G.mode === 'play') endLevel(false);
    }
    if (G.scene === 2) {
      const prog = v.bonks / v.target;
      v.swing = Math.max(0, v.swing - dt);
      v.spawnT -= dt;
      const active = v.holes.filter(h => h.st !== 'down').length, maxUp = prog < 0.25 ? 2 : prog < 0.6 ? 3 : 4;
      if (v.spawnT <= 0 && active < maxUp) {
        const free = v.holes.filter(h => h.st === 'down');
        if (free.length) {
          const h = free[R() * free.length | 0]; h.st = 'rising'; h.t = 0;
          h.decoy = v.bonks >= 3 && R() < 0.22 + prog * 0.12; h.up = h.decoy ? 1.5 : 1.2 - prog * 0.42; AU.sfx(h.decoy ? 'creak' : 'pop');
        }
        v.spawnT = 0.8 - prog * 0.35 + R() * 0.22;
      }
      v.holes.forEach(h => {
        h.t += dt;
        if (h.st === 'rising' && h.t > 0.15) { h.st = 'up'; h.t = 0; }
        else if (h.st === 'up' && h.t > h.up && h.decoy) { h.st = 'falling'; h.t = 0; }
        else if (h.st === 'up' && h.t > h.up) { h.st = 'grab'; h.t = 0; v.coins--; AU.sfx('steal'); v.flyCoins.push({ k: h.k, t: 0 }); if (v.coins <= 0) endLevel(false); }
        else if (h.st === 'grab' && h.t > 0.45) { h.st = 'falling'; h.t = 0; }
        else if (h.st === 'hit' && h.t > 0.35) { h.st = 'falling'; h.t = 0; }
        else if (h.st === 'falling' && h.t > 0.15) { h.st = 'down'; h.t = 0; }
      });
      v.flyCoins.forEach(f => { f.t += dt; }); v.flyCoins = v.flyCoins.filter(f => f.t < 0.5);
      setScore(`BONKED <span style="color:#3ee0a0">${v.bonks}</span>/30 &nbsp; COINS <span style="color:#ffe08a">${Math.max(0, v.coins)}</span>/8`);
    }
    levelHud();
  }

  // ------------------------------------------------------------------ Troll's Porridge Feast (v2.4): an idle/clicker race to a billion spoonfuls
  // Pip and the troll each eat toward 1 000 000 000. Porridge eaten is also porridge to spend; spending never sets you back.
  // Each helper costs FEAST_GROW× more than the one before it. Two ×2 upgrades per helper (at 5 and 15 owned).
  // The troll is a fixed, deterministic buyer (0.5 s steps), tuned to reach a billion in about 30 minutes of play
  // (a simulated sharp player finishes in ~20, a typical one in ~28, a lazy one in ~35 and loses). The difference is the arena
  // events: the troll's tricks (thieves, grabbing the bowl, lutefisk) cost you unless you click them away, and bonuses help.
  const FEAST_GOAL = 1e9, FEAST_GROW = 1.15, FEAST_UPS = [[5, 20], [15, 120]], FEAST_KEY = 'pip-feast-save', FEAST_V = 2, TROLL_SELF = 2 * 1.43, CLICKS_PER_S = 15;
  const CLICK_SHARE = 0.02;   // every spoonful you eat by hand also eats 2% of what your helpers make per second
  // Pip's helpers, cheapest first. Rates come from a payback ladder (cost / rate grows from 10 s to about 220 s up the tiers),
  // checked in a simulation of the same greedy buying the troll does.
  const HELPERS = [
    { name: 'Helpful Spoon', cost: 10, rate: 1, ups: ['Deeper Spoons', 'Silver Spoons'], d: 'A wooden spoon that feeds Pip all by itself. Its upgrades make your own spoon twice as big too.' },
    { name: 'Small elf', cost: 100, rate: 3, ups: ['Elf Mittens', 'Candy-Cane Spoons'], d: 'Borrowed from the ice lake. Eats tiny bites, very often.' },
    { name: 'Lunch Warrior', cost: 1000, rate: 16, ups: ['Battle Bibs', 'Second Breakfast'], d: 'Has never lost a lunch.' },
    { name: 'Cantina Champion', cost: 9000, rate: 120, ups: ['Belt of Gravy', 'Happy Hour'], d: 'Undefeated at every tavern table in Fjordland.' },
    { name: 'Brunost Baron', cost: 70000, rate: 720, ups: ['Cheese Slicer of Destiny', 'Golden Brunost'], d: 'Owns half the brown cheese in the north, and a slicer for every occasion.' },
    { name: 'Destined Cuisine', cost: 500000, rate: 4200, ups: ['Prophecy Recipes', 'Fated Seasoning'], d: 'A pot of porridge that was always meant to be eaten.' },
    { name: 'Waffle Wizard', cost: 3e6, rate: 20500, ups: ['Heart-Shaped Irons', 'Sour Cream Sorcery'], d: 'Conjures heart-shaped waffles and very, very much porridge.' },
    { name: 'Fjordland Production Facility', short: 'Fjordland Facility', cost: 1.5e7, rate: 85000, ups: ['Night Shift', 'Fjord Conveyor'], d: 'Porridge by the barrel, straight from the fjord.' },
    { name: 'Bestemor Brigade', cost: 4.5e7, rate: 215000, ups: ['“You Look Thin”', 'Knitted Bibs'], d: 'A squad of grandmothers who will not stop until everyone has had seconds.' },
    { name: 'Umami Excavator', cost: 9e7, rate: 385000, ups: ['Miso Buckets', 'Truffle Teeth'], d: 'Digs up deep seams of rice porridge. Somehow it tastes of mushrooms.' },
    { name: 'Xtreme Cinnamon Shaker', cost: 1.4e8, rate: 560000, ups: ['Turbo Shake', 'MAXIMUM CINNAMON'], d: 'Shakes so hard that porridge rains from the sky. With cinnamon. XTREME.' },
    { name: 'God Santa', cost: 2e8, rate: 760000, ups: ['Holy Ladle', 'Christmas Miracle'], d: 'The God Santa Investor himself joins the feast. Porridge compounds!' },
  ];
  // FEAST_SPEED: every helper (both sides) eats this much faster than its listed rate, so the whole race runs ~30% quicker
  // (user, 2026-12-16); EV_SPEED makes events and the golden bowl come round as often in the shorter race.
  const FEAST_SPEED = 1.43, EV_SPEED = 0.7;
  HELPERS.forEach(h => { h.rate *= FEAST_SPEED; });
  const H = { spoon: 0, elf: 1, lunch: 2, cantina: 3, baron: 4, cuisine: 5, wizard: 6, facility: 7, bestemor: 8, excavator: 9, shaker: 10, santa: 11 };
  // The troll's helpers cost 20% more than Pip's of the same rank but eat 1.4× as fast (T_RATE); he has no answer to God Santa.
  const T_RATE = 1.4;
  const TROLL_HELPERS = [
    { name: 'Devil', many: 'Devils', ups: ['Pitchfork Spoons', 'Hot Porridge'] },
    { name: 'Keto-Enjoyer', many: 'Keto-Enjoyers', ups: ['Cheat Day', 'Butter in Everything'] },
    { name: 'Komle-Hater', many: 'Komle-Haters', ups: ['Hate-Eating', 'Spite Spoons'] },
    { name: 'Porridge Denier', many: 'Porridge Deniers', ups: ["It's Just Wet Rice", 'Denial Is a River'] },
    { name: 'Smoothie Snob', many: 'Smoothie Snobs', ups: ['Kale Boost', 'Ironic Rice Smoothies'] },
    { name: 'Poke-Bowl Demon', many: 'Poke-Bowl Demons', ups: ['Extra Rice', 'Secret Sauce'] },
    { name: 'Avocado Toaster', many: 'Avocado Toasters', ups: ['Smashed Harder', 'Sourdough Starter'] },
    { name: 'Juice Cleanser', many: 'Juice Cleansers', ups: ['Day Three Hunger', 'Detox Retox'] },
    { name: 'Gluten Ghost', many: 'Gluten Ghosts', ups: ['Haunted Rice', 'Phantom Appetite'] },
    { name: 'Oat-Milk Overlord', many: 'Oat-Milk Overlords', ups: ['Barista Edition', 'Oat Empire'] },
    { name: 'Lutefisk Kraken', many: 'Lutefisk Krakens', ups: ['Lye Tentacles', 'Fjord-Deep Hunger'] },
  ].map((d, i) => Object.assign(d, { cost: Math.round(HELPERS[i].cost * 1.2), rate: HELPERS[i].rate * T_RATE }));
  const T = { devil: 0, keto: 1, komle: 2, denier: 3, smoothie: 4, poke: 5, avocado: 6, juice: 7, ghost: 8, oatmilk: 9, kraken: 10 };
  const TROLL_TAUNTS = ['HOHO! My Devils never stop chewing!', 'Keto? On Christmas Eve? Pass the rice porridge!', 'A BILLION spoonfuls, little fox. A BILLION!',
    'My Komle-Haters hate everything. Except porridge.', '“Porridge is not real,” say my Deniers. Then they eat it.', 'Burp. Pardon me.', 'Your spoons look tired, fox.',
    'Poke bowls are just porridge for show-offs!', 'More cinnamon! More sugar! More butter! MORE!', 'I have eaten porridge since the Ice Age.', 'Smoothies? Porridge you drink with a straw!',
    'My Juice Cleansers have not eaten in three days. Watch them go!', 'Avocado toast is just green porridge on bread.', 'Rice is gluten-free? My Gluten Ghosts are haunting it anyway!',
    'Rice porridge with OAT milk! My Overlords insist!', 'Leftovers become rice cream. Not for you, fox!', 'Stone bowls keep porridge cold. I LIKE it cold.', 'Here, fox! Catch some lutefisk! HOHO!'];
  const TROLL_BEHIND = ['Hmph. Lucky spoon.', 'Eat SLOWER, little fox!', 'My Devils are just warming up!', 'Grr… where did you get all those helpers?', 'Release the lutefisk!'];
  const TROLL_AHEAD = ['You will never catch me now!', 'Hohoho! Is that all?', 'My bowl is so FULL!'];
  const PIP_LINES = ['Nom nom nom…', 'One more spoonful…', 'I can do this!', 'Mama’s rice porridge is better.', 'Is there an almond in here somewhere?', 'Merry Christmas, troll!', 'Compound interest, but rice porridge!', 'Our bowl is filling up!', 'Enough for the whole village!'];
  const MILES = [1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 2.5e8, 5e8, 7.5e8, 9e8];
  const nf = n => Math.floor(n).toLocaleString('en-US');
  const big = (n, d, s) => { const v = n / d; return (v >= 100 ? v.toFixed(0) : (v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, '')) + s; };
  const nk = n => n >= 1e9 ? big(n, 1e9, 'B') : n >= 1e6 ? big(n, 1e6, 'M') : n >= 1e4 ? big(n, 1e3, 'k') : nf(n);
  const nr = r => r < 10 ? (Math.round(r * 10) / 10).toString() : nk(r);
  const newSide = n => ({ eaten: 0, wallet: 0, own: Array(n).fill(0), ups: Array.from({ length: n }, () => [false, false]) });
  const fMult = (s, i) => (s.ups[i][0] ? 2 : 1) * (s.ups[i][1] ? 2 : 1);
  const fRate = (s, D) => D.reduce((r, d, i) => r + s.own[i] * d.rate * fMult(s, i), 0);
  const hCost = (d, n) => Math.ceil(d.cost * Math.pow(FEAST_GROW, n));
  const uCost = (d, j) => d.cost * FEAST_UPS[j][1];
  const clickPow = (s, boost) => Math.max(1, Math.round(fMult(s, 0) * (1 + CLICK_SHARE * fRate(s, HELPERS)) * (boost || 1)));
  function trollStep(F) {   // one 0.5 s step of the troll: eat, then buy whatever pays back soonest, as many as he can afford
    const s = F.tr, D = TROLL_HELPERS, r = fRate(s, D) * trMult(F), cur = r + TROLL_SELF, gain = cur * 0.5;
    s.eaten += gain; s.wallet += gain;
    let ev = null;
    for (let n = 0; n < 8; n++) {
      let best = null;
      D.forEach((d, i) => { const c = hCost(d, s.own[i]), sc = c / (d.rate * fMult(s, i)) + Math.max(0, c - s.wallet) / cur; if (!best || sc < best.sc) best = { sc, c, i }; });
      D.forEach((d, i) => FEAST_UPS.forEach(([need], j) => { if (s.own[i] >= need && !s.ups[i][j]) { const c = uCost(d, j), sc = c / Math.max(1e-9, s.own[i] * d.rate * fMult(s, i)) + Math.max(0, c - s.wallet) / cur; if (sc < best.sc) best = { sc, c, i, j }; } }));
      if (s.wallet < best.c) break;
      s.wallet -= best.c;
      if (best.j === undefined) { s.own[best.i]++; if (!ev || s.own[best.i] === 1) ev = { i: best.i, first: s.own[best.i] === 1 }; }
      else { s.ups[best.i][best.j] = true; ev = { i: best.i, j: best.j }; }
    }
    return ev;
  }
  function feastLoad() {
    try { const o = JSON.parse(load(FEAST_KEY, '') || 'null'); if (o && o.v === FEAST_V && o.me && o.tr && o.me.own.length === HELPERS.length && o.tr.own.length === TROLL_HELPERS.length) return o; } catch (e) { /* ignore */ }
    return null;
  }
  function feastSave() {
    const F = G.feast; if (!F || F.over) return;
    save(FEAST_KEY, JSON.stringify({ v: FEAST_V, me: F.me, tr: F.tr, acc: F.acc, ms: Math.round(F.ms), clicks: F.clicks, santa: F.santaSeen, mile: F.mile, tmile: F.tmile }));
  }
  function feastClear() { try { localStorage.removeItem(FEAST_KEY); } catch (e) { /* private mode */ } }
  function feastNew(from) {
    return { from, me: newSide(HELPERS.length), tr: newSide(TROLL_HELPERS.length), acc: 0, ms: 0, clicks: 0, santaSeen: false, mile: 0, tmile: 0,
      eatAnim: 0, trollT: 0, trollFrame: 0, goldNext: (50 + Math.random() * 30) * EV_SPEED, gold: null, frenzy: 0, news: [], flings: [], ev: null, evNext: 24 * EV_SPEED, butter: 0, auroraT: 0, stinkT: 0, trollRush: 0, trollStink: 0, trollPig: 0, tip: null, tipNext: 20, rushCool: 60, chatT: 14, saveT: 5, shopT: 0, taps: [], cameo: null, over: false };
  }
  function feastFrom(o, from) { const F = feastNew(from); Object.assign(F, { me: o.me, tr: o.tr, acc: o.acc || 0, ms: o.ms || 0, clicks: o.clicks || 0, santaSeen: !!o.santa, mile: o.mile || 0, tmile: o.tmile || 0 }); return F; }
  const pct = x => Math.min(100, Math.floor(x / FEAST_GOAL * 100));

  // the forest clearing, framed on the troll's table
  function feastScene() {
    hideSays(); hideTalk(); G.scene = 0; G.bg = SCENES[0].bg(); G.cam = SCENES[0].len - GW; G.pipX = SCENES[0].stop; G.pipY = G.bg.ground; G.face = 1; G.lvl = null; G.parts = [];
    AU.playSong('forest');
  }
  function feastMenu() {   // from the title screen
    G.total = 0; G.splits = [0, 0, 0]; G.found = 0; G.got = {}; G.blessed = false; G.practice = false;
    transition(['', "Troll's Porridge Feast"], () => { feastScene(); setArena(true); feastHowto('menu'); });
  }
  function feastHowto(from) {
    G.mode = 'feasthowto'; G.feastFrom = from; controls(''); setScore(''); setHud("Troll's Porridge Feast", '');
    const sv = feastLoad(), t = isTouch();
    G.feast = sv ? feastFrom(sv, from) : null;
    const k = t ? 'Tap <b>EAT</b>' : 'Click <b>EAT</b> or press <span class="pa-keys">X</span> / <span class="pa-keys">Space</span>';
    showPanel(`<h3>Troll's Porridge Feast</h3><p>Eat <b style="color:#ffe08a">1,000,000,000</b> spoonfuls of Christmas rice porridge before the troll does.</p>
      <p style="font-size:.9em">${k} to eat. Spend porridge on helpers who eat for you${t ? '' : ' (keys <span class="pa-keys">1</span>–<span class="pa-keys">=</span>)'}. Each one costs more than the last, and spending never sets you back. Now and then Pip tips the buy that pays for itself soonest: buy <b style="color:#3ee0a0">Pip’s pick</b> while it glows for a bonus. ${t ? 'Tap' : 'Click'} the things that happen in the arena, and stop the troll’s tricks!</p>
      <p style="font-size:.85em;color:#8a7d60">The troll has helpers too. The feast saves itself and pauses when you leave.</p>
      <div class="pa-foot"><div class="pa-row">${sv ? `<button type="button" class="pa-btn big" data-go="feast-resume">Resume · ${pct(sv.me.eaten)}% · ${fmt(sv.ms || 0)}</button><button type="button" class="pa-btn ghost" data-go="feast-new">Start over</button>` : '<button type="button" class="pa-btn big" data-go="feast-new">Start the feast!</button>'}</div>
      <div class="pa-row"><button type="button" class="pa-btn small" data-go="feast-board">Feast board</button>${from === 'menu' ? '<button type="button" class="pa-btn small ghost" data-go="title">Title</button>' : ''}</div></div>`);
  }
  function feastStart(resume) {
    hidePanel();
    const sv = resume && feastLoad();
    G.feast = sv ? feastFrom(sv, G.feastFrom) : feastNew(G.feastFrom);
    if (!sv) { feastClear(); feastSave(); }
    G.mode = 'feast'; setFeastLayout(true); buildShop(); AU.sfx('go'); toast(sv ? 'Welcome back!' : 'EAT!', 900);
    if (!sv) setTimeout(() => { if (G.mode === 'feast') say('troll', 'A BILLION spoonfuls! Devils, to me!', 560, 122, 2600); }, 600);
  }
  function setFeastLayout(on) { if (!root) return; root.classList.toggle('pa-feast', !!on); if (!on) { ctrl.style.cssText = ''; } layout(); }

  // the shop (built once per feast, refreshed a few times a second)
  let shopRefs = null;
  function iconUrl(sp) { if (!sp._url) sp._url = sp.img.toDataURL(); return sp._url; }
  function buildShop() {
    const fs = buildSprites().feast, t = isTouch();
    controls(`<div class="pa-shop">
      <div class="pa-shop-top"><button type="button" class="pa-btn big pa-eat" data-tap="eat">EAT!</button>
        <div class="pa-wallet"><small>Porridge to spend</small><b></b><small class="r"></small></div></div>
      <div class="pa-ups" hidden></div>
      <h4>Your helpers${t ? '' : ' <span>(keys 1–9, 0, -, =)</span>'}</h4>
      <div class="pa-list">${HELPERS.map((h, i) => `<button type="button" class="pa-buy" data-buy="${i}" title="${esc(h.d)}"><img alt="" src="${iconUrl(fs.me[i][0])}"><span class="nm">${esc(h.short || h.name)}</span><span class="ow"></span><span class="ct"></span></button>`).join('')}</div>
      <h4 class="rv">The troll's team</h4><div class="pa-rival"></div></div>`);
    const q = s => ctrl.querySelector(s);
    shopRefs = { wallet: q('.pa-wallet b'), rate: q('.pa-wallet .r'), ups: q('.pa-ups'), upKey: '', rival: q('.pa-rival'), rivalKey: '', buys: [...ctrl.querySelectorAll('.pa-buy')] };
    refreshShop();
  }
  function refreshShop() {
    const F = G.feast; if (!F || !shopRefs || !shopRefs.buys[0].isConnected) return;
    const me = F.me, R = shopRefs, r = fRate(me, HELPERS) * meMult(F);
    R.wallet.textContent = (me.wallet >= 1e7 ? nk(me.wallet) : nf(me.wallet)) + ' 🥣';
    R.rate.textContent = `+${nr(r)}/s · spoon ${nk(clickPow(me, F.butter > 0 ? BUTTER_X : 1))} per bite${F.frenzy > 0 ? ' · FRENZY ×3' : ''}${F.auroraT > 0 ? ' · AURORA ×2' : ''}${F.stinkT > 0 ? ' · STINK ×½' : ''}${F.butter > 0 ? ' · BUTTER' : ''}`;
    const pick = { k: F.tip ? F.tip.k : '' };   // Pip's pick glows only while Pip's tip is on (see pipTip)
    let shown = 0;
    HELPERS.forEach((h, i) => {
      const b = R.buys[i], c = hCost(h, me.own[i]), seen = me.own[i] > 0 || me.eaten >= h.cost * 0.4 || i === 0, prevSeen = i === 0 || me.own[i - 1] > 0 || me.eaten >= HELPERS[i - 1].cost * 0.4;
      const vis = seen || (prevSeen && shown < i + 1);
      b.hidden = !vis; if (!vis) return; shown = i + 1;
      b.classList.toggle('lock', !seen); b.classList.toggle('no', seen && me.wallet < c);
      b.classList.toggle('best', pick.k === 'b' + i);
      const nm = seen ? (h.short || h.name) : '???', ct = `${nk(c)} 🥣 · +${nr(h.rate * fMult(me, i))}/s`, ow = me.own[i] ? String(me.own[i]) : '';
      if (b._nm !== nm) { b._nm = nm; b.querySelector('.nm').textContent = nm; b.querySelector('img').style.visibility = seen ? 'visible' : 'hidden'; }
      if (b._ct !== ct) { b._ct = ct; b.querySelector('.ct').textContent = ct; }
      if (b._ow !== ow) { b._ow = ow; b.querySelector('.ow').textContent = ow; }
    });
    let avail = []; HELPERS.forEach((h, i) => FEAST_UPS.forEach(([need], j) => { if (me.own[i] >= need && !me.ups[i][j]) avail.push([i, j]); }));
    avail = avail.sort((a, b) => uCost(HELPERS[a[0]], a[1]) - uCost(HELPERS[b[0]], b[1])).slice(0, 4);   // the four cheapest, so the list stays short
    const key = avail.map(a => a.join(':')).join(',') + '|' + pick.k;
    if (key !== R.upKey) {
      R.upKey = key; R.ups.hidden = !avail.length;
      R.ups.innerHTML = avail.length ? '<h4>Upgrades</h4>' + avail.map(([i, j]) => `<button type="button" class="pa-up${pick.k === 'u' + i + ':' + j ? ' best' : ''}" data-up="${i}:${j}" title="${esc(HELPERS[i].name)} eat twice as fast${i === 0 ? ', and so does your own spoon' : ''}"><b>${esc(HELPERS[i].ups[j])}</b><span>${esc(HELPERS[i].short || HELPERS[i].name)} ×2 · ${nk(uCost(HELPERS[i], j))} 🥣</span></button>`).join('') : '';
    }
    R.ups.querySelectorAll('.pa-up').forEach(b => { const [i, j] = b.dataset.up.split(':').map(Number); b.classList.toggle('no', me.wallet < uCost(HELPERS[i], j)); });
    const tr = F.tr, rk = tr.own.join(',') + tr.ups.map(u => u.join('')).join('');
    if (rk !== R.rivalKey) {
      R.rivalKey = rk; const fs = buildSprites().feast;
      R.rival.innerHTML = tr.own.some(n => n) ? TROLL_HELPERS.map((d, i) => tr.own[i] ? `<span><img alt="" src="${iconUrl(fs.tr[i][0])}">${tr.own[i]} ${esc(tr.own[i] === 1 ? d.name : d.many)}${fMult(tr, i) > 1 ? ` <i>×${fMult(tr, i)}</i>` : ''}</span>` : '').join('') : '<span>Just the troll, for now.</span>';
    }
  }
  function feastBuy(i) {
    const F = G.feast; if (!F || G.mode !== 'feast' || G.paused || G.talk || !HELPERS[i]) return;
    const me = F.me, h = HELPERS[i], c = hCost(h, me.own[i]);
    if ((me.own[i] === 0 && me.eaten < h.cost * 0.4 && i) || me.wallet < c) { AU.sfx('creak'); return; }
    me.wallet -= c; me.own[i]++; AU.sfx('coin');
    F.news.push({ text: '+1 ' + (h.short || h.name), x: 20 + Math.random() * 90, y: 150, t: 0, col: '#3ee0a0' });
    if (i === H.santa && !F.santaSeen) santaCameo();
    else if (me.own[i] === 1 && i) say('pip', [`A ${h.name}! Welcome to the team!`, 'More helpers, more porridge!', 'Dig in, friend!'][i % 3], 200, 276, 1800);
    tipBought(F, 'b' + i); refreshShop(); feastSave();
  }
  // Pip's tip (a timed event, every ~40-60 s): Pip names the buy that pays for itself soonest, counting the wait until you can
  // afford it. It glows in the shop for TIP_SECS; buy it in time for a small bonus.
  const TIP_SECS = 15;
  function bestPick(F) {
    const me = F.me, cur = Math.max(1, fRate(me, HELPERS) * meMult(F)), score = (c, gain) => c / Math.max(1e-9, gain) + Math.max(0, c - me.wallet) / cur;
    let pick = null;
    HELPERS.forEach((h, i) => { if (i && me.own[i] === 0 && me.eaten < h.cost * 0.4) return; const sc = score(hCost(h, me.own[i]), h.rate * fMult(me, i)); if (!pick || sc < pick.sc) pick = { sc, k: 'b' + i, name: h.short || h.name }; });
    HELPERS.forEach((h, i) => FEAST_UPS.forEach(([need], j) => { if (me.own[i] >= need && !me.ups[i][j]) { const sc = score(uCost(h, j), me.own[i] * h.rate * fMult(me, i)); if (sc < pick.sc) pick = { sc, k: 'u' + i + ':' + j, name: h.ups[j] }; } }));
    return pick;
  }
  function pipTip(F) {
    const p = bestPick(F); F.tip = { k: p.k, t: TIP_SECS };
    say('pip', [`Psst! ${p.name} pays for itself soonest. Grab it while it glows!`, `My pick: ${p.name}. Best value right now!`, `Tip: ${p.name}. Buy it while it glows for a bonus!`][Math.random() * 3 | 0], 200, 276, 2600);
    AU.sfx('elf'); refreshShop();
  }
  function tipBought(F, k) { if (F.tip && F.tip.k === k) { F.tip = null; lump(F, 15, 'Smart buy! Pip’s bonus:'); } }
  function feastBuyUp(i, j) {
    const F = G.feast; if (!F || G.mode !== 'feast' || G.paused || G.talk) return;
    const me = F.me, c = uCost(HELPERS[i], j);
    if (me.own[i] < FEAST_UPS[j][0] || me.ups[i][j] || me.wallet < c) { AU.sfx('creak'); return; }
    me.wallet -= c; me.ups[i][j] = true; AU.sfx('secret'); toast(HELPERS[i].ups[j] + '!', 1400, true);
    tipBought(F, 'u' + i + ':' + j); refreshShop(); feastSave();
  }
  function feastEat() {
    const F = G.feast, now = performance.now();
    F.taps = F.taps.filter(x => now - x < 1000); if (F.taps.length >= CLICKS_PER_S) return; F.taps.push(now);
    const n = clickPow(F.me, F.butter > 0 ? BUTTER_X : 1); F.me.eaten += n; F.me.wallet += n; F.clicks++; F.eatAnim = 0.12; AU.sfx('nom');
    if (F.flings.length < 12) F.flings.push({ side: 'me', t: 0, T: 0.45 });
  }
  function grabGold() {
    const F = G.feast, g = F.gold; if (!g) return; F.gold = null; F.goldNext = (85 + Math.random() * 60) * EV_SPEED;
    const r = fRate(F.me, HELPERS);
    if (Math.random() < 0.55 || r < 3) lump(F, 30, 'Lucky lump!');
    else { F.frenzy = 15; toast('Porridge frenzy! Helpers ×3', 1800, true); }
    AU.sfx('catch'); burst(g.x, g.y, 18, ['#ffe08a', '#f3c94a', '#fff3b8']);
  }
  // ------------------------------------------------------------------ feast events: something to click every half minute or so
  // One event at a time (the golden bowl comes on its own timer). Bonuses are worth a few seconds to a minute of production,
  // so they matter all game long. The troll's lutefisk is the only trick against you, and you can fling it back.
  const BUTTER_X = 7;   // a caught butter pat makes your own spoon 7× bigger for 20 s
  const thieves = F => F.ev && F.ev.kind === 'raid' ? F.ev.th.filter(h => !h.fled && h.ph !== 'in0').length : 0;
  const grabbed = F => F.ev && F.ev.kind === 'grab' ? F.ev.off / GRAB_MAX : 0;
  const meMult = F => (F.frenzy > 0 ? 3 : 1) * (F.auroraT > 0 ? 2 : 1) * (F.stinkT > 0 ? 0.5 : 1) * (F.ev && F.ev.kind === 'magpie' && F.ev.ph === 'steal' ? 0.75 : 1)
    * (1 - THIEF_TAKE * thieves(F)) * (1 - 0.5 * grabbed(F));
  const trMult = F => (F.trollRush > 0 ? 2 : 1) * (F.trollPig > 0 ? 1.5 : 1) * (F.trollStink > 0 ? 0.6 : 1) * (1 + 0.4 * grabbed(F));
  const THIEF_TAKE = 0.1, GRAB_MAX = 64;   // each sneaky elf takes 10% of your helpers' porridge to the troll; a full bowl grab halves it
  function lump(F, secs, why) { const n = Math.max(25, Math.ceil(fRate(F.me, HELPERS) * secs)); F.me.eaten += n; F.me.wallet += n; toast(`${why} +${nk(n)}`, 1800, true); return n; }
  function pickEvent(F) {
    const me = F.me, lead = me.eaten - F.tr.eaten, opts = [['butter', 3], ['sled', 2], ['magpie', 2]];
    if (me.eaten > 500) opts.push(['stir', 2]);
    if (F.ms > 42000) opts.push(['almond', 1.3]);
    if (F.ms > 105000) opts.push(['fisk', lead > 0 ? 3 : 1.5]);
    if (F.ms > 168000) opts.push(['aurora', 1.5]);
    if (F.ms > 63000) opts.push(['raid', lead > 0 ? 3 : 2]);
    if (F.ms > 126000) opts.push(['grab', lead > 0 ? 2.5 : 1.5]);
    let r = Math.random() * opts.reduce((a, o) => a + o[1], 0);
    for (const [k, w] of opts) { r -= w; if (r <= 0) return k; }
    return 'butter';
  }
  function startEvent(F, kind) {
    const ev = { kind, t: 0 };
    if (kind === 'butter') { Object.assign(ev, { x: 80 + Math.random() * 480, y: -20 }); toast('Butter! Catch it!', 1600, true); }
    if (kind === 'sled') { const d = Math.random() < 0.5 ? 1 : -1; Object.assign(ev, { d, x: d > 0 ? -30 : FW + 30, y: 75 + Math.random() * 54 }); toast(`Elf sled! ${tapWord()} it!`, 1600, true); AU.sfx('elf'); }
    if (kind === 'magpie') { Object.assign(ev, { ph: 'in', x: -20, y: 160 }); toast('A magpie thief! Shoo it!', 1800, true); AU.sfx('whiff'); }
    if (kind === 'almond') {   // the Christmas almond: it peeks out of the porridge in three spots, then the troll gets it
      ev.spots = Array.from({ length: 3 }, (_, k) => ({ bowl: (k + (Math.random() < 0.5 ? 1 : 0)) % 2 ? 'me' : 'shared', u: Math.random() * 1.2 - 0.6 })); ev.i = 0; ev.ph = 'peek';
      toast('An almond is hidden in the porridge! Find it to win the marzipan pig!', 2400, true); AU.sfx('secret');
      say('troll', ['The almond! The marzipan pig is MINE this year!', 'Who hid the almond? I want that pig!'][Math.random() * 2 | 0], 560, 122, 2400);
    }
    if (kind === 'stir') { Object.assign(ev, { hits: 0, need: 10 }); toast(`Lumpy porridge! ${tapWord()} your bowl 10× to stir!`, 2000, true); AU.sfx('bite'); }
    if (kind === 'fisk') { Object.assign(ev, { ph: 'fly', hits: 0, need: 5 }); say('troll', ['Catch, little fox! LUTEFISK!', 'A gift for your bowl! HOHO!', 'Smell THIS!'][Math.random() * 3 | 0], 560, 122, 2200); AU.sfx('woosh'); }
    if (kind === 'aurora') { F.auroraT = 20; Object.assign(ev, { stars: [], made: 0 }); toast('Northern lights! Catch the stars!', 2000, true); AU.sfx('choir'); }
    if (kind === 'raid') { const n = 3 + (F.ms > 630000) + (F.ms > 1050000); ev.th = Array.from({ length: n }, (_, k) => ({ k, x: FW + 16 + k * 26, ph: 'in', t: 0, fled: false }));
      say('troll', ['Go, my sneaky elves! Steal the fox’s porridge!', 'Elves! Raid that bowl!', 'Psst, elves… bring me HIS porridge!'][Math.random() * 3 | 0], 560, 122, 2400); toast(`Elf raid! ${tapWord()} the thieves!`, 1800); AU.sfx('elf'); }
    if (kind === 'grab') { ev.off = 0; ev.pulls = 0; say('troll', ['MINE! The bowl is MINE!', 'Come to papa, porridge!', 'I think the bowl looks better over HERE!'][Math.random() * 3 | 0], 560, 122, 2400); toast(`Bowl grab! ${tapWord()} the bowl to pull it back!`, 2000); AU.sfx('creak'); }
    F.ev = ev;
  }
  const tapWord = () => isTouch() ? 'Tap' : 'Click';
  function endEvent(F) { F.ev = null; F.evNext = (20 + Math.random() * 18) * EV_SPEED; }
  function updateEvents(F, dt) {
    ['butter', 'auroraT', 'stinkT', 'trollRush', 'trollStink', 'trollPig'].forEach(k => { if (F[k] > 0) F[k] = Math.max(0, F[k] - dt); });
    // the troll gets a second wind when he falls well behind
    if (!F.trollRush && F.ms > 84000 && F.tr.eaten < F.me.eaten * 0.8 && (F.rushCool -= dt) <= 0) { F.trollRush = 15; F.rushCool = 105; say('troll', 'GRRR! SECOND WIND! Eat, my friends, EAT!', 560, 122, 2400); AU.sfx('tnom'); toast("Troll's second wind!", 1800); }
    const ev = F.ev;
    if (!ev) { F.evNext -= dt; if (F.evNext <= 0) startEvent(F, pickEvent(F)); return; }
    ev.t += dt;
    if (ev.kind === 'butter') { ev.y += dt * 34; ev.x += Math.sin(ev.t * 1.6) * dt * 18; if (ev.y > 316) { burst(ev.x, 316, 8, ['#f3c94a', '#ffe08a']); endEvent(F); } }
    if (ev.kind === 'sled') { ev.x += ev.d * dt * 104; if (Math.random() < dt * 30) G.parts.push({ x: ev.x - ev.d * 14, y: ev.y - 4 + Math.random() * 6, vx: 0, vy: 10, g: 0, life: 0.6, col: Math.random() < 0.5 ? '#ffe08a' : '#e8f6fc' }); if (ev.x < -40 || ev.x > FW + 40) endEvent(F); }
    if (ev.kind === 'magpie') {
      if (ev.ph === 'in') { ev.x += dt * 160; ev.y = 160 + (ev.x / 254) * 124 - Math.sin(ev.x / 254 * Math.PI) * 40; if (ev.x >= 252) { ev.ph = 'steal'; ev.t = 0; } }
      else if (ev.ph === 'steal') { ev.x = 252 + Math.round(Math.sin(ev.t * 3) * 4); ev.y = 284; if (ev.t > 20) { ev.ph = 'off'; ev.loot = false; } }
      else { ev.x -= dt * 173; ev.y -= dt * 93; if (ev.x < -30) endEvent(F); }
    }
    if (ev.kind === 'almond') {
      if (ev.ph === 'peek' && ev.t > 3.2 * (ev.i + 1)) { ev.i++; if (ev.i >= ev.spots.length) { ev.ph = 'troll'; ev.t = 0; F.trollPig = 15; AU.sfx('tnom');
        say('troll', 'HOHO! I found the almond! The marzipan pig is MINE!', 560, 122, 2600); toast('The troll got the pig: his team eats ×1.5 for 15 s', 2000, true); } }
      else if (ev.ph === 'pig' && ev.t > 2.2) endEvent(F);
      else if (ev.ph === 'troll' && ev.t > 2.2) endEvent(F);
    }
    if (ev.kind === 'stir' && ev.t > 9) { if (ev.done) endEvent(F); else { toast('The lumps settled…', 1200); endEvent(F); } }
    if (ev.kind === 'stir' && ev.done && ev.t > 1.2) endEvent(F);
    if (ev.kind === 'fisk') {
      if (ev.ph === 'fly' && ev.t > 1.1) { ev.ph = 'stuck'; ev.t = 0; F.stinkT = 25; AU.sfx('creak'); toast(`Lutefisk! ${tapWord()} it 5×!`, 2200); }
      else if (ev.ph === 'stuck' && (ev.t > 25 || ev.hits >= ev.need)) { if (ev.hits >= ev.need) { ev.ph = 'back'; ev.t = 0; F.stinkT = 0; AU.sfx('woosh'); } else { F.stinkT = 0; endEvent(F); } }
      else if (ev.ph === 'back' && ev.t > 1.1) { F.trollStink = 12; say('troll', ['BLEURGH! My porridge!', 'Not the lutefisk! NOT THE LUTEFISK!', 'Ugh, the smell! Who did this?!'][Math.random() * 3 | 0], 560, 122, 2400); toast('Flung back at the troll!', 1800, true); AU.sfx('fanfare'); endEvent(F); }
    }
    if (ev.kind === 'raid') {
      const [mx] = homeTop('me', Math.min(1, F.me.eaten / FEAST_GOAL)), [tx] = homeTop('tr', Math.min(1, F.tr.eaten / FEAST_GOAL));
      ev.th.forEach(h => {
        h.t += dt; const goal = mx + 14 + h.k * 12;
        if (h.fled) { h.x += dt * 210; return; }
        if (h.ph === 'in') { h.x -= dt * 105; if (h.x <= goal) { h.x = goal; h.ph = 'scoop'; h.t = 0; } }
        else if (h.ph === 'scoop' && h.t > 0.9) { h.ph = 'out'; AU.sfx('bite'); }
        else if (h.ph === 'out') { h.x += dt * 92; if (h.x >= tx - 10) { h.ph = 'in'; } }
      });
      const n = thieves(F), take = fRate(F.me, HELPERS) * THIEF_TAKE * n * dt; F.tr.eaten += take; F.tr.wallet += take;
      if (ev.th.every(h => h.fled && h.x > FW + 20) || ev.t > 30) { if (ev.t > 30 && !ev.th.every(h => h.fled)) say('troll', 'HOHO! Thank you for the porridge, fox!', 560, 122, 2000); endEvent(F); }
    }
    if (ev.kind === 'grab') {
      ev.off = Math.min(GRAB_MAX, ev.off + dt * 9);
      if (ev.t > 22) { say('troll', 'Fine, take your silly bowl back. HOHO!', 560, 122, 2000); endEvent(F); }
    }
    if (ev.kind === 'aurora') {
      if (ev.made < 8 && ev.t > ev.made * 2.2) { ev.made++; ev.stars.push({ x: 54 + Math.random() * 532, y: 26, vx: (Math.random() - 0.5) * 40, vy: 32 + Math.random() * 18, hit: false }); }
      ev.stars.forEach(s => { s.x += s.vx * dt; s.y += s.vy * dt; }); ev.stars = ev.stars.filter(s => !s.hit && s.y < 334);
      if (F.auroraT <= 0 && !ev.stars.length) endEvent(F);
    }
  }
  // a click in the arena: events first, then the golden bowl; returns true if it hit something
  function eventClick(F, x, y) {
    const ev = F.ev, near = (ax, ay, r) => Math.abs(x - ax) < r && Math.abs(y - ay) < r;
    if (ev && ev.kind === 'butter' && near(ev.x, ev.y - 8, 16)) { F.butter = 20; endEvent(F); AU.sfx('catch'); burst(x, y, 14, ['#f3c94a', '#ffe08a']); toast('Butter rush! Your spoon ×7 for 20 s', 1800, true); return true; }
    if (ev && ev.kind === 'sled' && near(ev.x, ev.y - 8, 20)) {
      AU.sfx('secret'); burst(ev.x, ev.y, 20, ['#c8352e', '#3ee0a0', '#ffe08a']);
      const roll = Math.random(), top = F.me.own.reduce((b, n, i) => n ? i : b, 0);
      if (roll < 0.4) lump(F, 60, 'A present: porridge!');
      else if (roll < 0.75) { F.me.own[top]++; toast(`A present: a free ${HELPERS[top].short || HELPERS[top].name}!`, 1800, true); refreshShop(); }
      else { F.frenzy = 15; toast('A present: porridge frenzy! Helpers ×3', 1800, true); }
      endEvent(F); return true;
    }
    if (ev && ev.kind === 'magpie' && ev.ph !== 'off' && near(ev.x, ev.y - 6, 16)) { ev.ph = 'off'; lump(F, 20, 'Shoo! It dropped its loot:'); AU.sfx('whiff'); burst(ev.x, ev.y, 10, ['#1a1410', '#f6efe2']); return true; }
    if (ev && ev.kind === 'almond' && ev.ph === 'peek') { const [ax, ay] = almondPos(F); if (near(ax, ay - 1, 9)) { ev.ph = 'pig'; ev.t = 0; ev.px = ax; ev.py = ay; AU.sfx('fanfare');
      burst(ax, ay, 24, ['#f4a3b8', '#ffe08a', '#f6efe2']); lump(F, 90, 'The almond! Marzipan pig:'); say('troll', ['NOOO! My marzipan pig!', 'That pig was supposed to be MINE!'][Math.random() * 2 | 0], 560, 122, 2000); return true; } }
    if (ev && ev.kind === 'aurora') { const s = ev.stars.find(s => near(s.x, s.y, 12)); if (s) { s.hit = true; lump(F, 6, 'Star caught!'); AU.sfx('coin'); burst(s.x, s.y, 10, ['#3ee0a0', '#ffe08a', '#ffffff']); return true; } }
    if (ev && ev.kind === 'raid') { const h = ev.th.find(h => !h.fled && near(h.x, raidY(h) - 12, 13)); if (h) { h.fled = true; AU.sfx('bonk'); burst(h.x, raidY(h) - 12, 10, ['#c8352e', '#e6d8b0']); lump(F, 4, 'Caught a thief!'); if (ev.th.every(h => h.fled)) toast('Raid stopped!', 1400, true); return true; } }
    if (ev && ev.kind === 'grab' && x > AR.bowl[0] + ev.off - 86 && x < AR.bowl[0] + ev.off + 86 && y > 262 && y < 356) {
      ev.off = Math.max(0, ev.off - 9); ev.pulls++; AU.sfx('whiff');
      if (ev.off <= 0 && ev.pulls >= 3) { AU.sfx('fanfare'); lump(F, 10, 'Bowl back! Steady:'); say('troll', ['Ow! My fingers!', 'Strong little fox…', 'Grr! Butter fingers!'][Math.random() * 3 | 0], 560, 122, 1800); endEvent(F); }
      return true;
    }
    const [l, t, r, b] = homeBox('me'), onBowl = x > l && x < r && y > t && y < b;
    if (ev && ev.kind === 'fisk' && ev.ph === 'stuck' && (onBowl || near(fiskPos(F)[0], fiskPos(F)[1], 16))) { ev.hits++; ev.wob = 0.2; AU.sfx('bite'); if (ev.hits >= ev.need) toast('Fling it back!', 900, true); return true; }
    if (ev && ev.kind === 'stir' && !ev.done && onBowl) {
      ev.hits++; ev.wob = 0.15; AU.sfx('nom');
      if (ev.hits >= ev.need) { ev.done = true; ev.t = 0; G.shake = 0.5; AU.sfx('tnom'); lump(F, 45, 'Smooth as silk! Seconds for all:'); burst(x, y, 30, ['#e6d8b0', '#f6efe2', '#ffe08a']); }
      return true;
    }
    const g = F.gold; if (g && Math.abs(x - g.x) < 20 && y > g.y - 26 && y < g.y + 10) { grabGold(); return true; }
    const [tl, tt, tr2, tb] = homeBox('tr'); if (x > tl && x < tr2 && y > tt && y < tb && Math.random() < 0.3) say('troll', ['Hey! Paws off my bowl!', 'Paws off, fox!', 'That bowl was my granny’s!'][Math.random() * 3 | 0], 560, 122, 1400);
    return false;
  }
  function almondPos(F) {   // where the almond peeks out: on the porridge in Pip's bowl or the shared bowl
    const ev = F.ev, sp = ev.spots[Math.min(ev.i, ev.spots.length - 1)], pf = Math.min(1, F.me.eaten / FEAST_GOAL), tf = Math.min(1, F.tr.eaten / FEAST_GOAL);
    if (sp.bowl === 'me') { const [x, y] = homeTop('me', pf); return [x + sp.u * 34, y + 4]; }
    const w = 160, ry = Math.round(w * 0.14), H = ry + 1 + 40 + 2, oy = AR.bowl[1] - 7 - H + ry + 2, r2 = ry - 1.8, left = Math.max(0.05, bowlLeft(pf, tf));
    const bo = 0; return [AR.bowl[0] + bo + sp.u * 44, Math.round(Math.ceil(oy - r2) + (1 - left) * 2 * r2 * 0.92) + 2];
  }
  function raidY(h) { return 318 + (h.k % 2) * 10; }
  function fiskPos(F) { const [x, y] = homeTop('me', Math.min(1, F.me.eaten / FEAST_GOAL)); return [x + 6, y + 2]; }
  function drawEvents(sp, F, t, mouth) {
    const ev = F.ev, es = sp.feast.ev;
    if (F.trollPig > 0) spr(cx, sp.feast.ev.pig, AR.troll[0] - 30, AR.troll[1] - 70 + Math.round(Math.sin(t * 6) * 2));
    if (F.trollRush > 0) { const [l, tp, r] = homeBox('tr'); txt('SECOND WIND', 440, 132, Math.floor(t * 6) % 2 ? '#f0918a' : '#ffffff'); for (let k = 0; k < 3; k++) rect(l + (r - l) * Math.random(), tp - 4 - Math.random() * 8, 1, 3, '#f0918a'); }
    const stink = (box, on) => { if (!on) return; const [l, tp, r] = box; for (let k = 0; k < 4; k++) { const x = l + (r - l) * (0.2 + k * 0.2), y = tp - 4 - ((t * 14 + k * 5) % 16); rect(x + Math.round(Math.sin(t * 5 + k) * 2), y, 1, 3, '#6fa23a'); rect(x + 1 + Math.round(Math.sin(t * 5 + k + 1) * 2), y - 3, 1, 2, '#5e8f2e'); } };
    stink(homeBox('me'), F.stinkT > 0); stink(homeBox('tr'), F.trollStink > 0);
    if (!ev) return;
    if (ev.kind === 'butter') spr(cx, es.butter, ev.x, ev.y);
    if (ev.kind === 'sled') { const f = es.sled[Math.floor(t * 6) % 2]; spr(cx, ev.d > 0 ? f : flipCache(f), ev.x, ev.y + Math.round(Math.sin(t * 4) * 2)); }
    if (ev.kind === 'magpie') { const f = es.magpie[Math.floor(t * (ev.ph === 'steal' ? 4 : 10)) % 2]; spr(cx, ev.ph === 'off' ? flipCache(f) : f, ev.x, ev.y); if (ev.ph === 'steal') { blob(ev.x + 9, ev.y - 6); if (Math.floor(t * 2) % 2) txt('SHOO!', ev.x - 10, ev.y - 26, '#ffe08a'); } }
    if (ev.kind === 'fisk') {
      const [fx, fy] = fiskPos(F), f = es.fisk[Math.floor(t * 4) % 2];
      if (ev.ph === 'fly') { const [x, y] = tossArc(AR.troll[0] - 34, AR.troll[1] - 52, fx, fy, Math.min(1, ev.t / 1.1), 60); spr(cx, flipCache(f), x, y); }
      else if (ev.ph === 'stuck') { ev.wob = Math.max(0, (ev.wob || 0) - 1 / 60); spr(cx, f, fx + (ev.wob > 0 ? Math.round(Math.sin(t * 60) * 2) : 0), fy); txt(`${ev.hits}/${ev.need}`, fx - 6, fy - 26, '#ffe08a'); }
      else { const [l, tp, r] = homeBox('tr'), [x, y] = tossArc(fx, fy, (l + r) / 2, tp + 10, Math.min(1, ev.t / 1.1), 70); spr(cx, f, x, y); }
    }
    if (ev.kind === 'stir') {   // lumps bob up in Pip's bowl; each click stirs some smooth, a swirl when done
      const [l, tp, r] = homeBox('me'), [sx, sy] = mouth.me, n = Math.max(0, ev.need - ev.hits);
      if (!ev.done) {
        for (let k = 0; k < n; k++) { const lx = sx - 30 + ((k * 23) % 60), ly = sy + ((k * 7) % 5) - Math.abs(Math.round(Math.sin(t * 5 + k) * 2)); rect(lx - 2, ly - 2, 5, 3, '#a8946a'); rect(lx - 1, ly - 3, 3, 1, '#c4ae80'); }
        const a = t * 6; rect(sx + Math.round(Math.cos(a) * 20), sy - 14 + Math.round(Math.sin(a) * 3), 2, 10, '#a0522d');   // the spoon, waiting to stir
        txt('!', (l + r) / 2 - 1, tp - 12 + Math.round(Math.sin(t * 10) * 2), '#ffe14a', 2); txt(`STIR ${ev.hits}/${ev.need}`, (l + r) / 2 - 20, tp - 22, '#ffe08a');
      } else { for (let k = 0; k < 10; k++) { const a = ev.t * 9 + k * TAU / 10, rr = 8 + ev.t * 30; rect(sx + Math.round(Math.cos(a) * rr), sy - 2 + Math.round(Math.sin(a) * rr * 0.25), 2, 1, k % 2 ? '#ffe08a' : '#f6efe2'); } txt('SMOOTH!', sx - 14, sy - 26, '#ffe08a', 2); }
    }
    if (ev.kind === 'raid') ev.th.forEach(h => {
      const y = raidY(h), run = h.ph === 'scoop' ? sp.elf.rfish : Math.floor(t * 8 + h.k) % 2 ? sp.elf.rskateA : sp.elf.rskateB, toLeft = !h.fled && h.ph === 'in';
      spr(cx, toLeft ? flipCache(run) : run, h.x, y);
      if (h.ph === 'out' && !h.fled) blob(h.x + 4, y - 22);
      if (!h.fled && Math.floor(t * 3 + h.k) % 3 === 0) txt('!', h.x - 1, y - 34, '#f0918a');
    });
    if (ev.kind === 'grab') {   // the troll's big hairy hand clamped on the bowl's rim
      const hx = AR.bowl[0] + ev.off + 74, hy = 290;
      const ax = AR.troll[0] - 30, ay = AR.troll[1] - 38, arm = (u, off) => [(1 - u) * (1 - u) * ax + 2 * u * (1 - u) * (hx + 40) + u * u * (hx + 6), (1 - u) * (1 - u) * ay + 2 * u * (1 - u) * (AR.troll[1] - 28) + u * u * (hy - 2) + off];
      for (let k = 9; k <= 60; k++) { const [x, y] = arm(k / 60, 0); rect(x - 5, y - 5, 10, 11, '#1a1410'); }
      for (let k = 0; k <= 60; k++) { const [x, y] = arm(k / 60, 0); rect(x - 4, y - 4, 8, 9, '#5f5548'); }
      for (let k = 0; k < 70; k++) { const [x, y] = arm(((k * 0.618) % 1), ((k * 5) % 9) - 4); rect(x, y, 1, 3, ['#463e34', '#7c705f', '#6b5a48'][k % 3]); }
      rect(hx - 7, hy - 7, 18, 12, '#1a1410'); rect(hx - 6, hy - 6, 16, 10, '#9c8a72'); rect(hx - 6, hy - 6, 16, 2, '#b29c80');
      for (let k = 0; k < 4; k++) { rect(hx - 7 + k * 4, hy + 3, 5, 7, '#1a1410'); rect(hx - 6 + k * 4, hy + 2, 3, 7, '#9c8a72'); rect(hx - 6 + k * 4, hy + 7, 3, 1, '#d4c0a2'); }
      txt('PULL!', AR.bowl[0] + ev.off - 22, 256, Math.floor(t * 5) % 2 ? '#ffe08a' : '#ffffff', 2); txt('<<', AR.bowl[0] + ev.off - 56, 260, '#ffe08a');
    }
    if (ev.kind === 'almond') {
      if (ev.ph === 'peek') { const [ax, ay] = almondPos(F), u = ev.t - ev.i * 3.2, up = u < 0.3 ? u / 0.3 : u > 2.9 ? (3.2 - u) / 0.3 : 1, yy = Math.round(ay - up * 2);
        rect(ax - 4, yy - 1, 8, 3, '#1a1410'); rect(ax - 3, yy - 2, 6, 1, '#1a1410'); rect(ax - 3, yy - 1, 6, 2, '#c68a4a'); rect(ax - 2, yy - 2, 4, 1, '#c68a4a'); rect(ax - 2, yy - 1, 2, 1, '#e8b878');
        const gl = Math.floor(t * 4) % 3; if (gl) { const g = gl === 1 ? 2 : 3; rect(ax + 4, yy - 4 - g, 1, g * 2 + 1, '#fff3b8'); rect(ax + 4 - g, yy - 4, g * 2 + 1, 1, '#fff3b8'); rect(ax + 4, yy - 4, 1, 1, '#ffffff'); } }
      if (ev.ph === 'pig') { const k = Math.min(1, ev.t / 0.6); spr(cx, es.pig, ev.px, Math.round(ev.py - 6 - k * 30)); txt('MARZIPAN PIG!', ev.px - 26, Math.round(ev.py - 50 - k * 6), '#f4a3b8'); }
    }
    if (ev.kind === 'aurora') ev.stars.forEach(s => { rect(s.x - 1, s.y - 3, 3, 7, '#ffe08a'); rect(s.x - 3, s.y - 1, 7, 3, '#ffe08a'); rect(s.x, s.y, 1, 1, '#ffffff'); rect(s.x - s.vx * 0.15, s.y - 8, 1, 4, '#fff3b8'); });
  }
  function drawAurora(a, t) {   // curtains of northern lights across the sky, behind everything that flies
    const A = buildArena(), slide = (img, off) => { let x = -(Math.round(off) % FW); if (x > 0) x -= FW; cx.drawImage(img, x, 0); cx.drawImage(img, x + FW, 0); };
    cx.globalAlpha = a * (0.78 + Math.sin(t * 1.1) * 0.14); slide(A.aur, t * 9); cx.globalAlpha = a * (0.66 + Math.sin(t * 0.8 + 2) * 0.16); slide(A.aur2, 9000 - t * 7); cx.globalAlpha = 1;
  }
  function santaCameo() {
    const F = G.feast; F.santaSeen = true; F.cameo = { y: -50, ph: 'down' }; AU.sfx('choir');
  }
  function updateFeast(dt) {
    const F = G.feast, me = F.me;
    F.eatAnim = Math.max(0, F.eatAnim - dt);
    F.news.forEach(n => { n.t += dt; }); F.news = F.news.filter(n => n.t < 1.6);
    F.flings.forEach(f => { f.t += dt; }); F.flings = F.flings.filter(f => f.t < f.T);
    if (F.cameo) {   // God Santa descends; the feast waits (for both sides) while he talks
      const c = F.cameo;
      if (Math.random() < dt * 20) G.parts.push({ x: 254 + Math.random() * 44, y: 50 + Math.random() * 100, vx: (Math.random() - 0.5) * 8, vy: -8, g: 0, life: 0.8, col: Math.random() < 0.5 ? '#ffe08a' : '#ffffff' });
      if (c.ph === 'down') { c.y = Math.min(136, c.y + dt * 80); if (c.y >= 136) { c.ph = 'talk'; AU.sfx('secret');
        talk([{ who: 'God Santa', text: 'HO HO HO! Little fox, a wise investor never feasts alone.' },
          { who: 'God Santa', text: 'I shall spoon beside you. Remember: porridge, like gold, compounds!' },
          { who: 'Troll', text: 'WHAT?! Nobody told me gods were allowed!' },
          { who: 'Pip', text: 'The God Santa Investor is on my team!' }], () => { F.cameo = null; AU.sfx('fanfare'); feastSave(); }); } }
      return;
    }
    if (G.talk) return;
    F.ms += dt * 1000;
    if (F.frenzy > 0) F.frenzy = Math.max(0, F.frenzy - dt);
    updateEvents(F, dt);
    const r = fRate(me, HELPERS) * meMult(F); me.eaten += r * dt; me.wallet += r * dt;
    F.acc += dt;
    while (F.acc >= 0.5) {
      F.acc -= 0.5; const ev = trollStep(F);
      if (ev && ev.j !== undefined) { say('troll', `${TROLL_HELPERS[ev.i].ups[ev.j]}! My ${TROLL_HELPERS[ev.i].many} eat twice as fast!`, 560, 122, 2400); AU.sfx('tnom'); }
      else if (ev) { F.news.push({ text: '+1 ' + TROLL_HELPERS[ev.i].name, x: 400 + Math.random() * 90, y: 200, t: 0, col: '#f0918a' }); if (ev.first) say('troll', `HOHO! A ${TROLL_HELPERS[ev.i].name} joins my feast!`, 560, 122, 2400); }
    }
    // the troll munches faster as his team grows
    F.trollT += dt; if (F.trollT > Math.max(0.12, 0.3 - fRate(F.tr, TROLL_HELPERS) / 4000)) { F.trollT = 0; F.trollFrame ^= 1; if (F.trollFrame && F.flings.length < 12) F.flings.push({ side: 'tr', t: 0, T: 0.5 }); }
    // Pip's tip
    if (F.tip) { F.tip.t -= dt; if (F.tip.t <= 0) { F.tip = null; refreshShop(); } }
    else if ((F.tipNext -= dt) <= 0) { F.tipNext = (55 + Math.random() * 30) * EV_SPEED + TIP_SECS; pipTip(F); }
    // golden bowl
    if (F.gold) { F.gold.t += dt; if (F.gold.t > 10) { F.gold = null; F.goldNext = (85 + Math.random() * 60) * EV_SPEED; } }
    else { F.goldNext -= dt; if (F.goldNext <= 0) { F.gold = { x: [54 + Math.random() * 200, 386 + Math.random() * 200][Math.random() * 2 | 0], y: 96 + Math.random() * 80, t: 0 }; AU.sfx('bite'); } }
    // milestones and chatter
    if (F.mile < MILES.length && me.eaten >= MILES[F.mile]) { toast(`${nk(MILES[F.mile])} spoonfuls!`, 1500, true); F.mile++; AU.sfx('elf'); }
    if (F.tmile < 3 && F.tr.eaten >= [5e8, 7.5e8, 9e8][F.tmile]) { say('troll', ['Halfway there! HOHO!', 'Three quarters! Hurry, fox!', 'Ninety percent! My bowl is nearly full!'][F.tmile], 560, 122, 2600); F.tmile++; }
    F.chatT -= dt;
    if (F.chatT <= 0) {
      F.chatT = 18 + Math.random() * 12; const lead = me.eaten - F.tr.eaten;
      if (Math.random() < 0.3) say('pip', PIP_LINES[Math.random() * PIP_LINES.length | 0], 200, 276, 1800);
      else { const L2 = lead > F.tr.eaten * 0.15 ? TROLL_BEHIND : lead < -me.eaten * 0.15 ? TROLL_AHEAD : TROLL_TAUNTS; say('troll', L2[Math.random() * L2.length | 0], 560, 122, 2600); }
    }
    F.saveT -= dt; if (F.saveT <= 0) { F.saveT = 5; feastSave(); }
    F.shopT -= dt; if (F.shopT <= 0) { F.shopT = 0.15; refreshShop(); }
    setHud("Troll's Porridge Feast", fmt(F.ms));
    setScore(`PIP <span style="color:#3ee0a0">${nk(me.eaten)}</span> <small>${pct(me.eaten)}%</small> &nbsp; TROLL <span style="color:#f0918a">${nk(F.tr.eaten)}</span> <small>${pct(F.tr.eaten)}%</small>`);
    if (me.eaten >= FEAST_GOAL) feastEnd(true); else if (F.tr.eaten >= FEAST_GOAL) feastEnd(false);
  }
  function feastEnd(won) {
    const F = G.feast; F.over = true; F.gold = null; feastClear(); hideSays(); G.mode = won ? 'feastwon' : 'feastlost';
    setFeastLayout(false); controls(''); refreshShop();
    if (won) {
      AU.sfx('win'); toast('A BILLION SPOONFULS!', 2200); burst(AR.pip[0], AR.pip[1] - 40, 40, ['#ffe08a', '#f3c94a', '#3ee0a0']);
      if (F.from === 'adv') { G.splits[0] = F.ms; G.total += F.ms; } else { G.total = F.ms; G.splits = [F.ms, 0, 0]; }
      setTimeout(() => { hideToast(); talk([{ who: 'Troll', text: 'BUUURP. A whole BILLION? My Devils are stuffed, my bowl is overflowing and my Deniers deny everything.' }, { who: 'Troll', text: F.from === 'adv' ? 'Fine, fine. You win, little fox. Off you go. Mind the ice!' : 'Fine, fine. You win, little fox. Merry Christmas!' }], feastResults); }, 2000);
    } else {
      AU.sfx('lose');
      setTimeout(() => showPanel(`<h3>Oh no!</h3><p>The troll’s bowl is full first!</p><p style="font-size:.9em">You ate <span style="color:#ffe08a">${nf(F.me.eaten)}</span> spoonfuls in ${fmt(F.ms)}.</p>
        <div class="pa-row"><button type="button" class="pa-btn big" data-go="feast-new">Rematch</button><button type="button" class="pa-btn ghost" data-go="title">Title</button></div>`), 1200);
    }
  }
  function feastResults() {
    const F = G.feast, name = load('foreverah-pip-name', '');
    const team = HELPERS.map((h, i) => F.me.own[i] ? `${F.me.own[i]} ${esc(h.short || h.name)}` : '').filter(Boolean).join(', ');
    showPanel(`<h2>You won the feast!</h2><p>One billion spoonfuls in <span style="color:#ffe08a">${fmt(F.ms)}</span></p>
      <p style="font-size:.8em;color:#cfc5ae">${nf(F.clicks)} bites by Pip · ${team || 'no helpers at all!'}</p>
      <form class="pa-name"><p style="margin-bottom:6px">Your name for the feast board</p><input name="n" maxlength="16" autocomplete="nickname" value="${esc(name)}" placeholder="PIP FAN"><div class="pa-err" role="alert"></div>
      <div class="pa-row"><button type="submit" class="pa-btn big">Save</button><button type="button" class="pa-btn ghost" data-go="feast-board">Skip</button></div></form>`);
  }
  async function submitFeast() {
    const inp = panel.querySelector('input[name="n"]'), err = panel.querySelector('.pa-err'); if (!inp || !G.feast) return;
    const name = inp.value.trim().replace(/\s+/g, ' ');
    if (name.length < 2) { err.textContent = 'Type at least 2 letters.'; inp.focus(); return; }
    save('foreverah-pip-name', name); err.textContent = 'Saving…';
    const api = G.opts.feast || LocalFeast, F = G.feast;
    try { const res = await api.submit(name, Math.round(F.ms), { clicks: F.clicks }); F.posted = true; showFeastBoard(res, name); }
    catch (e) { err.textContent = (e && e.message) || 'Could not save. Try again?'; }
  }
  async function showFeastBoard(res, me) {
    const api = G.opts.feast || LocalFeast, after = G.feast && G.feast.over && G.mode === 'feastwon';
    showPanel('<h3>Feast board</h3><p>Loading…</p>');
    let top = res && res.top;
    if (!top) { try { top = await api.get(); } catch (e) { top = null; } }
    const rows = (top || []).slice(0, 10).map((s, i) => `<tr class="${me && s.name === me && res && i + 1 === res.rank ? 'me' : ''}"><td>${i + 1}. ${esc(s.name)}</td><td>${fmt(s.ms)}</td></tr>`).join('');
    const local = !G.opts.feast ? '<p style="color:#8a7d60;font-size:.8em">Test board: scores stay in this browser.</p>' : '';
    const rank = res && res.rank ? `<p>You placed <span style="color:#3ee0a0">#${res.rank}</span>!</p>` : '';
    const btns = after ? '<button type="button" class="pa-btn big" data-go="feast-continue">On to the ice lake ▶</button><button type="button" class="pa-btn ghost" data-go="title">Title</button>'
      : G.mode === 'feasthowto' ? `<button type="button" class="pa-btn big" data-go="feast-back">Back</button>` : '<button type="button" class="pa-btn big" data-go="feast">Play the feast</button><button type="button" class="pa-btn ghost" data-go="title">Title</button>';
    showPanel(`<h3>Feast board</h3><p style="font-size:.8em;color:#cfc5ae">Fastest to a billion spoonfuls</p>${rank}${top === null ? '<p>Could not load the board.</p>' : rows ? `<table>${rows}</table>` : '<p>No feasts finished yet. Be the first!</p>'}${local}
      <div class="pa-row">${btns}</div>`);
  }
  function feastContinue() { hidePanel(); const n = 1; transition([`Level ${n + 1}`, SCENES[n].name], () => { setArena(false); beginScene(n); }); }
  function feastExit() { if (G.feast && !G.feast.over && G.mode === 'feast') feastSave(); setFeastLayout(false); setArena(false); }

  // ------------------------------------------------------------------ the feast arena (640x360: twice as roomy as the levels)
  // A night clearing strung with lanterns. One giant shared bowl of porridge in the middle: Pip (left) and the troll (right)
  // race to carry it to their own community bowls, and every helper they hire runs, flies or floats back and forth with scoops.
  const FW = 640, FH = 360, FZ = 4 / 3;   // the feast arena; the background is painted at 480x270 and scaled by FZ
  const AR = { pip: [206, 342], troll: [584, 266], bowl: [322, 350], home: { me: [86, 346], tr: [552, 348] },
    rimL: 246, rimR: 398 };   // the bowl's outer edges, where ground helpers dip their scoops
  const LANTERNS = Array.from({ length: 15 }, (_, i) => { const x = 16 + i * 32, u = x / 480; return [Math.round(x * FZ), Math.round((30 + Math.sin(u * Math.PI) * 24) * FZ)]; });
  function buildArena() {
    if (BG.arena) return BG.arena;
    const r = rng(77), Z = FZ;
    const sky = skyCanvas(FW, FH, [[0, '#14142f'], [50, '#1f1d45'], [96, '#352a5c'], [134, '#5a3a70'], [164, '#8f4e76'], [186, '#cc7268'], [204, '#f0a878']]);
    const img = stack(FW, FH, [sky, c => { glowAt(c, 400, 77, 74, '#cfd8ff', 0.34); glowAt(c, 330, 196, 120, '#ffb870', 0.34); },
      pixelize(FW, FH, c => {
        c.save(); c.scale(Z, Z); const FW = 480, FH = 270;
        E(c, 300, 58, 15, 15, '#f6efe2'); E(c, 303, 60, 12.6, 12.4, '#ffffff'); E(c, 294, 54, 3, 3, '#d9e2e8'); E(c, 305, 65, 4, 3, '#d9e2e8'); E(c, 307, 51, 2, 2, '#d9e2e8'); E(c, 296, 63, 1.6, 1.4, '#d9e2e8');
        cloud(c, 72, 66, 1.2, '#53336b', '#b05a6e'); cloud(c, 206, 88, 1.4, '#6a3f7a', '#cc7268'); cloud(c, 372, 82, 1.2, '#6a3f7a', '#cc7268'); cloud(c, 318, 66, 0.9, '#46305f', '#8a4a74');
        peaks(c, [[120, 112, 60], [176, 98, 62], [236, 116, 48], [290, 102, 60], [350, 114, 54]], 152, '#6f5278', '#57426a', ['#f0b0a0', '#b98aa4']);
        for (let i = 0; i < 40; i++) pine(c, i * 12.4 + r() * 6, 152, 13 + r() * 13, 5.4, ['#2b2646', '#352f52'], ['#6f82b0', '#55648f']);
        // the snowy clearing, cooler and darker towards the trees
        c.fillStyle = '#93a5cf'; c.fillRect(0, 149, FW, FH - 149);
        for (let i = 0; i < 40; i++) { const x = r() * FW, y = 153 + Math.pow(r(), 1.3) * 110, w = 26 + r() * 46; E(c, x, y + 1.6, w, 2.8 + (y - 150) * 0.03, '#7f92c0'); E(c, x, y, w * 0.96, 2.4 + (y - 150) * 0.03, '#a6b7dc'); }
        for (let i = 0; i < 46; i++) { const x = r() * FW, y = 156 + r() * 108; E(c, x, y, 5 + r() * 10, 1, i % 3 ? '#b4c4e2' : '#dfe9f2'); }
        const T = Array.from({ length: 24 }, (_, i) => [i < 12 ? i * 9.4 + r() * 6 : FW - (i - 12) * 9.4 - r() * 6, 50 + r() * 42 - (i % 12) * 2.4, r() < 0.5]).sort((a, b) => a[1] - b[1]);   // pines framing the clearing, thicker at the edges
        T.forEach(([x, h, dk]) => { E(c, x + 5, 153, 15, 2.6, '#6f82b0'); pine(c, x, 153, h, 13, dk ? ['#141f26', '#1c3530', '#24503a'] : ['#1c3530', '#24503a', '#2f6a45'], ['#dfe9f2', '#93a5cf']); });
        for (let i = 0; i < 26; i++) { const x = r() * FW, y = 158 + r() * 46; [-1.4, 0, 1.6].forEach((d, k) => L(c, x + k, y, x + k + d, y - 3 - r() * 1.6, k === 1 ? '#3f8a3a' : '#24503a', 0.8)); if (i % 4 === 0) E(c, x + 1, y - 4.4, 1, 1, '#c8352e'); }   // tufts and red berries poking through
        // the trodden clearing where the helpers run: a snowbank round packed earth
        E(c, 240, 240, 246, 48, '#dfe9f2'); E(c, 240, 242, 243, 46, '#7f92c0'); E(c, 240, 242, 238, 43, '#5a3b24'); E(c, 240, 243, 232, 40, '#6b4a2a'); E(c, 240, 246, 206, 32, '#7b5230'); E(c, 240, 250, 160, 22, '#8a5c34');
        for (let i = 0; i < 90; i++) { const a = r() * TAU, q = Math.sqrt(r()), x = 240 + Math.cos(a) * q * 222, y = 242 + Math.sin(a) * q * 36; E(c, x, y, 1.6 + r() * 3.4, 0.7, ['#5a3b24', '#a0703c', '#6b4a2a'][i % 3]); if (i % 7 === 0) { E(c, x, y - 0.8, 1.6, 1.1, '#8a7d60'); E(c, x - 0.4, y - 1.2, 0.8, 0.5, '#b29c80'); } }
        for (let i = 0; i < 16; i++) { const a = i / 16 * TAU + r() * 0.3, x = 240 + Math.cos(a) * 236, y = 242 + Math.sin(a) * 42; E(c, x, y, 9 + r() * 10, 2.6, '#c9d8ee'); E(c, x - 1, y - 1, 7 + r() * 7, 1.4, '#ffffff'); }
        c.restore();
        c.strokeStyle = '#1a1410'; c.lineWidth = 1; c.beginPath(); LANTERNS.forEach(([x, y], i) => { if (!i) { c.moveTo(x, y); return; } const [px0, py0] = LANTERNS[i - 1]; c.quadraticCurveTo((x + px0) / 2, (y + py0) / 2 + 5, x, y); }); c.stroke();
      }, { outline: false, ax: 0, ay: 0 }).img]);
    const aur = auroraTile(FW, 150, [{ y: 84, amp: 13, tall: 64, n: 1, col: '#3ee0a0', top: '#4ab0c8', ph: 0.6 }]), aur2 = auroraTile(FW, 150, [{ y: 112, amp: 11, tall: 58, n: 2, col: '#5fe0b0', top: '#9a6cf0', ph: 2.4 }]);
    return (BG.arena = { img, aur, aur2, stars: starList(r, 90, FW, 120).filter(([x, y]) => Math.hypot(x - 400, y - 77) > 24) });
  }
  // Each side's community bowl: the porridge the helpers carry over from the shared bowl, filling up to a heaped mound
  // with a pat of butter on top. Pip's is a painted Fjordland bowl with flowers, the troll's is rough mossy stone.
  // Bunting strung over each one. How full each bowl is shows the race.
  const HOME_W = 128, HOME_D = 34;
  function commBowl(side) {
    const w = HOME_W, d = HOME_D, ry = Math.round(w * 0.14), cyy = ry + 1, H = cyy + d + 2, me = side === 'me', r = rng(me ? 5 : 9);
    const back = pixelize(w, H, c => { E(c, w / 2, cyy, w / 2 - 0.5, ry, me ? '#5a3b24' : '#575b5e'); E(c, w / 2, cyy + 1, w / 2 - 3, ry - 1.4, '#3a2a1e'); }, { ax: w / 2, ay: H, outline: false });
    const front = pixelize(w, H, c => {
      c.fillStyle = me ? '#2f8a4a' : '#6c7073'; c.beginPath(); c.moveTo(0.5, cyy); c.bezierCurveTo(1.5, cyy + d * 1.3, w - 1.5, cyy + d * 1.3, w - 0.5, cyy); c.closePath(); c.fill();
      c.save(); c.clip(); P(c, `M${w * 0.62} ${cyy + d + 4}Q${w * 0.92} ${cyy + d * 0.9} ${w} ${cyy - 2}V${cyy + d + 4}Z`, me ? '#24503a' : '#575b5e'); P(c, `M${w * 0.09} ${cyy + d * 0.36}Q${w * 0.15} ${cyy + d * 0.66} ${w * 0.28} ${cyy + d * 0.84}`, null, me ? '#5aa84a' : '#8b9093', 2); c.restore();
      if (me) {   // rosemaling: a band of red flowers with gold centres and white curls
        for (let x = 12; x < w - 8; x += 15) { const y = cyy + d * 0.5; [[0, -2.6], [2.6, 0], [0, 2.6], [-2.6, 0]].forEach(([dx, dy]) => E(c, x + dx, y + dy, 2, 2, '#c8352e')); E(c, x, y, 1.5, 1.5, '#f3c94a');
          c.strokeStyle = '#f6efe2'; c.lineWidth = 0.8; c.beginPath(); c.arc(x + 7.5, y + 1, 2.6, Math.PI, TAU * 0.9); c.stroke(); }
        E(c, w / 2, cyy, w / 2 - 0.5, ry, '#f3c94a');
      } else {   // rough stone with cracks and moss
        for (let i = 0; i < 9; i++) E(c, 6 + r() * (w - 12), cyy + 4 + r() * d * 0.7, 2 + r() * 3, 1.4 + r() * 2, '#575b5e');
        c.strokeStyle = '#463e34'; c.lineWidth = 0.8; for (let i = 0; i < 4; i++) { let x = 10 + r() * (w - 20), y = cyy + 3; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 3; k++) { x += (r() - 0.5) * 6; y += 3 + r() * 3; c.lineTo(x, y); } c.stroke(); }
        E(c, w / 2, cyy, w / 2 - 0.5, ry, '#9a8f7c');
        for (let i = 0; i < 7; i++) { const a = r() * Math.PI, x = w / 2 + Math.cos(a) * (w / 2 - 3), y = cyy + Math.sin(a) * ry * 0.9; E(c, x, y + 1, 3 + r() * 3, 1.6, '#5e8f2e'); }
      }
      c.globalCompositeOperation = 'destination-out'; E(c, w / 2, cyy, w / 2 - 2.6, ry - 1.6, '#000'); c.globalCompositeOperation = 'source-over';
    }, { ax: w / 2, ay: H });
    return { back, front, w, ry, cyy, H };
  }
  function homeTop(side, fill) {   // where scoops land: the middle of the porridge's surface
    const [x, y] = AR.home[side], ry = Math.round(HOME_W * 0.14), H = ry + 1 + HOME_D + 2, oy = y - 7 - H + ry + 2, r2 = ry - 1.8;
    return [x, Math.round(oy - r2 + (1 - fill) * 2 * r2 * 0.92) + 1];
  }
  function homeEdge(side) { return AR.home[side][0] + (side === 'me' ? 1 : -1) * (HOME_W / 2 + 6); }
  function homeBox(side) { const [x, y] = AR.home[side]; return [x - HOME_W / 2, y - 60, x + HOME_W / 2, y]; }
  function drawHome(sp, side, fill, t, bounce) {
    const [x, y] = AR.home[side], me = side === 'me', b = sp.homes[side];
    // bunting: two posts and a string of little flags
    const top = y - 92, cols = me ? ['#c8352e', '#f3c94a', '#2f8a4a', '#f6efe2'] : ['#6a4f8a', '#9a8f7c', '#5e8f2e', '#3b2d5c'];
    rect(x - HOME_W / 2 - 4, top, 3, 90, '#5a3b24'); rect(x + HOME_W / 2 + 1, top, 3, 90, '#5a3b24');
    for (let i = 0; i <= 12; i++) { const u = i / 12, fx = x - HOME_W / 2 - 2 + u * (HOME_W + 4), fy = top + 2 + Math.sin(u * Math.PI) * 10;
      rect(fx, fy, 1, 1, '#3a2a1e'); if (i < 12 && i % 1 === 0) { const sway = Math.round(Math.sin(t * 2 + i) * 0.6); for (let k = 0; k < 5; k++) rect(fx + 1 + k * 0.5 + sway, fy + 1 + k, Math.max(1, 6 - k * 1.2), 1, cols[i % 4]); } }
    shadow(x, y + 1, HOME_W * 0.86, 0.34); stump(x, y, HOME_W * 0.6, 8);
    bigBowl(b, x, y - 7 - bounce, fill);
    const p = Math.floor(fill * 100) + '%';
    rect(x - p.length * 4 - 3, y - 33 - bounce, p.length * 8 + 4, 14, '#1a1410'); txt(p, x - p.length * 4, y - 31 - bounce, me ? '#ffe08a' : '#f6efe2', 2);
  }
  function deepBowl(w, d) {   // a big wooden bowl in two layers: the dark inside (back) and the body with its rim (front, open in the middle)
    const ry = Math.round(w * 0.14), cyy = ry + 1, H = cyy + d + 2;   // its three bands follow the curve of the bowl
    const back = pixelize(w, H, c => { E(c, w / 2, cyy, w / 2 - 0.5, ry, '#5a3b24'); E(c, w / 2, cyy + 1, w / 2 - 3, ry - 1.4, '#3a2a1e'); }, { ax: w / 2, ay: H, outline: false });
    const front = pixelize(w, H, c => {
      c.fillStyle = '#8a5c34'; c.beginPath(); c.moveTo(0.5, cyy); c.bezierCurveTo(1.5, cyy + d * 1.3, w - 1.5, cyy + d * 1.3, w - 0.5, cyy); c.closePath(); c.fill();
      c.save(); c.clip();
      P(c, `M${w * 0.6} ${cyy + d + 4}Q${w * 0.92} ${cyy + d * 0.9} ${w} ${cyy - 2}V${cyy + d + 4}Z`, '#6b4a2a'); P(c, `M${w * 0.78} ${cyy + d + 4}Q${w * 0.98} ${cyy + d * 0.7} ${w} ${cyy - 2}V${cyy + d + 4}Z`, '#5a3b24');
      [[0.34, '#6b4a2a'], [0.6, '#6b4a2a'], [0.84, '#5a3b24']].forEach(([u, col]) => P(c, `M0 ${cyy + d * (u - 0.16)}Q${w / 2} ${cyy + d * (u + 0.5)} ${w} ${cyy + d * (u - 0.16)}`, null, col, 1));
      P(c, `M${w * 0.1} ${cyy + d * 0.34}Q${w * 0.16} ${cyy + d * 0.66} ${w * 0.3} ${cyy + d * 0.84}`, null, '#c87a30', 2.4); P(c, `M${w * 0.14} ${cyy + d * 0.34}Q${w * 0.19} ${cyy + d * 0.56} ${w * 0.27} ${cyy + d * 0.68}`, null, '#a0703c', 1.4);
      [0.32, 0.44, 0.56, 0.68].forEach(u => { E(c, w * u, cyy + d * 0.76, 2.4, 2.4, '#c8352e'); E(c, w * u, cyy + d * 0.76, 1, 1, '#f3c94a'); E(c, w * u - 4.4, cyy + d * 0.75, 2, 1, '#5aa84a', 0.5); E(c, w * u + 4.4, cyy + d * 0.75, 2, 1, '#5aa84a', -0.5); });   // carved roses
      c.restore();
      E(c, w / 2, cyy, w / 2 - 0.5, ry, '#a0522d'); c.strokeStyle = '#c87a30'; c.lineWidth = 1.1; c.beginPath(); c.ellipse(w / 2, cyy, w / 2 - 1.4, ry - 0.8, 0, Math.PI * 0.1, Math.PI * 0.9); c.stroke();
      c.globalCompositeOperation = 'destination-out'; E(c, w / 2, cyy, w / 2 - 2.6, ry - 1.6, '#000'); c.globalCompositeOperation = 'source-over';
    }, { ax: w / 2, ay: H });
    return { back, front, w, ry, cyy, H };
  }
  function bigBowl(b, bx, by, left) {   // bowl b at (bx, by = its foot), porridge filled to `left` (1 = full, 0 = licked clean)
    spr(cx, b.back, bx, by);
    left = Math.max(0, Math.min(1, left));
    if (left > 0) {
      const oy = by - b.H + b.cyy + 1, rx = b.w / 2 - 3.5, ry = b.ry - 1.8, top = Math.ceil(oy - ry), sy = Math.round(top + (1 - left) * 2 * ry * 0.92);
      for (let y = sy; y <= oy + ry; y++) { const f = (y - oy) / ry, hw = Math.floor(rx * Math.sqrt(Math.max(0, 1 - f * f))); if (hw > 0) rect(bx - hw, y, hw * 2, 1, y === sy ? '#f6efe2' : y === sy + 1 ? '#e6d8b0' : y > oy + ry * 0.4 ? '#d2c294' : '#e6d8b0'); }
      const sw = Math.floor(rx * Math.sqrt(Math.max(0, 1 - Math.pow((sy + 2 - oy) / ry, 2))));
      if (sw > 6) { const rr = rng(b.w * 7 + sy);   // rice grains and cinnamon on the surface (seeded by level, so they don't flicker)
        for (let k = 0; k < sw / 3; k++) { const gx = bx - sw + 2 + rr() * (sw * 2 - 4), gy = sy + 1 + rr() * Math.min(4, oy + ry - sy - 1); rect(gx, gy, 2, 1, '#fbf6ea'); }
        for (let k = 0; k < sw / 4; k++) { const gx = bx - sw * 0.7 + rr() * sw * 1.4, gy = sy + 1 + rr() * Math.min(3, oy + ry - sy - 1); rect(gx, gy, 1, 1, rr() < 0.6 ? '#a0522d' : '#c68a4a'); }
        if (left <= 0.85 && sw > 14) { rect(bx - 4, sy + 1, 8, 2, '#f3c94a'); rect(bx - 2, sy + 1, 4, 1, '#ffe08a'); } }
      if (left > 0.85) { for (let k = 1; k <= 4; k++) { const hw = Math.round(rx * (0.8 - k * 0.15)); rect(bx - hw, sy - k, hw * 2, 1, k === 4 ? '#f6efe2' : '#e6d8b0'); } rect(bx - 4, sy - 6, 8, 2, '#f3c94a'); rect(bx - 4, sy - 6, 8, 1, '#ffe08a'); }
      if (Math.random() < 0.08) G.parts.push({ x: bx + (Math.random() - 0.5) * rx, y: sy - 3, vx: (Math.random() - 0.5) * 4, vy: -10, g: -3, life: 1.2, col: '#d9e2e8' });
    }
    spr(cx, b.front, bx, by);
  }
  function bowlLeft(pf, tf) { return 1 - Math.min(1, (pf + tf) * 0.5 + Math.max(pf, tf) * 0.4); }   // scraped clean as the winner finishes
  function setArena(on) {
    if (!cv || !!G.arena === !!on) return;
    G.arena = !!on; cv.width = on ? FW : GW; cv.height = on ? FH : GH; cx.imageSmoothingEnabled = false;
    if (on) { buildArena(); G.parts = []; }
  }
  function renderArena() {
    const sp = buildSprites(), A = buildArena();
    if (!sp.shared) { sp.shared = deepBowl(160, 40); sp.homes = { me: commBowl('me'), tr: commBowl('tr') }; }
    cx.save();
    if (G.shake > 0) cx.translate(Math.round((Math.random() - 0.5) * 3), Math.round((Math.random() - 0.5) * 3));
    cx.drawImage(A.img, 0, 0); drawStars(A.stars, G.t);
    const F = G.feast; if (F && (F.auroraT > 0 || (F.ev && F.ev.kind === 'aurora'))) drawAurora(Math.min(1, F.auroraT / 3 + 0.2), G.t);
    LANTERNS.forEach(([x, y], i) => {   // paper lanterns on a string, swaying a little
      const col = ['#ffd36a', '#f0918a', '#ffd36a', '#8fe0f0'][i % 4], sw = Math.round(Math.sin(G.t * 1.6 + i * 0.9) * 0.8);
      glowAt(cx, x + sw, y + 5, 19, col, 0.62 + Math.sin(G.t * 6 + i * 1.7) * 0.08);
      rect(x, y, 1, 2, '#1a1410'); rect(x - 3 + sw, y + 2, 7, 8, '#1a1410'); rect(x - 2 + sw, y + 3, 5, 6, col); rect(x - 1 + sw, y + 4, 2, 4, '#ffffff'); rect(x - 2 + sw, y + 8, 5, 1, '#9c6d16'); rect(x + sw, y + 10, 1, 2, '#c8352e');
    });
    drawArena(sp);
    for (let i = 0; i < 90; i++) {   // gentle snowfall
      const a = (i * 0.618034) % 1, b = (i * 0.7548777) % 1, near = i % 3 === 0, v = near ? 22 : 12, y = (b * FH + G.t * v) % (FH + 10) - 5;
      const x = (a * FW + Math.sin(G.t * 0.7 + i) * (near ? 6 : 3) + G.t * 4) % FW; rect(x, y, near ? 2 : 1, near ? 2 : 1, near ? '#ffffff' : '#d9e2e8');
    }
    G.parts.forEach(p => p.sprite ? spr(cx, p.sprite, p.x, p.y) : rect(p.x, p.y, p.size || 1, p.size || 1, p.col));
    if (G.fade > 0) { cx.globalAlpha = Math.min(1, G.fade); cx.fillStyle = '#000'; cx.fillRect(0, 0, FW, FH); cx.globalAlpha = 1; }
    drawTrans();
    cx.restore();
    followSays();
  }
  // Helper trips. Each helper on screen loops: scoop at the bowl, carry to its side’s bowl, toss it in, walk back. Stateless: the
  // position comes from the clock, so nothing needs saving. Which helpers appear, how many, on which lane and how fast:
  //   [side, helper index, most shown, lane foot y (or 'fly'), seconds per trip]
  const TRIPS = [
    ['me', H.lunch, 3, 262, 5.8], ['me', H.baron, 2, 262, 7.0], ['tr', T.keto, 3, 262, 6.0], ['tr', T.smoothie, 2, 262, 5.6], ['tr', T.oatmilk, 1, 262, 7.6],   // back lane
    ['me', H.cantina, 3, 291, 5.0], ['me', H.wizard, 2, 291, 6.0], ['tr', T.komle, 2, 291, 5.2], ['tr', T.denier, 2, 291, 5.4], ['tr', T.avocado, 2, 291, 4.8],
    ['me', H.elf, 5, 320, 3.8], ['me', H.bestemor, 3, 320, 4.2], ['tr', T.devil, 6, 336, 2.5], ['tr', T.juice, 2, 320, 3.4],   // front, quick
    ['me', H.spoon, 6, 'fly', 2.6], ['tr', T.poke, 3, 'fly', 4.0], ['tr', T.ghost, 2, 'fly', 5.0],   // flyers
  ];
  const lerp = (a, b, u) => a + (b - a) * u, ease = u => u * u * (3 - 2 * u);
  function blob(x, y, gold) { rect(x - 3, y - 2, 6, 4, '#1a1410'); rect(x - 2, y - 3, 4, 1, '#1a1410'); rect(x - 2, y - 1, 4, 2, gold ? '#f3c94a' : '#e6d8b0'); rect(x - 1, y - 2, 2, 1, gold ? '#ffe08a' : '#f6efe2'); }
  function tossArc(x0, y0, x1, y1, u, hgt) { return [lerp(x0, x1, u), lerp(y0, y1, u) - Math.sin(u * Math.PI) * hgt]; }
  function drawArena(sp) {
    const F = G.feast, fs = sp.feast, t = G.t, me = F ? F.me : newSide(HELPERS.length), tr = F ? F.tr : newSide(TROLL_HELPERS.length);
    const pf = Math.min(1, me.eaten / FEAST_GOAL), tf = Math.min(1, tr.eaten / FEAST_GOAL), live = G.mode === 'feast' && F && !F.cameo && !G.paused;
    const won = G.mode === 'feastwon', lost = G.mode === 'feastlost', bo = F && F.ev && F.ev.kind === 'grab' ? Math.round(F.ev.off) : 0;
    const mouth = { me: homeTop('me', pf), tr: homeTop('tr', tf) }, fills = { me: pf, tr: tf };
    const sides = { me, tr }, frames = { me: fs.me, tr: fs.tr };
    const fr = (k, f2) => f2[Math.floor(t * 3 + k * 0.37) % 2];
    // trips: collect ground walkers by lane so they can be drawn back to front with the big pieces
    const draws = [], flyers = [];
    TRIPS.forEach(([side, i, cap, lane, per]) => {
      const n = Math.min(sides[side].own[i], cap); if (!n) return;
      const left = side === 'me', [mx, my] = mouth[side];
      for (let k = 0; k < n; k++) {
        const P = per * (1 + (k % 3) * 0.08), u = live || won || lost ? ((t + k * P / n + i * 0.7) / P) % 1 : 0.95 + k * 0.01;
        if (lane === 'fly') { flyers.push({ side, i, k, u, mx, my, left }); continue; }
        const rimX = left ? (AR.rimL + bo) + (lane < 280 ? 20 : lane < 300 ? 8 : 0) : (AR.rimR + bo) - (lane < 280 ? 20 : lane < 300 ? 8 : 0), slugX = homeEdge(side);
        let x, carry = false, toss = -1, fwd;
        if (u < 0.42) { x = lerp(rimX, slugX, ease(u / 0.42)); carry = true; fwd = !left; }
        else if (u < 0.5) { x = slugX; toss = (u - 0.42) / 0.08; fwd = !left; }
        else if (u < 0.92) { x = lerp(slugX, rimX, ease((u - 0.5) / 0.42)); fwd = left; }
        else { x = rimX; fwd = left; }
        // a sprite's own facing: Pip's helpers face right as drawn, the troll's are drawn flipped (facing left)
        const f = fr(k, frames[side][i]), img = fwd ? f : flipCache(f), y = lane + (k % 2) * 3;
        draws.push({ y, fn: () => {
          shadow(x, y, 14, 0.24); spr(cx, img, x, y - (u < 0.92 && u > 0 ? Math.abs(Math.round(Math.sin(u * 60) * 1)) : 0));
          if (carry) blob(x, y - (side === 'tr' && i === 0 ? 16 : 24));
          if (toss >= 0) { const [bx, by] = tossArc(x, y - 22, mx, my, toss, 12); blob(bx, by); }
        } });
      }
    });
    // the big pieces, in depth order with the walkers
    const tFrame = won ? sp.troll.sad : lost ? sp.troll.happy : live && F.trollFrame ? sp.troll.up : sp.troll.down;
    draws.push({ y: AR.troll[1], fn: () => { shadow(AR.troll[0] + 4, AR.troll[1] - 1, 92, 0.34); spr(cx, tFrame, AR.troll[0], AR.troll[1]); } });
    for (const side of ['me', 'tr']) draws.push({ y: AR.home[side][1], fn: () => drawHome(sp, side, fills[side], t, (side === 'me' ? won : lost) ? Math.abs(Math.round(Math.sin(t * 8) * 2)) : 0) });
    let ps = sp.pipEat[0];
    if (live) ps = F.eatAnim > 0 ? sp.pipEat[1] : sp.pipEat[0]; else if (lost) ps = sp.pipSad; else if (won) ps = sp.pipCheer;
    draws.push({ y: AR.pip[1], fn: () => { shadow(AR.pip[0], AR.pip[1], 22); spr(cx, ps, AR.pip[0], AR.pip[1] - (won ? Math.abs(Math.round(Math.sin(t * 10) * 3)) : 0)); } });
    draws.push({ y: AR.bowl[1], fn: () => { shadow(AR.bowl[0] + bo, AR.bowl[1] + 1, 128, 0.36); stump(AR.bowl[0] + bo, AR.bowl[1], 84, 8); bigBowl(sp.shared, AR.bowl[0] + bo, AR.bowl[1] - 7, bowlLeft(pf, tf)); } });
    // the sky and the back: the facility pumps porridge down a pipe to Pip's bowl, God Santa ladles from his cloud
    if (me.own[H.facility]) {
      shadow(200, 248, 40); glowAt(cx, 200, 236, 22, '#ffd36a', 0.4); spr(cx, fr(0, fs.me[H.facility]), 200, 248);
      if (Math.random() < 0.08) G.parts.push({ x: 207 + Math.random() * 2, y: 216, vx: (Math.random() - 0.5) * 6, vy: -12, g: -4, life: 1.8, col: '#d9e2e8' });
    }
    if (me.own[H.excavator]) draws.push({ y: 262, fn: () => { shadow(290, 262, 42); spr(cx, fr(0, fs.me[H.excavator]), 290, 262); } });
    if (tr.own[T.kraken]) draws.push({ y: 272, fn: () => spr(cx, fr(0, fs.tr[T.kraken]), 448, 272 + Math.round(Math.sin(t * 1.3) * 2)) });
    const shakers = Math.min(me.own[H.shaker], 3), shakeAt = k => [40 + k * 34, 126 - (k % 2) * 12 + Math.round(Math.sin(t * 2 + k) * 2)];
    for (let k = 0; k < shakers; k++) { const [x, y] = shakeAt(k); spr(cx, fs.me[H.shaker][Math.floor(t * 8 + k) % 2], x + (Math.floor(t * 8 + k) % 2 ? 1 : -1), y);
      if (live && Math.random() < 0.5) G.parts.push({ x: x + (Math.random() - 0.5) * 10, y: y - 28, vx: (Math.random() - 0.5) * 8, vy: 20 + Math.random() * 20, g: 30, life: 1.2, col: Math.random() < 0.6 ? '#a0522d' : '#6b4a2a' }); }
    draws.sort((a, b) => a.y - b.y).forEach(d => d.fn());
    if (live && me.own[H.excavator]) for (let k = 0; k < 3; k++) { const u = (t * 0.7 + k / 3) % 1, [x, y] = tossArc(307, 236, mouth.me[0], mouth.me[1], u, 40); blob(x, y); }
    if (live && tr.own[T.kraken]) for (let k = 0; k < 2; k++) { const u = (t * 0.6 + k / 2) % 1, [x, y] = tossArc(436, 244, mouth.tr[0], mouth.tr[1], u, 30); blob(x, y); }
    if (live && shakers) for (let k = 0; k < 2 + shakers; k++) { const u = (t * 0.9 + k * 0.29) % 1, [x0, y0] = shakeAt(k % shakers); blob(lerp(x0, mouth.me[0] + (k % 3 - 1) * 14, u), lerp(y0 - 26, mouth.me[1], u * u), false); }
    if (me.own[H.facility]) for (let k = 0; k < 2; k++) { const u = ((t * 0.8 + k * 0.5) % 1); if (live) { const [x, y] = tossArc(186, 234, mouth.me[0], mouth.me[1], u, 16); blob(x, y); } }
    for (let k = 0; k < Math.min(me.own[H.cuisine], 3); k++) {   // Destined Cuisine pots float above Pip's bowl and pour into it
      const px = 70 + k * 40, py = 160 + Math.round(Math.sin(t * 2 + k) * 2);
      spr(cx, fr(k, fs.me[H.cuisine]), px, py);
      if (live) for (let d = 0; d < 3; d++) { const u = (t * 1.5 + d / 3 + k * 0.3) % 1; blob(lerp(px + 8, mouth.me[0], u), lerp(py - 8, mouth.me[1], u) - Math.sin(u * Math.PI) * 10); }
    }
    const santaY = F && F.cameo ? Math.round(F.cameo.y) : 128 + Math.round(Math.sin(t * 1.4) * 2);
    if (me.own[H.santa] || (F && F.cameo)) {
      spr(cx, fs.me[H.santa][0], 276, santaY);
      if (live) for (let d = 0; d < 2; d++) { const u = (t * 0.6 + d * 0.5) % 1; const [x, y] = tossArc(290, santaY - 20, mouth.me[0], mouth.me[1], u, 6); blob(x, y, true); }
    }
    // flyers: spoons hop scoops over, Poke-Bowl Demons swoop down from the sky
    flyers.forEach(({ side, i, k, u, mx, my, left }) => {
      const f = fr(k, frames[side][i]), rimX = left ? (AR.rimL + bo) + 18 + k * 6 : (AR.rimR + bo) - 18 - k * 6, rimY = 288, hgt = side === 'me' ? 40 + (k % 3) * 10 : 90 + k * 12;
      let x, y, carry = u < 0.5;
      if (u < 0.5) [x, y] = tossArc(rimX, rimY, mx + (left ? 4 : -4), my - 6, u / 0.5, hgt);
      else [x, y] = tossArc(mx + (left ? 4 : -4), my - 6, rimX, rimY, (u - 0.5) / 0.5, hgt);
      const toward = u < 0.5 ? !left : left;
      spr(cx, toward ? f : flipCache(f), x, y);
      if (carry) blob(x, y - (side === 'me' ? 15 : 20));
    });
    // Pip's own spoonfuls (clicks) and the troll's: flung from the bowl into each side’s bowl
    if (F && F.flings) F.flings.forEach(fl => { const [x0, y0] = fl.side === 'me' ? [AR.pip[0] + 10, AR.pip[1] - 34] : [AR.troll[0] - 34, AR.troll[1] - 52]; const [x, y] = tossArc(x0, y0, mouth[fl.side][0], mouth[fl.side][1], Math.min(1, fl.t / fl.T), fl.side === 'me' ? 26 : 14); blob(x, y); });
    if (F && !won && !lost) drawEvents(sp, F, t, mouth);
    // golden bowl
    if (F && F.gold && (F.gold.t < 7 || Math.floor(t * 8) % 2)) {
      const g = F.gold, gl = 0.3 + Math.sin(t * 6) * 0.15, cy = g.y - 7;
      glowAt(cx, g.x, cy, 30, '#ffe08a', 0.55 + gl);
      spr(cx, fs.gold, g.x, g.y + Math.round(Math.sin(t * 4) * 2)); if (Math.random() < 0.2) G.parts.push({ x: g.x + (Math.random() - 0.5) * 20, y: g.y - 6, vx: 0, vy: -10, g: 0, life: 0.5, col: '#fff3b8' });
    }
    if (F) {
      if (F.frenzy > 0) txt('FRENZY X3', 16, 80, Math.floor(t * 6) % 2 ? '#ffe14a' : '#ffffff');
      F.news.forEach(n => { cx.globalAlpha = Math.max(0, 1 - n.t / 1.6); txt(n.text.toUpperCase(), n.x, Math.round(n.y - n.t * 14), n.col); cx.globalAlpha = 1; });
    }
  }

  // ------------------------------------------------------------------ input
  function onKey(e) {
    if (!G.open) return;
    const k = e.key;
    if (panel && !panel.hidden && (e.target.tagName === 'INPUT')) { if (k === 'Escape') { e.preventDefault(); } e.stopPropagation(); return; }
    e.stopPropagation();
    if (k === 'Escape') { e.preventDefault(); if (G.mode === 'title') close(); else togglePause(); return; }
    AU.init();
    if (!panel.hidden) {
      if (k === 'Enter' || k === ' ') { e.preventDefault(); if (e.repeat) return; const f = document.activeElement, b = panel.contains(f) && f.classList.contains('pa-btn') ? f : panel.querySelector('.pa-btn'); if (b) b.click(); }
      return;
    }
    if ([' ', 'ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(k)) e.preventDefault();
    if (e.repeat) return;
    const lk = k.length === 1 ? k.toLowerCase() : k, bonking = G.scene === 2 && G.mode === 'play', fishing = G.scene === 1 && G.mode === 'play';
    if (k === 'ArrowRight' || lk === 'd' && !bonking) { G.keys.right = true; if (fishing) press('right'); }
    if (k === 'ArrowLeft' || lk === 'a' && !bonking) { G.keys.left = true; if (fishing) press('left'); }
    if (G.talk && (k === ' ' || k === 'Enter' || lk === 'x')) { e.preventDefault(); advanceTalk(); return; }
    if (G.mode === 'ending' && (k === 'Enter' || k === ' ')) { e.preventDefault(); finishEnding(); return; }
    if (G.mode === 'walk' && (k === ' ' || k === 'ArrowUp' || lk === 'w')) { G.keys.jump = true; press('jump'); return; }
    if (fishing && (k === 'ArrowDown' || lk === 's')) { press('duck'); return; }
    if (fishing && (k === 'ArrowUp' || lk === 'w')) { press('shoo'); return; }
    if (G.mode === 'feast' && '1234567890-='.includes(k) && k.length === 1) { feastBuy('1234567890-='.indexOf(k)); return; }
    if (G.mode === 'feast' && lk === 'g') { grabGold(); return; }
    if (lk === 'x') press(G.scene === 1 ? 'reel' : 'eat');
    if (k === ' ') { G.keys.act = true; press('act'); }
    if (G.scene === 2 && G.mode === 'play') { const m = { q: 0, w: 1, e: 2, r: 3, a: 4, s: 5, d: 6, f: 7, '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, '6': 5, '7': 6, '8': 7 }[k.toLowerCase()]; if (m !== undefined) press('hole' + m); }
  }
  function onKeyUp(e) {
    if (!G.open) return; const k = e.key;
    if (k === 'ArrowRight' || k === 'd' || k === 'D') G.keys.right = false;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') G.keys.left = false;
    if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') { G.keys.act = false; G.keys.jump = false; }
    if (k === 'x' || k === 'X') G.keys.reel = false;
  }
  function gamePos(e) { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; }
  function onCanvasDown(e) {
    e.preventDefault(); AU.init();
    if (G.talk) { advanceTalk(); return; }
    const [x, y] = gamePos(e); G.pointer = [x, y];
    if (G.mode === 'feast' && !G.paused) { if (!G.feast.cameo && eventClick(G.feast, x, y)) return; feastEat(); return; }
    if (G.mode !== 'play') return;
    if (G.scene === 1) {
      const m = G.lvl.mis; if (m && m.k === 'thief' && !m.flee && Math.abs(x - m.x) < 16) { shooThief(); return; }
      press('reel');
    }
    if (G.scene === 2) {
      let best = -1, bd = 1e9;
      HOLES.forEach(([hx, hy], k) => { const dx = Math.abs(x - hx), dy = y - hy; if (dx < 27 && dy > -40 && dy < 12) { const d = dx + Math.abs(dy + 14); if (d < bd) { bd = d; best = k; } } });
      if (best >= 0) bonk(best); else { G.lvl.swing = 0.15; G.lvl.mag = [x, y]; AU.sfx('whiff'); }
    }
  }
  function onCanvasMove(e) { if (G.mode === 'play' && G.scene === 2 && e.pointerType === 'mouse') { const [x, y] = gamePos(e); G.lvl.mag = [x, y]; } }

  // ------------------------------------------------------------------ update + render
  function burst(x, y, n, cols) { for (let i = 0; i < n; i++) G.parts.push({ x, y, vx: (Math.random() - 0.5) * 140, vy: -40 - Math.random() * 90, life: 0.8 + Math.random() * 0.4, col: cols[i % cols.length] }); }
  let last = 0, stepT = 0, raf = 0;
  function frame(ts) {
    if (!G.open) return;
    const dt = Math.min(0.05, (ts - (last || ts)) / 1000); last = ts;
    if (!G.paused) update(dt);
    render();
    raf = requestAnimationFrame(frame);
  }
  function update(dt) {
    G.t += dt;
    if (G.talk) { const T = G.talk; if (T.ch < T.full.length) { const n = Math.min(T.full.length, T.ch + dt * 55); if (Math.floor(n) > Math.floor(T.ch) && Math.floor(n) % 3 === 0) AU.sfx('talk'); T.ch = n; talkEl.querySelector('span').textContent = T.full.slice(0, Math.floor(T.ch)); } }
    if (G.scene === 1 && (G.mode === 'walk' || G.mode === 'play')) {
      G.skateT = (G.skateT === undefined ? 1.5 : G.skateT) - dt;
      const [x] = skater();
      if (G.skateT <= 0 && x > 30 && x < GW - 30 && !G.talk) { skaterShout(!G.skateFirstDone); G.skateFirstDone = true; G.skateT = 9 + Math.random() * 5; }
    }
    if (G.trans) { updateTrans(dt); G.parts.forEach(p => { p.life -= dt; }); G.parts = G.parts.filter(p => p.life > 0); return; }
    if (G.mode === 'walk' && !G.talk) walkPhysics(dt); else G.walking = false;
    if (G.mode === 'santa') updateSanta(dt);
    if (G.mode === 'count') {
      G.countT += dt;
      if (G.countT > 0.65) { G.countT = 0; G.countN--; if (G.countN > 0) { toast(String(G.countN)); AU.sfx('beep'); } else { toast('GO!', 600); AU.sfx('go'); G.mode = 'play'; G.attemptMs = 0; } }
    }
    if (G.mode === 'play') updateLevel(dt);
    if (G.mode === 'feast') updateFeast(dt);
    if (G.mode === 'ending') updateEnding(dt);
    else if (G.scene === 4) { if (Math.random() < dt * 6) G.parts.push({ x: 170 + Math.random() * 6, y: 112, vx: (Math.random() - 0.5) * 6, vy: -14, g: -4, life: 1.6, col: '#d9e2e8' }); }
    if (G.mode === 'title') { G.cam += dt * 14; }
    else if (G.mode !== 'walk' && G.scene < 3) { const want = SCENES[G.scene].len - GW; G.cam += (want - G.cam) * Math.min(1, dt * 5); if (Math.abs(want - G.cam) < 0.5) G.cam = want; }
    G.parts.forEach(p => { p.vy += (p.g !== undefined ? p.g : 160) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; if (p.onEnd && p.life <= 0) p.onEnd(); }); G.parts = G.parts.filter(p => p.life > 0);
    G.shake = Math.max(0, G.shake - dt);
  }
  function walkPhysics(dt) {
    const sc = SCENES[G.scene], W = WORLD[G.scene], ground = G.bg.ground;
    const dir = (G.keys.right ? 1 : 0) - (G.keys.left ? 1 : 0), oneWay = s => s.k === 'branch' || s.k === 'ledge';
    let nx = G.pipX + dir * 72 * dt;
    for (const s2 of W.solids) {
      if (oneWay(s2) || G.pipY <= s2.top + 0.5) continue;
      const L0 = s2.x - 7, R0 = s2.x + s2.w + 7;
      if (nx > L0 && nx < R0 && !(G.pipX > L0 && G.pipX < R0)) nx = G.pipX <= L0 ? L0 : R0;
    }
    G.pipX = Math.max(16, Math.min(sc.stop, nx));
    if (dir) G.face = dir;
    G.jumpBuf = Math.max(0, (G.jumpBuf || 0) - dt);
    if (G.jumpBuf > 0 && G.onGround) { G.vy = -235; G.onGround = false; G.jumpBuf = 0; AU.sfx('jump'); }
    G.vy += 620 * dt; let ny = G.pipY + G.vy * dt;
    const overGap = W.gaps.some(g => G.pipX > g.x + 3 && G.pipX < g.x + g.w - 3);
    let surf = overGap ? 1e9 : ground;
    for (const s2 of W.solids) if (G.pipX > s2.x - 5 && G.pipX < s2.x + s2.w + 5 && s2.top >= G.pipY - 0.5) surf = Math.min(surf, s2.top);
    if (G.vy >= 0 && ny >= surf) { ny = surf; G.vy = 0; if (!G.onGround && surf < 1e8) { AU.sfx('step'); G.pipY = ny; puff(6); } G.onGround = true; if (!overGap) G.safeX = G.pipX; } else G.onGround = false;
    G.pipY = ny;
    if (G.pipY > ground + 26) {   // fell through a gap: splash and try again
      AU.sfx(G.scene === 1 ? 'splash' : 'thunk'); for (let i = 0; i < 10; i++) G.parts.push({ x: G.pipX - G.cam, y: ground, vx: (Math.random() - 0.5) * 80, vy: -60 - Math.random() * 50, life: 0.6, col: G.scene === 1 ? '#bfe4f7' : '#8a7d60' });
      pipSays(G.scene === 1 ? 'Brrr! Cold!' : 'Oof!'); G.pipX = Math.max(16, G.safeX - 14); G.pipY = ground; G.vy = 0; G.onGround = true;
    }
    G.walking = !!dir && G.onGround && G.pipX < sc.stop;
    if (G.walking) { stepT += dt; if (stepT > 0.28) { stepT = 0; AU.sfx('step'); puff(2); } }
    G.cam = Math.max(0, Math.min(sc.len - GW, G.pipX - 110));
    // secrets
    W.secrets.forEach((c, i) => {
      const key = G.scene + ':' + i; if (G.got[key]) return;
      if (c.hide && !G.reveal[key]) { if (Math.abs(G.pipX - c.x) < 10) { G.reveal[key] = { t: 0 }; AU.sfx(c.hide === 'bush' ? 'whiff' : 'thunk'); } return; }
      if (c.hide) { const r = G.reveal[key]; r.t += dt; if (r.t > 0.5) collect(key, c); return; }
      if (Math.abs(G.pipX - c.x) < 9 && Math.abs(G.pipY - 18 - c.y) < 18) collect(key, c);
    });
    if (G.pipX >= sc.stop && G.onGround) { G.walking = false; G.keys.right = false; arrive(); }
  }
  function puff(n) { for (let i = 0; i < n; i++) G.parts.push({ x: G.pipX - G.cam + (Math.random() - 0.5) * 12, y: G.pipY - 1, vx: (Math.random() - 0.5) * 34, vy: -10 - Math.random() * 16, g: 70, life: 0.35, col: G.scene === 2 ? '#8d7690' : '#e8f6fc' }); }
  function collect(key, c) {
    G.got[key] = true; G.found = (G.found || 0) + 1; AU.sfx('secret'); walkHud();
    burst(c.x - G.cam, c.y - 6, 16, ['#ffe08a', '#ffffff', '#f3c94a']);
    toast(G.found >= SECRETS_TOTAL ? `★ All ${SECRETS_TOTAL} secret coins!` : `★ Secret coin ${G.found}/${SECRETS_TOTAL}`, 1600, true);
  }
  function drawWorld(front) {
    const W = WORLD[G.scene]; if (!W || G.mode === 'title') return;
    const gy = G.bg.ground, X = x => Math.round(x - G.cam), on = (x, w) => x > -w - 40 && x < GW + 40;
    if (!front) {
      W.gaps.forEach(g => { const x = X(g.x); if (on(x, g.w)) drawGap(x, g.w); });
      W.solids.forEach(s2 => { const x = X(s2.x); if (on(x, s2.w)) spr(cx, prop(s2.k, s2.w, gy - s2.top), x, s2.top); });
      if (W.snowman) { const x = X(W.snowman.x), knocked = G.reveal[G.scene + ':1'];
        shadow(x, gy, 22); spr(cx, prop('snowman', 0, 38, knocked ? 1 : 0), x, gy - 38);
        if (knocked) { const t = Math.min(1, knocked.t / 0.5); rect(x + 5 + t * 14, gy - 5, 7, 5, '#e8f6fc'); rect(x + 6 + t * 14, gy - 6, 5, 7, '#e8f6fc'); rect(x + 9 + t * 14, gy - 2, 3, 2, '#b4c4e2'); rect(x + 24, gy - 4, 6, 4, '#3a2a1e'); rect(x + 22, gy - 1, 10, 1, '#3a2a1e'); } }
    }
    // secret coins (plain ones bob; hidden ones pop out of their hiding place)
    if (!front) W.secrets.forEach((c, i) => {
      const key = G.scene + ':' + i; if (G.got[key]) return; const sp = buildSprites();
      if (c.hide) { const r = G.reveal[key]; if (r) { glowAt(cx, X(c.x), c.y - 12 - Math.min(1, r.t / 0.3) * 18, 16, '#ffd36a', 0.6); spr(cx, sp.secret[Math.floor(G.t * 8) % 2], X(c.x), c.y - 6 - Math.min(1, r.t / 0.3) * 18); } return; }
      const y = c.y + Math.round(Math.sin(G.t * 3 + i) * 2); glowAt(cx, X(c.x), y - 6, 16, '#ffd36a', 0.5 + Math.sin(G.t * 4 + i) * 0.12);
      spr(cx, sp.secret[Math.floor(G.t * 4) % 2], X(c.x), y);
    });
    if (front && W.bushes) W.bushes.forEach(b => {
      const x = X(b.x), shake = W.secrets.some((c, i) => c.hide === 'bush' && c.x === b.x && G.reveal[G.scene + ':' + i] && G.reveal[G.scene + ':' + i].t < 0.4) ? Math.round(Math.sin(G.t * 50)) : 0;
      if (on(x, 20)) spr(cx, prop('bush', 36, 17), x - 18 + shake, gy - 13);
      if (W.secrets.some(c => c.hide === 'bush' && c.x === b.x) && Math.floor(G.t * 1.2) % 3 === 0 && (G.t * 1.2) % 1 < 0.15) rect(x + 3, gy - 8, 1, 1, '#ffffff');
    });
  }
  function drawGap(x, w) {   // open water between ragged ice edges, or a bottomless crack in the cave floor
    const ice = G.scene === 1, y0 = ice ? 142 : 148, y1 = ice ? 168 : GH, jag = y => [0, 1, 1, 0, -1, 0, 1, 0, -1, -1][Math.floor(y / 3) % 10];
    for (let y = y0; y < y1; y++) {
      const u = (y - y0) / (y1 - y0), l = x + jag(y), r = x + w + jag(y + 5);
      if (ice) { rect(l, y, r - l, 1, u < 0.12 ? '#1a3a5c' : u < 0.5 ? '#16304f' : '#122640'); rect(l - 2, y, 2, 1, '#ffffff'); rect(r, y, 2, 1, '#e8f6fc'); rect(l, y, 1, 1, '#5f97c0'); }
      else { rect(l, y, r - l, 1, u < 0.2 ? '#1a1322' : '#0c080e'); rect(l - 1, y, 1, 1, u < 0.6 ? '#57465c' : '#33273f'); rect(r, y, 1, 1, u < 0.6 ? '#40314a' : '#2a2036'); if (y % 7 === 0 && u < 0.7) rect(l, y, 3, 2, '#33273f'); if (y % 9 === 4 && u < 0.7) rect(r - 3, y, 3, 2, '#2a2036'); }
    }
    if (ice) for (let k = 0; k < 4; k++) { const wy = y0 + 4 + k * 6, wx0 = x + 4 + ((G.t * 5 + k * 9) % Math.max(4, w - 12)); rect(wx0, wy + Math.round(Math.sin(G.t * 2 + k)), 6, 1, k % 2 ? '#24507a' : '#5f97c0'); }
    else { rect(x - 3, y0 - 1, 5, 1, '#8d7690'); rect(x + w - 1, y0 - 1, 5, 1, '#8d7690'); }
  }
  function layer(img, off) { let x = -(Math.round(off) % GW); if (x > 0) x -= GW; cx.drawImage(img, x, 0); cx.drawImage(img, x + GW, 0); }
  function line(x0, y0, x1, y1, col) {   // crisp 1px line
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let er = dx + dy; cx.fillStyle = col;
    for (let n = 0; n < 600; n++) { cx.fillRect(x0, y0, 1, 1); if (x0 === x1 && y0 === y1) break; const e2 = 2 * er; if (e2 >= dy) { er += dy; x0 += sx; } if (e2 <= dx) { er += dx; y0 += sy; } }
  }
  function rect(x, y, w, h, col) { cx.fillStyle = col; cx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function render() {
    if (G.arena) { renderArena(); return; }
    const sp = buildSprites(), bg = G.bg || buildForest(), cam = G.cam;
    cx.save();
    if (G.shake > 0) cx.translate(Math.round((Math.random() - 0.5) * 3), Math.round((Math.random() - 0.5) * 3));
    cx.drawImage(bg.far, 0, 0);
    if (bg.stars) drawStars(bg.stars, G.t);
    if (bg.aur) { cx.globalAlpha = 0.72 + Math.sin(G.t * 0.9) * 0.18; layer(bg.aur, cam * 0.05 + G.t * 4); cx.globalAlpha = 0.6 + Math.sin(G.t * 0.7 + 2) * 0.2; layer(bg.aur2, cam * 0.08 + 9000 - G.t * 3); cx.globalAlpha = 1; }
    if (bg.gems) bg.gems.forEach(([x, y, s, k], i) => glowAt(cx, x, y - 5, 17, k === 'v' ? '#9a7ae0' : '#4ab0c8', 0.42 + Math.sin(G.t * 1.6 + i * 1.9) * 0.16));
    if (bg.eyes) bg.eyes.forEach(([x, y], i) => { const u = (G.t * 0.23 + i * 0.37) % 1.6; if (u < 0.62 && !(u > 0.28 && u < 0.31)) { cx.globalAlpha = Math.min(1, u * 8, (0.62 - u) * 8); rect(x, y, 2, 1, '#ffe14a'); rect(x + 4, y, 2, 1, '#ffe14a'); cx.globalAlpha = 1; } });
    if (bg.back) layer(bg.back, cam * 0.2);
    if (bg.mid) layer(bg.mid, cam * 0.4);
    if (bg.lanterns) glows(bg.lanterns, cam * 0.4);
    if (bg.near) layer(bg.near, cam);
    if (bg.ice) {   // the northern lights mirrored in the ice
      cx.save(); cx.beginPath(); cx.rect(0, bg.ice[0], GW, bg.ice[1]); cx.clip(); cx.globalAlpha = 0.2 + Math.sin(G.t * 0.9) * 0.05; cx.translate(0, 206); cx.scale(1, -1); layer(bg.aur, cam * 0.05 + G.t * 4); cx.restore(); cx.globalAlpha = 1;
    }
    if (bg.glints) bg.glints.forEach(([x, y, ph], i) => { const sx = ((x - Math.round(cam)) % GW + GW) % GW, tw = Math.sin(G.t * 2.2 + ph); rect(sx, y, 2, 2, '#9c6d16'); rect(sx, y, 1, 1, '#f3c94a'); if (tw > 0.86) { rect(sx - 1, y, 4, 1, '#ffe08a'); rect(sx, y - 1, 1, 4, '#ffe08a'); } });
    if (bg.lamps) homeLamps(bg.lamps);
    const gy = bg.ground, wx = x => x - cam + (G.scene < 3 ? EOFF(G.scene) : 0);   // encounter props
    const pipSx = Math.round(G.pipX - cam);
    if (G.mode !== 'title' && G.scene < 4) drawWorld(false);
    if (G.mode === 'title') { shadow(70, gy, 20); spr(cx, sp.pipWalk[Math.floor(G.t * 7) % 4], 70, gy); }
    else if (G.scene === 4) drawEnding();
    else {
      const sc = G.scene, v = G.lvl;
      if (sc === 0) {
        const tx = wx(556);   // the troll waits at the end of the forest path with his bowl; the feast itself has its own arena
        shadow(tx + 4, gy, 84); spr(cx, sp.troll.down, tx, gy + 2);
        const bbx = Math.round(tx - 46); stump(bbx, gy, 18, 12); spr(cx, sp.bigBowl, bbx, gy - 11); porridge(bbx, gy - 11 - 11, 22, 1);
        const pbx = Math.round(wx(462)); stump(pbx, gy, 12, 9); spr(cx, sp.bowl, pbx, gy - 8); porridge(pbx, gy - 8 - 7, 12, 1);
      }
      if (sc === 1) {
        const holeX = wx(448), eh = wx(566);
        spr(cx, sp.iceHole, holeX, gy + 4); spr(cx, sp.iceHole, eh, gy + 4);
        const [sx, sy, sk] = skater();
        spr(cx, (Math.cos(sk * TAU) > 0 ? sp.elf : sp.elfL)[Math.floor(G.t * 4) % 2 ? 'rskateA' : 'rskateB'], sx, sy);
        const fishElf = (s2, x, y, dir) => {
          shadow(x, y, 13); spr(cx, s2, x, y); const hx = Math.round(x - s2.ax + (dir > 0 ? ELF_HAND[0] : s2.w - ELF_HAND[0])), hy = Math.round(y - s2.ay + ELF_HAND[1]);
          const rx = hx + dir * 9, ry = hy - 9; line(hx, hy, rx, ry, '#8a5c34'); line(rx, ry, eh + 2 - dir * 3, gy + 3, '#d9e2e8');
        };
        fishElf(v && v.elfCatch > 0 ? sp.elfL.rcheer : sp.elfL.rfish, eh + 16, gy + 1, -1);
        fishElf(sp.elf.gfish, eh - 22, gy + 2, 1);
        shadow(wx(602), gy + 6, 14); shadow(wx(386), gy + 6, 14); spr(cx, sp.bucket, wx(602), gy + 6); spr(cx, sp.bucket, wx(386), gy + 6);
        if (v) {
          for (let i = 0; i < Math.min(v.pip, 10); i++) rect(wx(386) - 4 + (i % 4) * 2, gy - 4 - Math.floor(i / 4), 2, 1, '#8a9a7a');
          for (let i = 0; i < Math.min(v.elves, 10); i++) rect(wx(602) - 4 + (i % 4) * 2, gy - 4 - Math.floor(i / 4), 2, 1, '#8a9a7a');
        }
      }
      if (sc === 2 && v) {
        for (let i = 0; i < Math.max(0, v.coins); i++) spr(cx, sp.coin[0], 14 + (i % 4) * 5, gy - Math.floor(i / 4) * 4 + 1);
        HOLES.forEach(([hx, hy], k) => {
          const h = v.holes[k]; spr(cx, sp.holeBack, hx, hy);
          if (h.st !== 'down') {
            let up = 1; if (h.st === 'rising') up = h.t / 0.15; if (h.st === 'falling') up = 1 - h.t / 0.15;
            const g = h.decoy ? sp.gob.decoy : h.st === 'hit' ? sp.gob.hit : h.st === 'grab' ? sp.gob.grab : sp.gob.up;
            const shake = h.st === 'up' && !h.decoy && h.t > h.up - 0.35 ? Math.round(Math.sin(G.t * 60)) : h.decoy && h.st === 'hit' ? Math.round(Math.sin(G.t * 50) * 2) : 0;
            cx.save(); cx.beginPath(); cx.rect(hx - 20, hy - 40, 40, 40 + 1); cx.clip();
            spr(cx, g, hx + shake, hy + 2 + Math.round((1 - up) * 24)); cx.restore();
            if (h.st === 'hit' && !h.decoy) for (let s = 0; s < 3; s++) { const a = G.t * 8 + s * 2.1; rect(hx + Math.cos(a) * 9, hy - 24 + Math.sin(a) * 3, 1, 1, '#ffe14a'); }
          }
          spr(cx, sp.holeFront, hx, hy);
        });
        v.flyCoins.forEach(f => { const [hx, hy] = HOLES[f.k], t = f.t / 0.5, x = 24 + (hx - 24) * t, y = gy - 8 + (hy - 30 - (gy - 8)) * t - Math.sin(t * Math.PI) * 30; spr(cx, sp.coin[Math.floor(G.t * 12) % 2], x, y); });
      }
      // Pip
      let ps;
      if (G.mode === 'walk' && !G.onGround) ps = G.face > 0 ? sp.pipJump : sp.pipJumpL;
      else if (G.mode === 'walk' && G.walking) ps = (G.face > 0 ? sp.pipWalk : sp.pipWalkL)[Math.floor(G.t * 9) % 4];
      else if (sc === 1 && v && (G.mode === 'play' || G.mode === 'count')) ps = v.stun > 0 ? sp.pipSad : v.duck > 0 ? sp.pipDuck : v.st === 'fight' ? sp.pipLean[v.lastDir < 0 ? 0 : v.lastDir > 0 ? 1 : (Math.floor(G.t * 4) % 2)] : v.st === 'finish' ? sp.pipReel : sp.pipFish;
      else if (sc === 2 && v && (G.mode === 'play' || G.mode === 'count')) ps = idlePip(sp);
      else if (G.mode === 'won' || G.mode === 'done') ps = sp.pipCheer;
      else if (G.mode === 'lost') ps = sp.pipSad;
      else ps = G.face > 0 ? idlePip(sp) : flipCache(idlePip(sp));
      const bob = G.mode === 'won' || G.mode === 'done' ? -Math.abs(Math.round(Math.sin(G.t * 10) * 3)) : 0;
      const footY = G.mode === 'walk' ? Math.round(G.pipY) : gy, air = Math.max(0, gy - footY);
      if (sc === 2 || sc === 0) glowAt(cx, pipSx + (G.face > 0 ? 11 : -11), footY - 7, sc === 2 ? 38 : 24, '#ffb84a', (sc === 2 ? 0.42 : 0.3) + Math.sin(G.t * 8) * 0.04);   // his lantern lights the way
      if (footY <= gy + 1) shadow(pipSx, G.mode === 'walk' && G.onGround ? footY : gy, Math.max(8, 20 - air * 0.16), Math.max(0.1, 0.3 - air * 0.003));
      spr(cx, ps, pipSx, footY + bob);
      if (G.mode !== 'title' && sc < 4) drawWorld(true);
      if (sc === 3 && G.mode === 'santa') drawSanta();
      if (sc === 1 && v) {
        const holeX = wx(448), fighting = v.st === 'fight' || v.st === 'finish', bend = v.st === 'fight' ? v.pull * 5 : 0;
        const hand = [pipSx + 10, gy - 12], tip = [pipSx + 26 + bend, gy - 33 + (fighting ? 6 : 0)];
        const bobY = v.st === 'bite' ? gy + 5 : fighting ? gy + 4 : gy + 2 + Math.round(Math.sin(G.t * 3));
        const tangled = v.mis && v.mis.k === 'tangle' && v.mis.tangled;
        line(hand[0], hand[1], tip[0], tip[1], '#8a5c34'); line(hand[0] + 1, hand[1], tip[0] + 1, tip[1], '#6b4a2a');
        if (tangled) { let lx = tip[0], ly = tip[1]; for (let k = 1; k <= 6; k++) { const nx2 = tip[0] + (holeX + 2 - tip[0]) * k / 6 + (k % 2 ? 4 : -4), ny2 = tip[1] + (bobY - tip[1]) * k / 6; line(lx, ly, nx2, ny2, '#d9e2e8'); lx = nx2; ly = ny2; } }
        else line(tip[0], tip[1], holeX + 2 + (v.st === 'fight' ? v.pull * 4 : 0), bobY, '#d9e2e8');
        if (v.st === 'wait' || v.st === 'bite') { rect(holeX + 1, bobY - 1, 3, 2, '#c8352e'); rect(holeX + 1, bobY - 1, 3, 1, '#ffffff'); }
        if (v.st === 'bite' && Math.floor(G.t * 8) % 2) txt('!', holeX - 1, gy - 22, '#ffe14a', 2);
        if (v.st === 'fight') {
          const good = v.lastDir === v.pull, col = good ? '#3ee0a0' : v.lastDir === 0 ? '#f6efe2' : '#f0918a', ax = holeX + 2, ay = gy - 40;
          for (let k = 0; k < 7; k++) rect(ax + (v.pull > 0 ? k : -k) - (v.pull > 0 ? 6 : -6), ay - (6 - k), 1, (6 - k) * 2 + 1, col);
          rect(v.pull > 0 ? ax - 16 : ax + 6, ay - 2, 10, 5, col); txt('PULL', ax - 7, ay + 9, col);
          const tc = v.tension > 0.75 ? '#f0918a' : v.tension > 0.45 ? '#ffd36a' : '#3ee0a0';
          bar(pipSx - 16, gy - 54, 32, v.tension, tc); txt('LINE', pipSx - 8, gy - 62, '#f6efe2');
          bar(holeX - 14, gy - 16, 28, v.stam, '#8fc6e0');
          rect(holeX - 6 + v.pull * 8, gy + 3, 10, 2, '#1c3f63');
        }
        if (v.st === 'finish') {
          spr(cx, sp.eel[Math.floor(G.t * 14) % 2], holeX + Math.round(Math.sin(G.t * 20) * 2), gy + 2 - Math.round((0.6 - v.stam) / 0.6 * 10));
          if (Math.floor(G.t * 6) % 2) txt('REEL!', holeX - 10, gy - 40, '#ffe14a', 2);
          bar(holeX - 14, gy - 16, 28, v.stam / 0.6, '#8fc6e0');
        }
        const m = v.mis;
        if (m && m.k === 'snowball' && m.t < m.hit) { const t = m.t / m.hit, sx0 = wx(566) - 22, sy0 = gy - 22, ex = pipSx + 2, ey = gy - 30, bx = sx0 + (ex - sx0) * t, by = sy0 + (ey - sy0) * t - Math.sin(t * Math.PI) * 50; rect(bx - 1, by - 1, 4, 4, '#ffffff'); rect(bx - 1, by + 2, 4, 1, '#c9e3f0'); }
        if (m && m.k === 'thief') { const th = m.flee ? sp.elfL.gsneak : sp.elf.gsneak; spr(cx, th, Math.round(m.x), gy + 4 - (m.flee ? 0 : Math.abs(Math.round(Math.sin(G.t * 6) * 2)))); if (m.stole && m.flee) spr(cx, sp.eel[0], Math.round(m.x), gy - 22); }
        v.flying.forEach(f => { const t = f.t / 0.7, x = holeX + (wx(386) - holeX) * t, y = gy - Math.sin(t * Math.PI) * 40; spr(cx, sp.eel[Math.floor(G.t * 10) % 2], x, y); });
      }
      if (sc === 2 && v && G.mode === 'play' && v.mag) spr(cx, sp.mag[v.swing > 0 ? 1 : 0], v.mag[0], v.mag[1]);
    }
    if (bg.fg) layer(bg.fg, cam * 1.35);
    if (bg.snow) snowfall(bg.snow, cam);
    if (bg.eyes) for (let i = 0; i < 14; i++) { const a = (i * 0.618) % 1, u = (G.t * 0.05 + (i * 0.755) % 1) % 1; cx.globalAlpha = Math.sin(u * Math.PI) * 0.45; let dx = (a * GW + Math.sin(G.t * 0.5 + i) * 9 - cam * 0.7) % GW; if (dx < 0) dx += GW; rect(dx, 124 - u * 90, 1, 1, '#ffd36a'); cx.globalAlpha = 1; }   // dust in the lantern light
    G.parts.forEach(p => p.sprite ? spr(cx, p.sprite, p.x, p.y) : rect(p.x, p.y, p.size || 1, p.size || 1, p.col));
    if (G.fade > 0) { cx.globalAlpha = Math.min(1, G.fade); cx.fillStyle = '#000'; cx.fillRect(0, 0, GW, GH); cx.globalAlpha = 1; }
    drawTrans();
    cx.restore();
    followSays();
  }
  function idlePip(sp) { const u = G.t % 3.6; return sp.pipIdles[u > 3.45 ? 3 : u > 2.2 && u < 3 ? 1 + Math.floor(u * 6) % 2 : 0]; }   // blinks, and wags his tail now and then
  function homeLamps(list) {
    for (let k = 0; k < 3; k++) for (let i = 0; i <= 28; i++) { const u = i / 28; rect(10 + k * 86 + u * 86, 97 + Math.sin(u * Math.PI) * 6, 3, 1, '#3a2a1e'); }
    list.forEach(([x, y], i) => { const col = ['#ffd36a', '#f0918a', '#8fe0f0'][i % 3]; glowAt(cx, x, y + 3, 11, col, 0.5 + Math.sin(G.t * 3 + i * 1.7) * 0.16); rect(x - 2, y + 1, 5, 6, '#1a1410'); rect(x - 1, y + 2, 3, 4, col); rect(x, y + 3, 1, 2, '#ffffff'); });
    glowAt(cx, 272, 111, 17, '#ffd36a', 0.4); glowAt(cx, 307, 111, 17, '#ffd36a', 0.4);
    for (let k = 0; k < 6; k++) { const u = (G.t * 0.16 + k / 6) % 1; cx.globalAlpha = (1 - u) * 0.5; const s = 2 + Math.round(u * 4); rect(306 + Math.sin(u * 5 + k) * 3 + u * 9, 58 - u * 36, s, s, '#b4c4e2'); cx.globalAlpha = 1; }   // chimney smoke
  }
  const flipped = new Map();
  function flipCache(s) { if (!flipped.has(s)) flipped.set(s, flip(s)); return flipped.get(s); }
  function glows(xs, off) {
    xs.forEach((x, i) => { for (const o of [0, GW, -GW]) { const sx = x + o - (off % GW); if (sx > -34 && sx < GW + 34) glowAt(cx, sx, 71, 30, '#ffb84a', 0.62 + Math.sin(G.t * 7 + i * 2) * 0.08); } });
  }
  function stump(x, y, w, h) {   // a sawn tree trunk: rings on top, bark lines, a shaded side
    const l = Math.round(x - w / 2); y = Math.round(y);
    rect(l - 1, y - h - 1, w + 2, h + 1, '#1a1410'); rect(l, y - h, w, h, '#6b4a2a'); rect(l + w * 0.7, y - h, w * 0.3, h, '#4a2f1c');
    rect(l, y - h, w, 2, '#d2c294'); rect(l + 2, y - h + 1, w - 4, 1, '#b29c80');
    for (let k = 3; k < w - 2; k += 6) rect(l + k, y - h + 3, 1, Math.max(1, h - 4 - (k % 4)), k % 12 === 3 ? '#8a5c34' : '#3a2a1e');
  }
  function porridge(x, top, w, left) {   // cream surface in a bowl whose sprite top is `top`
    left = Math.max(0, Math.min(1, left)); if (left <= 0) return;
    const rows = left > 0.66 ? 3 : left > 0.33 ? 2 : 1, ww = Math.round(w * (0.5 + left * 0.5));
    for (let r = 0; r < rows; r++) rect(x - ww / 2 + r, top + 3 - r + (3 - rows), ww - r * 2, 1, r ? '#e6d8b0' : '#d2c294');
    if (left > 0.85) rect(x - 2, top - 1, 4, 1, '#f3c94a');
  }
  function bar(x, y, w, f, col) { rect(x - 1, y - 1, w + 2, 5, '#1a1410'); rect(x, y, w, 3, '#3a2a1e'); rect(x, y, Math.round(w * Math.max(0, Math.min(1, f))), 3, col); }
  // tiny 3x5 pixel font for in-canvas labels
  const FONT = { A: 'fkf', B: 'vla', C: 'ehh', D: 'vhe', E: 'vlh', F: 'vkg', G: 'ehn', H: 'v4v', I: 'hvh', J: '2hu', K: 'v4r', L: 'v11', M: 'v8v',
    N: 'vcv', O: 'ehe', P: 'vk8', Q: 'ehd', R: 'vkb', S: 'tln', T: 'gvg', U: 'u1u', V: 's3s', W: 'v2v', X: 'r4r', Y: 'o7o', Z: 'jlp',
    '!': '0t0', '.': '010', '…': '111', '?': 'glo', ' ': '000', '0': 'vhv', '1': '9v1', '2': 'nlt', '3': 'llv', '4': 's4v', '5': 'tln', '6': 'vln',
    '7': 'gjs', '8': 'vlv', '9': 'tlv', '+': '4e4', '-': '444', "'": '0o0', '%': 'j4p', '/': '14g', '<': '4ah' };
  function txt(s, x, y, col, scale) {
    scale = scale || 1; s = String(s).toUpperCase(); let cx0 = Math.round(x);
    for (const ch of s) {
      const g = FONT[ch] || '000';
      for (let c = 0; c < 3; c++) { const bits = parseInt(g[c] || '0', 32); for (let r = 0; r < 5; r++) if (bits & (16 >> r)) { rect(cx0 + c * scale + 1, y + r * scale + 1, scale, scale, '#1a1410'); rect(cx0 + c * scale, y + r * scale, scale, scale, col); } }
      cx0 += 4 * scale;
    }
  }

  // ------------------------------------------------------------------ open / close
  function open(opts) {
    G.opts = opts || {}; if (G.opts.debug) Object.assign(global.PipAdventure, debugHooks);
    if (G.open) return; buildDom(); buildSprites();
    root.hidden = false; G.open = true; document.documentElement.style.overflow = 'hidden'; layout(); syncTop();
    AU.init(); toTitle(); last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
  }
  function close() {
    if (!G.open) return; feastExit(); G.open = false; AU.stopSong(); AU.suspend(); root.hidden = true; document.documentElement.style.overflow = '';
    hideTalk(); hidePanel(); if (G.opts.onClose) G.opts.onClose();
  }
  global.PipAdventure = { open, close };
  const debugHooks = { _G: G, _W: WORLD, _press: press, _trollStep: trollStep, _feastNew: feastNew, _HELPERS: HELPERS, _TROLL: TROLL_HELPERS, _event: k => startEvent(G.feast, k), _fiskPos: () => fiskPos(G.feast), _almondPos: () => almondPos(G.feast), _homeBox: homeBox, _raidY: raidY, _AR: AR, _buy: i => feastBuy(i), _buyUp: (i, j) => feastBuyUp(i, j), _talkNext: () => advanceTalk(), _click: (x, y) => { const F = G.feast; return !!(F && !F.cameo && eventClick(F, x, y)); },
    _tick: (sec, step) => { const st = step || 0.05; for (let k = 0; k < sec / st; k++) { if (!G.paused) update(st); } }, _hCost: hCost, _uCost: uCost, _fRate: fRate, _clickPow: clickPow, _win: () => { if (G.mode === 'play') endLevel(true); } };
})(window);
