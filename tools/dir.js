// Read and write directory.js (the resort list) without changing its format.
//   node tools/dir.js get <id>                 print one resort record
//   node tools/dir.js find <text>              list ids whose name, town or owner contains text
//   node tools/dir.js unknown [n]              resorts with no owner on record, biggest first
//   node tools/dir.js set <id> '<json>'        merge fields into a record (null deletes a field)
//   node tools/dir.js own <id> '<json>'        replace a record's owner {n, y, note, src, sn, g}
//   node tools/dir.js add '<json>'             add a resort (needs id, n, s, la, lo)
//   node tools/dir.js remove <id>              remove a resort
// Record fields: id, n name, sn short name, s state, c town, la/lo, ax approx. location,
// b/t/v base/summit/vertical ft, ac acres, r runs, l lifts, o [OnTheSnow id, region],
// ni night skiing, cm webcams, w Wikipedia title, web site, own owner, al aliases, tag,
// tm trail map {u image url, src "ots" (OnTheSnow), p the map's page, d date YYYY-MM, kb size}.
const fs = require("fs");
const path = require("path");

const APP = path.resolve(__dirname, "..");
const FILE = path.join(APP, "directory.js");

function load() {
  const text = fs.readFileSync(FILE, "utf8");
  const m = /const DIR = (\{[\s\S]*\});\n  if \(typeof module/.exec(text);
  if (!m) throw new Error("directory.js is not in the expected format");
  return JSON.parse(m[1]);
}

function save(dir, today = new Date().toISOString().slice(0, 10)) {
  const ids = new Set();
  for (const r of dir.resorts) {
    for (const k of ["id", "n", "s"]) if (!r[k]) throw new Error(`record missing ${k}: ${JSON.stringify(r).slice(0, 120)}`);
    if (typeof r.la !== "number" || typeof r.lo !== "number") throw new Error(`record ${r.id} has no coordinates`);
    if (!dir.states[r.s]) throw new Error(`record ${r.id} has unknown state ${r.s}`);
    if (ids.has(r.id)) throw new Error(`duplicate id ${r.id}`);
    ids.add(r.id);
    if (r.own && (!r.own.n || !/^https?:\/\//.test(r.own.src || ""))) throw new Error(`owner of ${r.id} needs n and an http(s) src`);
    if (r.tm && !/^https:\/\//.test(r.tm.u || "")) throw new Error(`trail map of ${r.id} needs an https url`);
  }
  dir.resorts.sort((a, b) => a.s.localeCompare(b.s) || a.n.localeCompare(b.n));
  dir.built = today;
  const text = `/* SnowStoke resort directory: every US ski area on OnTheSnow plus the smaller areas Wikipedia lists.
   Owners come from the groups' own resort lists, Wikipedia and news reports (source on each). Built ${today}.
   Edit with tools/dir.js. */
(function (root) {
  "use strict";
  const DIR = ${JSON.stringify(dir)};
  if (typeof module === "object" && module.exports) module.exports = DIR;
  else root.SnowDir = DIR;
})(typeof self !== "undefined" ? self : this);
`;
  fs.writeFileSync(FILE, text);
}

function find(dir, id) {
  const r = dir.resorts.find((x) => x.id === id);
  if (!r) throw new Error(`no resort with id ${id}`);
  return r;
}

module.exports = { load, save, find, FILE };

if (require.main === module) {
  const [cmd, a, b] = process.argv.slice(2);
  const dir = load();
  const show = (r) => console.log(JSON.stringify(r, null, 1));
  if (cmd === "get") show(find(dir, a));
  else if (cmd === "find") {
    const q = String(a || "").toLowerCase();
    for (const r of dir.resorts) if ([r.id, r.n, r.c, r.own?.n].join(" ").toLowerCase().includes(q)) console.log(r.id.padEnd(40), r.s, r.n, r.own ? `(${r.own.n})` : "");
  } else if (cmd === "unknown") {
    const list = dir.resorts.filter((r) => !r.own).sort((x, y) => (y.o ? 1 : 0) - (x.o ? 1 : 0) || (y.ac || 0) - (x.ac || 0) || (y.v || 0) - (x.v || 0));
    console.log(`${list.length} without an owner on record`);
    for (const r of list.slice(0, +a || 20)) console.log(r.id.padEnd(40), r.s, r.n, r.ac ? `${r.ac} acres` : "", r.web || "");
  } else if (cmd === "set") {
    const r = find(dir, a);
    for (const [k, v] of Object.entries(JSON.parse(b))) { if (v === null) delete r[k]; else r[k] = v; }
    save(dir); show(r);
  } else if (cmd === "own") {
    const r = find(dir, a);
    const o = JSON.parse(b);
    if (o === null) delete r.own; else r.own = o;
    save(dir); show(r);
  } else if (cmd === "add") {
    const r = JSON.parse(a);
    dir.resorts.push(r);
    save(dir); show(r);
  } else if (cmd === "remove") {
    dir.resorts = dir.resorts.filter((x) => x.id !== a);
    save(dir); console.log("removed", a);
  } else {
    console.log(fs.readFileSync(__filename, "utf8").split("\n").slice(0, 12).join("\n"));
    process.exitCode = cmd ? 1 : 0;
  }
}
