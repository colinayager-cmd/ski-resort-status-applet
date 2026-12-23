// Build SnowStoke's public web page into public/, for GitHub Pages or any static host.
//   node tools/build-public.js                  build public/
//   node tools/build-public.js --out DIR        build into DIR instead
//   node tools/build-public.js --no-snow        skip NOAA's snowfall (for testing the page)
//   node tools/build-public.js --previous URL   when a source fails, keep its part of the data.json at URL
//                                               (the live page's), so one bad hour doesn't blank the page
// The public page shows only what anyone may share:
//   - NOAA's National Snowfall Analysis (a US government work, public domain), read at every ski area;
//   - the resort directory: names, places and owners (with their sources), and links;
//   - ski news headlines, each linking to its own site (no summaries or pictures).
// Visitors' browsers load the Weather Service's forecasts and the Chamonix valley forecast (Open-Meteo) live.
// It copies no OnTheSnow numbers, webcam pictures or trail maps: it links to them. It has no trip dates.
// Fetches with curl. Exit code 1 means the page couldn't be built.
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const APP = path.resolve(__dirname, "..");
const P = require(path.join(APP, "parsers.js"));
const DIR = require(path.join(APP, "directory.js"));
const { RESORTS } = require(path.join(APP, "resorts.js"));
const { readGrid } = require(path.join(__dirname, "geotiff.js"));

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const OUT = path.resolve(arg("--out") || path.join(APP, "public"));
const PREVIOUS = arg("--previous");
const SNOW = !process.argv.includes("--no-snow");
const UA = "SnowStoke/1.0 (ski snow page builder)";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "snowstoke-public-"));
const report = { fail: [], warn: [], ok: [] };
const now = new Date();

function curl(url, file, opt = {}) {
  const args = ["-sSfL", "--max-time", String(opt.time || 60), "-A", opt.ua || UA, "-o", file, url];
  for (let i = 0; ; i++) {
    const r = spawnSync("curl", args, { encoding: "utf8" });
    if (r.status === 0) return fs.readFileSync(file, opt.binary ? null : "utf8");
    // 404 means the file isn't there (yet): no point asking again.
    if (i >= 2 || !/50[234]|429|timed out|reset|refused/i.test(r.stderr)) throw new Error(`${(r.stderr || "").trim() || "curl " + r.status} (${url.slice(0, 110)})`);
    sleep(3 * (i + 1));
  }
}
// A pause that works on every system (Windows has no sleep command).
function sleep(seconds) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000); }
const r1 = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const r4 = (v) => Math.round(v * 1e4) / 1e4;

let previous = null;
if (PREVIOUS) {
  try { previous = JSON.parse(curl(PREVIOUS, path.join(work, "previous.json"), { time: 30 })); }
  catch (e) { report.warn.push(`no previous data.json to fall back on (${e.message.slice(0, 120)})`); }
}

/* ---------- the resort directory: only what the page needs, nothing from OnTheSnow's reports ---------- */
const OWN = new Map(RESORTS.map((r) => [r.ots.split("/").pop(), r]));
const resorts = DIR.resorts.map((r) => {
  const own = OWN.get(r.id);
  const x = { id: r.id, n: r.n.trim(), s: r.s, la: r4(r.la), lo: r4(r.lo) };
  if (r.sn) x.sn = r.sn;
  // A few towns carry their state, a ZIP code or a county after a comma ("South Lake Tahoe, CA", "Claysburg PA 16625")
  // or are only the state: the page adds the state itself.
  const st = DIR.states[r.s] || r.s;
  const town = String(r.c || "").split(",")[0].replace(/\s*§.*$/, "").replace(new RegExp(`\\s+(${r.s})(\\s+\\d{5}(-\\d{4})?)?$`), "").trim();
  if (town && town !== st) x.c = town;
  if (r.al) x.al = r.al;
  if (r.tag) x.tag = r.tag;
  if (r.ax) x.ax = 1;
  if (r.web) x.web = r.web;
  if (r.w) x.w = r.w;
  if (r.o) x.rg = r.o[1];
  if (r.tm) { x.tm = 1; if (r.tm.p) x.tp = r.tm.p; }
  if (own) { x.rp = own.reportUrl; x.cu = own.camsUrl; }
  if (r.own) x.own = Object.fromEntries(Object.entries(r.own).filter(([k]) => ["n", "y", "note", "src", "sn", "g"].includes(k)));
  return x;
});
const resortsJs = `// SnowStoke's public resort directory, built ${now.toISOString().slice(0, 10)} from directory.js: names, places, owners and links.\n` +
  `window.SnowPublic = ${JSON.stringify({ built: DIR.built, states: DIR.states, groups: DIR.groups, resorts })};\n`;
