// Build usmap.js, the outline map behind SnowStoke's snow map. Run once; the map rarely needs rebuilding.
//   npm pack us-atlas@3 && tar -xzf us-atlas-3.0.1.tgz      (state outlines from the US Census Bureau, ISC license)
//   node tools/usmap-build.js package/states-10m.json
// It projects the states (Albers equal-area; Alaska as an inset; Hawaii and the territories, which have
// no ski areas, are left out), simplifies the outlines to half a pixel, and writes usmap.js with the
// same projection as a function, so the app can place each resort on the map.
const fs = require("fs");
const path = require("path");

const src = process.argv[2];
if (!src) { console.error("usage: node tools/usmap-build.js <states-10m.json>"); process.exit(1); }
const topo = JSON.parse(fs.readFileSync(src, "utf8"));
const SKIP = new Set(["15", "60", "66", "69", "72", "78"]); // Hawaii, American Samoa, Guam, N. Mariana Is., Puerto Rico, US Virgin Is.
const W = 960, PAD = 12;

// Albers equal-area conic, y pointing up.
function albers(lon0, lat0, p1, p2) {
  const r = Math.PI / 180, s1 = Math.sin(p1 * r), s2 = Math.sin(p2 * r);
  const n = (s1 + s2) / 2, C = Math.cos(p1 * r) ** 2 + 2 * n * s1;
  const rho0 = Math.sqrt(C - 2 * n * Math.sin(lat0 * r)) / n;
  return (lon, lat) => {
    const rho = Math.sqrt(C - 2 * n * Math.sin(lat * r)) / n;
    const th = n * (lon - lon0) * r;
    return [rho * Math.sin(th), rho0 - rho * Math.cos(th)];
  };
}
const P48 = { lon0: -96, lat0: 37.5, p1: 29.5, p2: 45.5 };
const PAK = { lon0: -154, lat0: 58.5, p1: 55, p2: 65 };
const low48 = albers(P48.lon0, P48.lat0, P48.p1, P48.p2);
const alaska = albers(PAK.lon0, PAK.lat0, PAK.p1, PAK.p2);
const akLon = (lon) => (lon > 0 ? lon - 360 : lon);

// Decode the quantized, delta-encoded arcs to longitude/latitude.
const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
const arcs = topo.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
const arcOf = (i) => (i >= 0 ? arcs[i] : arcs[~i].slice().reverse());
const states = topo.objects.states.geometries.filter((g) => !SKIP.has(g.id));
const polysOf = (g) => (g.type === "Polygon" ? [g.arcs] : g.type === "MultiPolygon" ? g.arcs : []);

// Fit the lower 48 to the frame; Alaska goes in the lower-left corner at a reduced scale, like an atlas inset.
let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
for (const g of states) if (g.id !== "02") for (const poly of polysOf(g)) for (const ring of poly) for (const i of ring) for (const [lon, lat] of arcOf(i)) {
  const [x, y] = low48(lon, lat);
  minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
}
const k = (W - 2 * PAD) / (maxX - minX);
const H = Math.ceil((maxY - minY) * k + 2 * PAD);
const AK = { k: k * 0.36, x: 0, y: 0 };
{
  let ax0 = Infinity, ax1 = -Infinity, ay0 = Infinity, ay1 = -Infinity;
  for (const g of states) if (g.id === "02") for (const poly of polysOf(g)) for (const ring of poly) for (const i of ring) for (const [lon, lat] of arcOf(i)) {
    const [x, y] = alaska(akLon(lon), lat);
    ax0 = Math.min(ax0, x); ax1 = Math.max(ax1, x); ay0 = Math.min(ay0, y); ay1 = Math.max(ay1, y);
  }
  AK.x = PAD + 4 - ax0 * AK.k;          // left edge
  AK.y = H - PAD - 4 + ay0 * AK.k;      // bottom edge (y flips)
}
const T48 = { k, x: PAD - minX * k, y: PAD + maxY * k };
const proj = (id) => (lon, lat) => {
  if (id === "02") { const [x, y] = alaska(akLon(lon), lat); return [AK.x + x * AK.k, AK.y - y * AK.k]; }
  const [x, y] = low48(lon, lat); return [T48.x + x * T48.k, T48.y - y * T48.k];
};

