"use strict";
// A small reader for one-band GeoTIFF grids, such as NOAA's National Snowfall Analysis. No packages needed.
// Reads strips or tiles; no compression, LZW, Deflate or PackBits; the horizontal and floating-point
// predictors; 8- to 64-bit integers and floats; little- or big-endian files and BigTIFF.
// Georeferencing: a tie point with a pixel size, or a transformation matrix, in longitude and latitude.
const zlib = require("zlib");

const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4, 16: 8, 17: 8, 18: 8 };

function lzw(src, expect) {
  let out = new Uint8Array(Math.max(expect || 0, 1024)), op = 0;
  const pre = new Int32Array(4096), suf = new Uint8Array(4096), len = new Uint16Array(4096), first = new Uint8Array(4096);
  for (let i = 0; i < 256; i++) { pre[i] = -1; suf[i] = i; len[i] = 1; first[i] = i; }
  let next = 258, width = 9, old = -1, bit = 0;
  const nbits = src.length * 8;
  const read = () => {
    if (bit + width > nbits) return 257;
    const b = bit >>> 3, sh = bit & 7;
    const chunk = ((src[b] << 16) | ((src[b + 1] || 0) << 8) | (src[b + 2] || 0)) >>> 0;
    bit += width;
    return (chunk >>> (24 - sh - width)) & ((1 << width) - 1);
  };
  const emit = (code) => {
    const L = len[code];
    if (op + L > out.length) { const o2 = new Uint8Array(Math.max(out.length * 2, op + L)); o2.set(out); out = o2; }
    for (let k = L - 1, c = code; k >= 0; k--) { out[op + k] = suf[c]; c = pre[c]; }
    op += L;
  };
  const add = (p, ch) => { if (next < 4096) { pre[next] = p; suf[next] = ch; len[next] = len[p] + 1; first[next] = first[p]; next++; } };
  for (;;) {
    const code = read();
    if (code === 257) break;
    if (code === 256) { next = 258; width = 9; old = -1; continue; }
    if (old === -1) { if (code > 255) break; emit(code); old = code; continue; }
    if (code < next) { emit(code); add(old, first[code]); }
    else if (code === next) { add(old, first[old]); emit(code); }
    else break;
    old = code;
    // TIFF's LZW widens its codes one code early.
    if (width < 12 && next >= (1 << width) - 1) width++;
  }
  return out.subarray(0, op);
}

function packbits(src) {
  const out = [];
  for (let i = 0; i < src.length;) {
    const n = (src[i++] << 24) >> 24;
    if (n >= 0) { for (let k = 0; k <= n && i < src.length; k++) out.push(src[i++]); }
    else if (n !== -128) { const b = src[i++]; for (let k = 0; k < 1 - n; k++) out.push(b); }
  }
  return Uint8Array.from(out);
}

function inflate(src) {
  try { return zlib.inflateSync(src); } catch (e) { return zlib.inflateRawSync(src); }
}

function readTiff(buf) {
  const mark = buf.toString("latin1", 0, 2);
  if (mark !== "II" && mark !== "MM") throw new Error("not a TIFF file");
  const le = mark === "II";
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
  const u64 = (o) => Number(dv.getBigUint64(o, le));
  const magic = u16(2);
  if (magic !== 42 && magic !== 43) throw new Error("not a TIFF file");
  const big = magic === 43;
  const value = (type, o) => {
    switch (type) {
      case 1: case 2: case 7: return dv.getUint8(o);
      case 6: return dv.getInt8(o);
      case 3: return u16(o);
      case 8: return dv.getInt16(o, le);
      case 4: case 13: return u32(o);
      case 9: return dv.getInt32(o, le);
      case 5: return u32(o) / u32(o + 4);
      case 10: return dv.getInt32(o, le) / dv.getInt32(o + 4, le);
      case 11: return dv.getFloat32(o, le);
      case 12: return dv.getFloat64(o, le);
      case 16: case 18: return u64(o);
      case 17: return Number(dv.getBigInt64(o, le));
      default: return null;
    }
  };
  const ifd = big ? u64(8) : u32(4);
  const n = big ? u64(ifd) : u16(ifd);
  const tags = {};
  for (let i = 0; i < n; i++) {
    const e = big ? ifd + 8 + i * 20 : ifd + 2 + i * 12;
    const tag = u16(e), type = u16(e + 2), count = big ? u64(e + 4) : u32(e + 4);
    const sz = SIZE[type];
    if (!sz) continue;
    const at = sz * count <= (big ? 8 : 4) ? e + (big ? 12 : 8) : big ? u64(e + 12) : u32(e + 8);
    if (type === 2) tags[tag] = buf.toString("latin1", at, at + count).replace(/\0+$/, "");
    else { const vs = []; for (let k = 0; k < count; k++) vs.push(value(type, at + k * sz)); tags[tag] = vs; }
  }
  return { buf, dv, le, tags };
}