report.ok.push(`${resorts.length} ski areas in the directory, ${resorts.filter((r) => r.own).length} with owners`);

/* ---------- NOAA's National Snowfall Analysis, read at every ski area ---------- */
// NOHRSC publishes each analysis as a GeoTIFF on a 0.04° longitude/latitude grid over the lower 48 states, for periods
// ending at 00 and 12 UTC (only the 6-hour one comes at 06 and 18). The GeoTIFFs hold inches of snow (the NetCDF
// versions of the same files hold meters); cells outside the analysis hold -99999.
const SFA = "https://www.nohrsc.noaa.gov/snowfall_v2/data";
const stamp = (d) => d.toISOString().replace(/[-:T]/g, "").slice(0, 10);
const ym = (d) => stamp(d).slice(0, 6);
const sfaUrl = (name, end) => `${SFA}/${ym(end)}/sfav2_CONUS_${name}.tif`;
// The season total runs from Sept 30 at the analysis's own hour, as NOAA names it (October starts a new season).
const seasonStart = (end) => new Date(Date.UTC(end.getUTCMonth() >= 9 ? end.getUTCFullYear() : end.getUTCFullYear() - 1, 8, 30, end.getUTCHours()));
const PERIODS = [["24h", 24], ["48h", 48], ["72h", 72]];
function grid(name, end) {
  const file = path.join(work, `sfa-${name}.tif`);
  const g = readGrid(curl(sfaUrl(name, end), file, { binary: true, time: 120 }));
  if (!g.geographic) throw new Error(`the ${name} grid isn't in longitude and latitude (EPSG ${g.epsg})`);
  return g;
}
let snow = null;
if (!SNOW) report.warn.push("skipped NOAA's snowfall (--no-snow)");
else {
  const errs = [];
  // The newest analysis: the latest 00 or 12 UTC that has all three periods, going back two days.
  let t = new Date(Math.floor(now.getTime() / 432e5) * 432e5);
  for (let k = 0; k < 5 && !snow; k++, t = new Date(t.getTime() - 432e5)) {
    try {
      const gs = PERIODS.map(([p]) => grid(`${p}_${stamp(t)}`, t));
      let season = null, ss = seasonStart(t);
      try { season = grid(`${stamp(ss)}_to_${stamp(t)}`, t); }
      catch (e) { errs.push(`season total: ${e.message.slice(0, 160)}`); }
      const v = {}, nb = [];
      let n = 0;
      // A ski area on a lakeshore can sit in a cell over the water, which the analysis leaves empty: then it takes
      // the nearest cell with data, up to two cells (about 8 km) away.
      const valid = (x) => Number.isFinite(x) && x >= 0 && x < 2000;
      for (const r of resorts) {
        let moved = false;
        const xs = [...gs, season].map((g) => {
          if (!g) return null;
          const x = g.at(r.lo, r.la);
          if (x !== null && valid(x)) return r1(x);
          const c = g.near(r.lo, r.la, 2, valid);
          if (c) moved = true;
          return c ? r1(c.v) : null;
        });
        if (xs.some((x) => x !== null)) { v[r.id] = xs; n++; if (moved) nb.push(r.id); }
      }
      snow = { at: t.toISOString(), season: season ? ss.toISOString() : null, read: now.toISOString(), v, nb };
      report.ok.push(`NOAA snowfall analysis to ${t.toISOString()}: ${n} of ${resorts.length} ski areas${nb.length ? ` (${nb.length} from the next cell over, off a lake)` : ""}${season ? ", with the season total" : ""}; most in 24 hours: ` +
        Object.entries(v).sort((a, b) => (b[1][0] || 0) - (a[1][0] || 0)).slice(0, 3).map(([id, x]) => `${id} ${x[0]}″`).join(", "));
    } catch (e) { errs.push(`${stamp(t)}: ${e.message.slice(0, 160)}`); }
  }
  if (!snow) {
    snow = previous?.snow || null;
    report.warn.push(`NOAA snowfall analysis didn't load (${errs.slice(0, 2).join("; ")}). ${snow ? "Kept the last one, to " + snow.at : "The page has no snowfall this time."}`);
  } else for (const e of errs.filter((x) => x.startsWith("season"))) report.warn.push(`NOAA ${e}`);
}

