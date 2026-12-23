/* SnowStoke topographic map: when the snow map zooms in on a state or a mountain area, the USGS topo map
   (The National Map's "USGS Topo" base map, public domain) is drawn under it, on a canvas behind the map.
   The tiles are Web Mercator and the snow map is Albers, so each tile is warped into place: cut into a few
   triangles, each drawn with its own affine transform (fine enough to stay within a third of a pixel). */
(function (root) {
  "use strict";
  const BASE = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/";
  const CREDIT = "USGS The National Map";
  const CREDIT_URL = "https://www.usgs.gov/programs/national-geospatial-program/national-map";
  const url = (z, x, y) => `${BASE}${z}/${y}/${((x % 2 ** z) + 2 ** z) % 2 ** z}`;

  // Web Mercator tile coordinates and longitude/latitude.
  const lonOf = (x, z) => (x / 2 ** z) * 360 - 180;
  const latOf = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
  const xOf = (lon, z) => ((lon + 180) / 360) * 2 ** z;
  const yOf = (lat, z) => { const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; };
  // Cells per tile side, by zoom level, for a warp within a third of a pixel over the lower 48 and Alaska.
  const GRID = [11, 11, 11, 11, 11, 7, 5, 4, 3, 2, 2];
  const MIN_Z = 4, MAX_Z = 15, MAX_TILES = 64;

  // A state's outline box in map units, from its SVG path (M, L, H, V and Z, absolute or relative).
  function boxOf(d) {
    const t = d.match(/[MmLlHhVvZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
    let x = 0, y = 0, sx = 0, sy = 0, cmd = "M", x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < t.length;) {
      if (/[A-Za-z]/.test(t[i])) { cmd = t[i++]; if (cmd === "Z" || cmd === "z") { x = sx; y = sy; } continue; }
      const n = +t[i++];
      if (cmd === "M" || cmd === "L") { x = n; y = +t[i++]; } else if (cmd === "m" || cmd === "l") { x += n; y += +t[i++]; }
      else if (cmd === "H") x = n; else if (cmd === "h") x += n; else if (cmd === "V") y = n; else if (cmd === "v") y += n;
      if (cmd === "M" || cmd === "m") { sx = x; sy = y; cmd = cmd === "M" ? "L" : "l"; }
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    return [x0, y0, x1, y1];
  }

  // The affine transform taking three points to three others: [a, b, c, d, e, f] as the canvas takes it.
  function affine(s, t) {
    const dx1 = s[1][0] - s[0][0], dy1 = s[1][1] - s[0][1], dx2 = s[2][0] - s[0][0], dy2 = s[2][1] - s[0][1];
    const det = dx1 * dy2 - dx2 * dy1;
    const X1 = t[1][0] - t[0][0], Y1 = t[1][1] - t[0][1], X2 = t[2][0] - t[0][0], Y2 = t[2][1] - t[0][1];
    const a = (X1 * dy2 - X2 * dy1) / det, c = (X2 * dx1 - X1 * dx2) / det;
    const b = (Y1 * dy2 - Y2 * dy1) / det, d = (Y2 * dx1 - Y1 * dx2) / det;
    return [a, b, c, d, t[0][0] - a * s[0][0] - c * s[0][1], t[0][1] - b * s[0][0] - d * s[0][1]];
  }

  // One triangle of a tile: the image's triangle src drawn onto the canvas's triangle dst. The clip is grown
  // 0.6 px from the triangle's middle, so neighbors overlap and no hairline shows between them.
  function triangle(ctx, img, src, dst, cell) {
    const m = affine(src, dst), cx = (dst[0][0] + dst[1][0] + dst[2][0]) / 3, cy = (dst[0][1] + dst[1][1] + dst[2][1]) / 3;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    dst.forEach(([x, y], i) => {
      const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1, k = (l + 0.6) / l;
      if (i) ctx.lineTo(cx + dx * k, cy + dy * k); else ctx.moveTo(cx + dx * k, cy + dy * k);
    });
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    ctx.drawImage(img, cell[0], cell[1], cell[2], cell[3], cell[0], cell[1], cell[2], cell[3]);
    ctx.restore();
  }

  // A tile loader with a memory cache. get(z, x, y) gives the address of the tile's picture (a web address,
  // or a blob: address, which is let go once the picture has loaded); the loader gives the loaded picture.
  function loader(get) {
    const cache = new Map();
    return (z, x, y) => {
      const k = `${z}/${x}/${y}`;
      let p = cache.get(k);
      if (!p) {
        p = Promise.resolve().then(() => get(z, x, y)).then((src) => new Promise((resolve, reject) => {
          const img = new Image();
          img.decoding = "async";
          const done = () => { if (String(src).startsWith("blob:")) URL.revokeObjectURL(src); };
          img.onload = () => { done(); resolve(img); };
          img.onerror = () => { done(); reject(new Error("not a picture")); };
          img.src = src;
        }));
        p.catch(() => cache.delete(k));
        cache.set(k, p);
        if (cache.size > 400) cache.delete(cache.keys().next().value); // the browser's cache, or the app's folder, keeps the rest
      }
      return p;
    };
  }

  // The layer for one snow map. map: SnowUSMap; svg: the map; canvas: behind the map, the same size;
  // load: a loader as above; onShow(on): the terrain appeared (true) or was taken away (false).
  function create({ map, svg, canvas, load, onShow }) {
    const M = map;
    const parts = { "48": M.states.filter((s) => s.id !== "02"), AK: M.states.filter((s) => s.id === "02") };
    const clip = {}, boxes = {};
    for (const [k, list] of Object.entries(parts)) {
      clip[k] = new Path2D(list.map((s) => s.d).join(""));
      boxes[k] = list.map((s) => boxOf(s.d));
    }
    let token = 0, shownFor = null, showing = false, timer = 0;

    // The tiles at zoom z that cover the part of the map in view and touch a state's outline box.
    function tilesFor(view, z, k) {
      const ak = k === "AK";
      let lo0 = Infinity, lo1 = -Infinity, la0 = Infinity, la1 = -Infinity;
      for (let i = 0; i <= 8; i++) {
        for (const [u, v] of [[i / 8, 0], [i / 8, 1], [0, i / 8], [1, i / 8]]) {
          const [lon, lat] = M.unproject(view[0] + u * view[2], view[1] + v * view[3], ak);
          lo0 = Math.min(lo0, lon); lo1 = Math.max(lo1, lon); la0 = Math.min(la0, lat); la1 = Math.max(la1, lat);
        }
      }
      const out = [], n = 2 ** z;
      const ya = Math.max(0, Math.floor(yOf(la1, z))), yb = Math.min(n - 1, Math.floor(yOf(la0, z)));
      for (let y = ya; y <= yb; y++) {
        for (let x = Math.floor(xOf(lo0, z)); x <= Math.floor(xOf(lo1, z)); x++) {
          let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
          for (const [u, v] of [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]]) {
            const p = M.project(lonOf(x + u, z), latOf(y + v, z), k);
            a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]);
          }
          if (c < view[0] || a > view[0] + view[2] || d < view[1] || b > view[1] + view[3]) continue;
          if (!boxes[k].some((q) => !(c < q[0] || a > q[2] || d < q[1] || b > q[3]))) continue;
          out.push({ z, x, y, cx: (a + c) / 2, cy: (b + d) / 2 });
        }
      }
      return out;
    }

    function drawTile(ctx, t, img, k, px) {
      const g = GRID[t.z] || 1, pts = [];
      for (let j = 0; j <= g; j++) {
        for (let i = 0; i <= g; i++) pts.push(px(M.project(lonOf(t.x + i / g, t.z), latOf(t.y + j / g, t.z), k)));
      }
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, du = iw / g, dv = ih / g;
      ctx.save();
      px.toMap(ctx);
      ctx.clip(clip[k]);
      for (let j = 0; j < g; j++) {
        for (let i = 0; i < g; i++) {
          const A = pts[j * (g + 1) + i], B = pts[j * (g + 1) + i + 1], C = pts[(j + 1) * (g + 1) + i], D = pts[(j + 1) * (g + 1) + i + 1];
          const u0 = i * du, v0 = j * dv, u1 = u0 + du, v1 = v0 + dv;
          const sx = Math.max(0, u0 - 1), sy = Math.max(0, v0 - 1), cell = [sx, sy, Math.min(iw, u1 + 1) - sx, Math.min(ih, v1 + 1) - sy];
          triangle(ctx, img, [[u0, v0], [u1, v0], [u0, v1]], [A, B, C], cell);
          triangle(ctx, img, [[u1, v1], [u0, v1], [u1, v0]], [D, C, B], cell);
        }
      }
      ctx.restore();
    }

    // Draw the terrain for the part of the map in view now. st: the state zoomed into (its projection).
    function show(st) {
      const my = ++token, k = st === "AK" ? "AK" : "48", ak = k === "AK";
      const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
      if (!r.width || !r.height || !vb || !vb.width) return;
      shownFor = st;
      const view = [vb.x, vb.y, vb.width, vb.height], dpr = Math.min(root.devicePixelRatio || 1, 2);
      const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
      const sc = Math.min(W / view[2], H / view[3]), ox = (W - view[2] * sc) / 2, oy = (H - view[3] * sc) / 2;
      const px = (p) => [ox + (p[0] - view[0]) * sc, oy + (p[1] - view[1]) * sc];
      px.toMap = (ctx) => ctx.setTransform(sc, 0, 0, sc, ox - view[0] * sc, oy - view[1] * sc);
      // The zoom level whose pixels are about the size of the screen's (rounding up past 0.3 of a level).
      const [lon, lat] = M.unproject(view[0] + view[2] / 2, view[1] + view[3] / 2, ak);
      const pa = M.project(lon, lat - 0.05, k), pb = M.project(lon, lat + 0.05, k);
      const metersPerPx = 11119.5 / Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) / sc;
      let z = Math.max(MIN_Z, Math.min(MAX_Z, Math.ceil(Math.log2((156543.034 * Math.cos((lat * Math.PI) / 180)) / metersPerPx) - 0.3)));
      let list = tilesFor(view, z, k);
      while (list.length > MAX_TILES && z > MIN_Z) list = tilesFor(view, --z, k);
      const mid = [view[0] + view[2] / 2, view[1] + view[3] / 2];
      list.sort((p, q) => Math.hypot(p.cx - mid[0], p.cy - mid[1]) - Math.hypot(q.cx - mid[0], q.cy - mid[1]));
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      let drawn = 0;
      for (const t of list) {
        load(t.z, t.x, t.y).then((img) => {
          if (my !== token) return;
          drawTile(ctx, t, img, k, px);
          if (!drawn++) { canvas.classList.add("on"); if (!showing) { showing = true; onShow?.(true); } }
        }, () => {});
      }
    }

    // Take the terrain away: faded out while the map glides (keep: the map stays dressed for it), or for good.
    function hide(keep) {
      token++;
      clearTimeout(timer);
      canvas.classList.remove("on");
      if (!keep) { shownFor = null; if (showing) { showing = false; onShow?.(false); } }
    }

    // Draw again when the map changes size.
    if (root.ResizeObserver) {
      const ro = new ResizeObserver(() => {
        if (!svg.isConnected) { ro.disconnect(); return; }
        if (shownFor == null || !canvas.classList.contains("on")) return;
        clearTimeout(timer);
        timer = setTimeout(() => { if (shownFor != null) show(shownFor); }, 150);
      });
      ro.observe(svg);
    }
    return { show, hide };
  }

  const T = { create, loader, url, CREDIT, CREDIT_URL };
  if (typeof module === "object" && module.exports) module.exports = T;
  else root.SnowTopo = T;
})(typeof self !== "undefined" ? self : this);