// Douglas-Peucker in map pixels.
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = 0, at = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
      const d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
      if (d > best) { best = d; at = i; }
    }
    if (best > tol * tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// Simplify each arc once, so neighbouring states share the same border.
const TOL = 0.5;
const cache = new Map();
function arcPx(i, id) {
  const key = (id === "02" ? "ak" : "48") + ":" + (i >= 0 ? i : ~i);
  if (!cache.has(key)) cache.set(key, simplify(arcs[i >= 0 ? i : ~i].map(([lon, lat]) => proj(id)(lon, lat)), TOL));
  const a = cache.get(key);
  return i >= 0 ? a : a.slice().reverse();
}
const r1 = (v) => Math.round(v * 10) / 10;
function pathOf(g) {
  let d = "";
  for (const poly of polysOf(g)) for (const ring of poly) {
    let pts = [];
    for (const i of ring) { const a = arcPx(i, g.id); pts = pts.length ? pts.concat(a.slice(1)) : a.slice(); }
    pts = pts.map(([x, y]) => [r1(x), r1(y)]).filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
    if (pts.length < 4) continue;
    // Skip specks smaller than about a pixel.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 - x0 < 1.2 && y1 - y0 < 1.2) continue;
    let [px, py] = pts[0];
    d += `M${px} ${py}`;
    for (const [x, y] of pts.slice(1)) { d += `l${r1(x - px)} ${r1(y - py)}`; px = x; py = y; }
    d += "z";
  }
  return d.replace(/ -/g, "-");
}
const out = states.map((g) => ({ id: g.id, n: g.properties.name, d: pathOf(g) })).filter((s) => s.d).sort((a, b) => a.n.localeCompare(b.n));

const fmt = (o) => JSON.stringify(o);
const text = `/* SnowStoke outline map of the US (lower 48 and an Alaska inset), for the snow map.
   State outlines: US Census Bureau, via the us-atlas package (ISC license). Built by tools/usmap-build.js. */
(function (root) {
  "use strict";
  function albers(lon0, lat0, p1, p2) {
    const r = Math.PI / 180, s1 = Math.sin(p1 * r), s2 = Math.sin(p2 * r);
    const n = (s1 + s2) / 2, C = Math.cos(p1 * r) ** 2 + 2 * n * s1;
    const rho0 = Math.sqrt(C - 2 * n * Math.sin(lat0 * r)) / n;
    const f = (lon, lat) => { const rho = Math.sqrt(C - 2 * n * Math.sin(lat * r)) / n; const th = n * (lon - lon0) * r; return [rho * Math.sin(th), rho0 - rho * Math.cos(th)]; };
    // The inverse: the longitude and latitude of a projected point.
    f.inv = (x, y) => { const rho = Math.hypot(x, rho0 - y), th = Math.atan2(x, rho0 - y); return [lon0 + th / n / r, Math.asin(Math.max(-1, Math.min(1, (C - (rho * n) ** 2) / (2 * n)))) / r]; };
    return f;
  }
  const low48 = albers(${P48.lon0}, ${P48.lat0}, ${P48.p1}, ${P48.p2}), alaska = albers(${PAK.lon0}, ${PAK.lat0}, ${PAK.p1}, ${PAK.p2});
  const T48 = ${fmt(T48)}, AK = ${fmt(AK)};
  // Map position of a longitude/latitude, in the map's own units (w by h). Alaska (state "AK") uses the inset;
  // any other state never does, and with no state, a point far enough north and west counts as Alaska.
  function project(lon, lat, state) {
    if (state === "AK" || (!state && lat > 51 && lon < -129)) { const [x, y] = alaska(lon > 0 ? lon - 360 : lon, lat); return [AK.x + x * AK.k, AK.y - y * AK.k]; }
    const [x, y] = low48(lon, lat); return [T48.x + x * T48.k, T48.y - y * T48.k];
  }
  // The longitude and latitude at a map position: the inverse of project, in the Alaska inset when ak is true.
  function unproject(x, y, ak) {
    return ak ? alaska.inv((x - AK.x) / AK.k, (AK.y - y) / AK.k) : low48.inv((x - T48.x) / T48.k, (T48.y - y) / T48.k);
  }
  const M = { w: ${W}, h: ${H}, project, unproject, states: ${JSON.stringify(out)} };
  if (typeof module === "object" && module.exports) module.exports = M;
  else root.SnowUSMap = M;
})(typeof self !== "undefined" ? self : this);
`;
fs.writeFileSync(path.resolve(__dirname, "..", "usmap.js"), text);
console.log(`usmap.js: ${out.length} states, ${W}×${H}, ${(text.length / 1024).toFixed(1)} KB`);