/* ---------- ski news: headlines and links only ---------- */
const ALPS = /chamonix|mont[- ]blanc|argenti[eè]re|grands[- ]montets|br[eé]vent|fl[eé]g[eè]re|vallorcine|les houches|courmayeur|zermatt|verbier|\balps\b|\bfrance\b|\bfrench\b|switzerland|\bswiss\b|\baustria|\bitaly\b|\bitalian\b|\beurope/i;
// Feeds this build leaves out. First Tracks!! Online refuses requests from GitHub's servers (HTTP 403),
// where this page is built every hour, so the build doesn't ask it. The desktop app still reads it.
const SKIP_FEEDS = new Set(["ft"]);
const FEEDS = P.NEWS_FEEDS.filter((f) => !SKIP_FEEDS.has(f.id));
let news = null;
{
  const errs = [], read = [];
  const lists = FEEDS.map((f) => {
    try { const list = P.rss(curl(f.u, path.join(work, `news-${f.id}.xml`), { ua: "SnowStoke/1.0 (ski news headlines)", time: 30 }), f.n); read.push({ n: f.n, u: f.u }); return list; }
    catch (e) { errs.push(`${f.n}: ${e.message.slice(0, 140)}`); return []; }
  });
  const items = P.mergeNews(lists, { now: now.getTime() }).map((x) => ({ t: x.t, u: x.u, d: x.d, src: x.src, ...(ALPS.test(`${x.t} ${x.s || ""}`) ? { a: 1 } : {}) }));
  // src: the feeds read this time, which the page credits.
  news = items.length ? { at: now.toISOString(), items, feeds: read.length, src: read } : previous?.news || null;
  for (const e of errs) report.warn.push(`news feed ${e}`);
  report.ok.push(items.length ? `${items.length} headlines from ${read.length} of ${FEEDS.length} news feeds` : "no news loaded" + (news ? ": kept the last headlines" : ""));
}

/* ---------- the page ---------- */
const appHtml = fs.readFileSync(path.join(APP, "index.html"), "utf8");
const css = /<style>([\s\S]*?)<\/style>/.exec(appHtml);
if (!css) report.fail.push("index.html has no <style> block to take the page's look from");
const SITE = path.join(APP, "site");
const tmp = OUT + ".new";
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
const write = (name, text) => fs.writeFileSync(path.join(tmp, name), text);
write("style.css", "/* SnowStoke's look, from the app's index.html, then the public page's own rules (site/site.css). */\n" + (css ? css[1].trim() : "") + "\n\n" + fs.readFileSync(path.join(SITE, "site.css"), "utf8"));
write("index.html", fs.readFileSync(path.join(SITE, "index.html"), "utf8"));
write("site.js", fs.readFileSync(path.join(SITE, "site.js"), "utf8"));
write("parsers.js", fs.readFileSync(path.join(APP, "parsers.js"), "utf8"));
write("usmap.js", fs.readFileSync(path.join(APP, "usmap.js"), "utf8"));
write("topo.js", fs.readFileSync(path.join(APP, "topo.js"), "utf8"));
write("resorts.js", resortsJs);
write("data.json", JSON.stringify({ builtAt: now.toISOString(), snow, news }));
if (fs.existsSync(path.join(SITE, "favicon.svg"))) fs.copyFileSync(path.join(SITE, "favicon.svg"), path.join(tmp, "favicon.svg"));
if (!report.fail.length) {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.renameSync(tmp, OUT);
  const files = fs.readdirSync(OUT);
  const kb = files.reduce((a, f) => a + fs.statSync(path.join(OUT, f)).size, 0) / 1024;
  report.ok.push(`wrote ${files.length} files (${Math.round(kb)} KB) to ${path.relative(process.cwd(), OUT) || OUT}`);
}
fs.rmSync(work, { recursive: true, force: true });

for (const x of report.ok) console.log("OK   " + x);
for (const x of report.warn) console.log("WARN " + x);
for (const x of report.fail) console.log("FAIL " + x);
process.exit(report.fail.length ? 1 : 0);