// The grid as a Float64Array (NaN where there's no value) and how to find a place in it.
function readGrid(buf, opt = {}) {
  const { dv, le, tags } = readTiff(buf);
  const one = (t, d) => (tags[t] ? tags[t][0] : d);
  const W = one(256), H = one(257);
  const bps = one(258, 1), comp = one(259, 1), spp = one(277, 1), pred = one(317, 1), fmt = one(339, 1), planar = one(284, 1);
  if (!W || !H) throw new Error("the TIFF has no size");
  if (bps % 8) throw new Error(`${bps}-bit samples aren't supported`);
  const B = bps / 8;
  const tiled = !!tags[322];
  const bw = tiled ? one(322) : W, bh = tiled ? one(323) : Math.min(one(278, H), H);
  const offs = tags[tiled ? 324 : 273], counts = tags[tiled ? 325 : 279];
  if (!offs || !counts) throw new Error("the TIFF has no image data");
  const across = Math.ceil(W / bw);
  // Each pixel's first sample (planar files keep the first band in the first blocks).
  const stride = planar === 2 ? 1 : spp;
  const get = (d, i, bigEndian) => {
    const o = i * B, e = bigEndian === "LE" ? true : bigEndian ? false : le;
    if (fmt === 3) return B === 4 ? d.getFloat32(o, e) : B === 8 ? d.getFloat64(o, e) : NaN;
    if (fmt === 2) return B === 1 ? d.getInt8(o) : B === 2 ? d.getInt16(o, e) : B === 4 ? d.getInt32(o, e) : Number(d.getBigInt64(o, e));
    return B === 1 ? d.getUint8(o) : B === 2 ? d.getUint16(o, e) : B === 4 ? d.getUint32(o, e) : Number(d.getBigUint64(o, e));
  };
  const grid = new Float64Array(W * H).fill(NaN);
  const blocks = planar === 2 ? Math.ceil(offs.length / spp) : offs.length;
  for (let b = 0; b < blocks; b++) {
    const raw = buf.subarray(offs[b], offs[b] + counts[b]);
    const rowsHere = tiled ? bh : Math.min(bh, H - b * bh);
    const want = bw * rowsHere * stride * B;
    let data = comp === 1 ? raw : comp === 5 ? lzw(raw, want) : comp === 8 || comp === 32946 ? inflate(raw)
      : comp === 32773 ? packbits(raw) : comp === 50000 && zlib.zstdDecompressSync ? zlib.zstdDecompressSync(raw) : null;
    if (!data) throw new Error(`TIFF compression ${comp} isn't supported`);
    data = Uint8Array.from(data.subarray(0, want));
    let bigEndian = false;
    const rowBytes = bw * stride * B;
    if (pred === 2) {
      // Horizontal differencing: each sample is stored as the change from the one before it.
      for (let y = 0; y < rowsHere; y++) {
        const d = new DataView(data.buffer, y * rowBytes, rowBytes);
        for (let i = stride; i < bw * stride; i++) {
          if (B === 1) d.setUint8(i, (d.getUint8(i) + d.getUint8(i - stride)) & 0xff);
          else if (B === 2) d.setUint16(i * 2, (d.getUint16(i * 2, le) + d.getUint16((i - stride) * 2, le)) & 0xffff, le);
          else if (B === 4) d.setUint32(i * 4, (d.getUint32(i * 4, le) + d.getUint32((i - stride) * 4, le)) >>> 0, le);
        }
      }
    } else if (pred === 3) {
      // The floating-point predictor: bytes differenced along the row, then split into byte planes (most significant first).
      const tmp = new Uint8Array(rowBytes), wc = bw * stride;
      for (let y = 0; y < rowsHere; y++) {
        const row = data.subarray(y * rowBytes, (y + 1) * rowBytes);
        for (let i = stride; i < rowBytes; i++) row[i] = (row[i] + row[i - stride]) & 0xff;
        tmp.set(row);
        for (let i = 0; i < wc; i++) for (let k = 0; k < B; k++) row[i * B + k] = tmp[k * wc + i];
      }
      // Read as libtiff does: in big-endian files the planes come out in the reverse order.
      bigEndian = le ? true : "LE";
    }
    const x0 = tiled ? (b % across) * bw : 0, y0 = tiled ? Math.floor(b / across) * bh : b * bh;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let y = 0; y < rowsHere && y0 + y < H; y++) {
      for (let x = 0; x < bw && x0 + x < W; x++) grid[(y0 + y) * W + x0 + x] = get(view, (y * bw + x) * stride, bigEndian);
    }
  }
  if (opt.georef === false) return { width: W, height: H, grid, tags };
  // GeoTIFF keys: model type, pixel-is-area or -point, and the coordinate system's code.
  const keys = {};
  const gk = tags[34735];
  if (gk) for (let i = 4; i + 3 < gk.length && i < 4 + gk[3] * 4; i += 4) {
    const [id, loc, cnt, val] = gk.slice(i, i + 4);
    keys[id] = loc === 0 ? val : loc === 34736 ? (tags[34736] || [])[val] : loc === 34737 ? String(tags[34737] || "").slice(val, val + cnt).replace(/\|$/, "") : null;
  }
  const isPoint = keys[1025] === 2;
  let fwd;
  if (tags[33922] && tags[33550]) {
    const [I, J, , X, Y] = tags[33922], [sx, sy] = tags[33550];
    fwd = [sx, 0, X - I * sx, 0, -sy, Y + J * sy];
  } else if (tags[34264]) {
    const m = tags[34264];
    fwd = [m[0], m[1], m[3], m[4], m[5], m[7]];
  } else throw new Error("the TIFF has no georeferencing");
  const [a, bb, c, d, e, f] = fwd, det = a * e - bb * d;
  if (!det) throw new Error("the TIFF's georeferencing is degenerate");
  const nodata = tags[42113] != null && String(tags[42113]).trim() !== "" ? Number(String(tags[42113]).trim()) : null;
  const ok = (v) => Number.isFinite(v) && (nodata === null || !Number.isFinite(nodata) || Math.abs(v - nodata) > Math.abs(nodata) * 1e-6 + 1e-9);
  // The pixel holding a longitude and latitude (column, row), or null outside the grid.
  const toPixel = (lon, lat) => {
    const px = (e * (lon - c) - bb * (lat - f)) / det, py = (a * (lat - f) - d * (lon - c)) / det;
    const col = isPoint ? Math.round(px) : Math.floor(px), row = isPoint ? Math.round(py) : Math.floor(py);
    return col >= 0 && row >= 0 && col < W && row < H ? [col, row] : null;
  };
  const at = (lon, lat) => {
    const p = toPixel(lon, lat);
    if (!p) return null;
    const v = grid[p[1] * W + p[0]];
    return ok(v) ? v : null;
  };
  // The nearest cell whose value passes `valid` within `reach` cells of a longitude and latitude, as {v, dist} (dist in
  // cells), or null. For points on a shore, whose own cell can be water that the grid leaves empty.
  const near = (lon, lat, reach = 2, valid = ok) => {
    const px = (e * (lon - c) - bb * (lat - f)) / det, py = (a * (lat - f) - d * (lon - c)) / det;
    const fx = isPoint ? px : px - 0.5, fy = isPoint ? py : py - 0.5;
    let best = null;
    for (let row = Math.round(fy) - reach; row <= Math.round(fy) + reach; row++) {
      for (let col = Math.round(fx) - reach; col <= Math.round(fx) + reach; col++) {
        if (col < 0 || row < 0 || col >= W || row >= H) continue;
        const v = grid[row * W + col], dist = Math.hypot(col - fx, row - fy);
        if (valid(v) && dist <= reach + 0.5 && (!best || dist < best.dist)) best = { v, dist };
      }
    }
    return best;
  };
  const geographic = keys[1024] === 2 || (keys[1024] === undefined && !keys[3072]);
  const corner = (col, row) => [a * col + bb * row + c, d * col + e * row + f];
  return { width: W, height: H, grid, nodata, keys, geographic, epsg: keys[2048] || keys[3072] || null, isPoint, toPixel, at, near,
    bounds: { west: corner(0, 0)[0], north: corner(0, 0)[1], east: corner(W, H)[0], south: corner(W, H)[1] },
    meta: { compression: comp, predictor: pred, bits: bps, format: fmt, tiled, samples: spp, gdal: tags[42112] || null } };
}

module.exports = { readGrid, readTiff, lzw, packbits };
