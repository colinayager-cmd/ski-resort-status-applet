// Rebuild the saved preview (what the page shows outside the desktop app) and report on every source.
//   node tools/build-preview.js
//   node tools/build-preview.js --pictures   light run: the favorites' webcam pictures, reports and forecasts,
//                                             the news and the Chamonix valley forecast; keeps the trail maps and
//                                             state lists of the current preview/data.json and ends with the files
//                                             to send in a publish_files patch.
//   node tools/build-preview.js --pictures --lists   the hourly refresh: the light run plus every state's
//                                             OnTheSnow list (the snow map and the All resorts table). A state
//                                             whose list doesn't load keeps its last numbers.
// Fetches with curl, as the app does: the favorites' full reports, webcams, forecasts and alerts,
// every state's OnTheSnow list, the favorites' trail maps, the ski news feeds and the Chamonix valley
// forecast (Open-Meteo). Writes preview/ (data.json and pictures).
// Ends with a health report: a source that stopped reading, resorts OnTheSnow added or dropped.
// Exit code 1 means something needs fixing before the update goes out.
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const APP = path.resolve(__dirname, "..");
const P = require(path.join(APP, "parsers.js"));
const { RESORTS, merge, otsUrl } = require(path.join(APP, "resorts.js"));
const DIR = require(path.join(APP, "directory.js"));
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const NWS_UA = "SnowStoke/1.0 (desktop ski conditions app)";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "snowstoke-preview-"));
const report = { fail: [], warn: [], ok: [] };
const PICTURES = process.argv.includes("--pictures");
const LISTS = !PICTURES || process.argv.includes("--lists");

function curl(url, file, opt = {}) {
  const args = ["-sSfL", "--max-time", "30", "-A", opt.ua || UA, "-H", "Accept-Language: en-US,en;q=0.9", ...(opt.headers || [])];
  if (opt.post != null) args.push("-X", "POST", "-H", "Content-Type: application/json", "-H", "Accept: application/json", "--data-binary", opt.post);
  args.push("-o", file, url);
  for (let i = 0; ; i++) {
    const r = spawnSync("curl", args, { encoding: "utf8" });
    if (r.status === 0) return fs.readFileSync(file, opt.binary ? null : "utf8");
    if (i >= 2 || !/50[234]|429|timed out/i.test(r.stderr)) throw new Error(`${r.stderr.trim() || "curl " + r.status} (${url.slice(0, 90)})`);
    sleep(3 * (i + 1));
  }
}
// A pause that works on every system (Windows has no sleep command).
function sleep(seconds) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000); }
const nws = (url, file) => curl(url, file, { ua: NWS_UA, headers: ["-H", "Accept: application/geo+json"] });
const isJpeg = (b) => b && b[0] === 0xff && b[1] === 0xd8;
// ImageMagick resizes the pictures when it's installed. On Windows its command is "magick":
// "convert" there is a Windows disk tool, never to be run with these arguments.
const IMAGEMAGICK = process.platform === "win32" ? "magick" : "convert";
function toJpeg(src, dest, resize) {
  const cv = spawnSync(IMAGEMAGICK, [src, ...resize, "-strip", "-quality", "72", dest]);
  if (cv.status === 0) return true;
  // No ImageMagick: keep the picture as it came, if it's a JPEG of a sensible size.
  const b = fs.readFileSync(src);
  if (isJpeg(b) && b.length < 900 * 1024) { fs.copyFileSync(src, dest); return true; }
  return false;
}
const r1 = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const compact = (x) => ({ ro: x.runsOpen, rt: x.runsTotal, lo: x.liftsOpen, lt: x.liftsTotal, s24: r1(x.snow24), s48: r1(x.snow48), s72: r1(x.snow72), bd: r1(x.baseDepth), md: r1(x.midDepth), sd: r1(x.summitDepth), o: x.openFlag, od: x.openingDate, cd: x.closingDate, u: x.updatedAt, f: (x.forecast || []).map((d) => [d.date, r1(d.snow)]) });
const mapSrc = (u, width) => (/^https:\/\/cdn\.bfldr\.com\//.test(u) ? `${u}?format=jpg&quality=85&width=${width}` : u);

const outDir = path.join(APP, "preview");
let old = null;
if (PICTURES) {
  try { old = JSON.parse(fs.readFileSync(path.join(outDir, "data.json"), "utf8")); }
  catch (e) { console.log("FAIL  --pictures needs the current preview/data.json (download it first)"); process.exit(1); }
}
// The last preview's news and valley forecast, kept when today's don't load.
let prev = old;
if (!prev) { try { prev = JSON.parse(fs.readFileSync(path.join(outDir, "data.json"), "utf8")); } catch (e) { prev = null; } }
const fresh = path.join(work, "out");
fs.mkdirSync(fresh);
const now = new Date();
const today = now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const BY = new Map(DIR.resorts.map((r) => [r.id, r]));
const CHAMONIX = { la: 45.9237, lo: 6.8694, b: 3396 };

const results = [], wx = {}, alerts = {}, maps = {};
let cams = 0, camFails = 0;
for (const def of RESORTS) {
  const r = { ...def, id: def.ots.split("/").pop() };
  let ots = null, off = null, html = null;
  try { html = curl(otsUrl(r), path.join(work, `ots-${r.id}.html`)); ots = P.onTheSnow(html); }
  catch (e) { report.fail.push(`OnTheSnow report for ${r.name}: ${e.message}`); }
  if (r.official) {
    try {
      off = P[r.official.kind](curl(r.official.url, path.join(work, `site-${r.id}.txt`), { post: r.official.post }));
      const age = off.updatedAt ? (Date.now() - Date.parse(off.updatedAt)) / 864e5 : null;
      if (age !== null && age > 3) report.warn.push(`${r.site} hasn't updated its report since ${off.updatedAt.slice(0, 10)} (OnTheSnow is used instead)`);
    } catch (e) { report.fail.push(`${r.site} report for ${r.name} (parser ${r.official.kind}): ${e.message}`); }
  }
  const m = merge(r, ots, off, today);
  m.errors = [];
  m.closingDate = ots?.closingDate || null;
  for (const c of m.cams) {
    if (c.kind !== "snapshot") continue;
    try {
      const raw = path.join(work, `cam-${c.id}`);
      curl(c.image, raw, { binary: true });
      if (!toJpeg(raw, path.join(fresh, `${c.id}.jpg`), ["-resize", "960x540^", "-gravity", "center", "-extent", "960x540"])) throw new Error("couldn't convert the picture");
      c.image = `preview/${c.id}.jpg`;
      c.time = c.time || now.toISOString();
      cams++;
    } catch (e) { c.image = null; camFails++; }
  }
  results.push(m);

  // Trail map: the directory's, or the one on the resort's OnTheSnow page.
  let tm = BY.get(r.id)?.tm;
  if (!tm && html) { const x = P.otsTrailMap(html); if (x) tm = { u: x.image }; }
  if (tm && !PICTURES) {
    try {
      const raw = path.join(work, `map-${r.id}`);
      curl(mapSrc(tm.u, 1400), raw, { binary: true });
      if (!toJpeg(raw, path.join(fresh, `map-${r.id}.jpg`), ["-resize", "1400x1400>"])) throw new Error("couldn't convert the picture");
      maps[r.id] = `preview/map-${r.id}.jpg`;
    } catch (e) { report.warn.push(`trail map for ${r.name}: ${e.message}`); }
  }

  // Forecast: the NWS for US resorts, Open-Meteo for Chamonix.
  const d = BY.get(r.id) || CHAMONIX;
  const ll = `${d.la.toFixed(4)},${d.lo.toFixed(4)}`;
  try {
    if (BY.has(r.id)) {
      const pt = P.nwsPoint(nws(`https://api.weather.gov/points/${ll}`, path.join(work, `pt-${r.id}.json`)));
      const fc = P.nwsForecast(nws(pt.forecast, path.join(work, `fc-${r.id}.json`)));
      fc.link = `https://forecast.weather.gov/MapClick.php?lat=${d.la.toFixed(4)}&lon=${d.lo.toFixed(4)}`;
      fc.at = now.getTime();
      wx[r.id] = fc;
      alerts[r.id] = P.nwsAlerts(nws(`https://api.weather.gov/alerts/active?point=${ll}`, path.join(work, `al-${r.id}.json`)));
    } else {
      const q = `latitude=${d.la}&longitude=${d.lo}&elevation=${Math.round(d.b / 3.28084)}&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto&forecast_days=7`;
      const fc = P.openMeteo(curl(`https://api.open-meteo.com/v1/forecast?${q}`, path.join(work, `om-${r.id}.json`)));
      fc.link = "https://open-meteo.com/";
      fc.at = now.getTime();
      wx[r.id] = fc;
    }
  } catch (e) {
    (BY.has(r.id) ? report.fail : report.warn).push(`forecast for ${r.name} (${BY.has(r.id) ? "NWS" : "Open-Meteo, often rate-limited from shared servers"}): ${e.message.slice(0, 160)}`);
  }
  const w = wx[r.id];
  console.log(r.id.padEnd(28), JSON.stringify({ runs: [m.runsOpen, m.runsTotal], snow24: m.snow24, status: m.status.key, src: m.runsSource?.name, cams: m.cams.length, map: !!maps[r.id], wx: w ? `${w.src} ${w.days[0]?.text}` : null, alerts: (alerts[r.id] || []).map((a) => a.event) }));
}
if (PICTURES) Object.assign(maps, old.maps || {});
if (camFails > cams) report.fail.push(`only ${cams} of ${cams + camFails} webcam pictures loaded`);
else if (camFails) report.warn.push(`${camFails} of ${cams + camFails} webcam pictures didn't load (cameras go offline; check if it's the same ones every day)`);

// Every state's list, for the All resorts table, and what OnTheSnow added or dropped.
const lists = {}, seen = new Map();
const regions = [...new Set(DIR.resorts.filter((r) => r.o).map((r) => r.o[1]))];
let listFails = 0;
if (PICTURES) Object.assign(lists, old.lists || {});
if (LISTS) for (const reg of regions) {
  if (PICTURES) sleep(1); // the hourly run goes gently: one state a second
  try {
    const xs = P.otsState(curl(`https://www.onthesnow.com/${reg}/skireport`, path.join(work, `state-${reg}.html`)));
    if (!xs.length) throw new Error("no resorts found on the page");
    for (const x of xs) { lists[x.slug] = compact(x); seen.set(x.slug, `${reg}/${x.slug} (${x.title})`); }
  } catch (e) { listFails++; report.fail.push(`OnTheSnow ${reg} list: ${e.message.slice(0, 160)}`); }
}
const known = DIR.resorts.filter((r) => r.o);
const added = [...seen.keys()].filter((s) => !BY.has(s));
const gone = listFails || PICTURES ? [] : known.filter((r) => !seen.has(r.id)).map((r) => r.id);
if (added.length) report.warn.push(`OnTheSnow lists resorts SnowStoke doesn't: ${added.map((s) => seen.get(s)).join(", ")}. Add each with: node tools/add-resort.js <region>/<slug>`);
if (gone.length) report.warn.push(`SnowStoke resorts missing from OnTheSnow's lists today (renamed or removed? check before changing): ${gone.join(", ")}`);
report.ok.push(`${results.length} favorites: ${results.filter((m) => m.runsSource).length} with reports, ${Object.keys(wx).length} forecasts, ${Object.keys(maps).length} trail maps${PICTURES ? " (kept)" : ""}, ${cams} webcam pictures`);
report.ok.push(!LISTS ? `kept the state lists from ${old.listsAt || "the last full build"}` : `${seen.size} resorts from ${regions.length - listFails} of ${regions.length} state lists${PICTURES && listFails ? " (the others keep their last numbers)" : ""}`);

// Ski news, from each site's public feed (as the app reads it, with SnowStoke's own user agent).
let news = null;
{
  const errs = [];
  const lists = P.NEWS_FEEDS.map((f) => {
    try { return P.rss(curl(f.u, path.join(work, `news-${f.id}.xml`), { ua: P.NEWS_UA }), f.n); }
    catch (e) { errs.push(`${f.n}: ${e.message.slice(0, 140)}`); return []; }
  });
  for (const [i, f] of P.NEWS_FEEDS.entries()) if (!errs.some((e) => e.startsWith(f.n + ":")) && !lists[i].length) errs.push(`${f.n}: the feed had no stories (parser rss)`);
  const items = P.mergeNews(lists);
  news = items.length ? { at: now.toISOString(), items } : prev?.news || null;
  for (const e of errs) report.warn.push(`news feed ${e}`);
  report.ok.push(items.length ? `${items.length} news stories from ${P.NEWS_FEEDS.length - errs.length} of ${P.NEWS_FEEDS.length} feeds` : "no news loaded: kept the last preview's");
}

// The Chamonix valley forecast for the ranking of its four ski areas (Météo-France's model, else Open-Meteo's best).
let valley = null;
{
  let err = null;
  for (const model of ["meteofrance_seamless", ""]) {
    try {
      const sum = P.valleySummary(P.valleyParse(curl(P.valleyQuery(model), path.join(work, "valley.json"), { ua: NWS_UA })), now.toISOString());
      if (!Object.keys(sum.days).length) throw new Error("the forecast had no full days");
      sum.model = model ? "Météo-France" : "Open-Meteo";
      valley = sum;
      break;
    } catch (e) { err = e; if (/429/.test(e.message)) break; }
  }
  if (valley) report.ok.push(`Chamonix valley forecast (${valley.model}): ${Object.keys(valley.days).join(", ")}; best snow ${P.rideDay()}: ${P.rankValley(valley, P.rideDay())?.areas[0].n || "–"}`);
  else {
    valley = prev?.valley || null;
    report.warn.push(`Chamonix valley forecast (Open-Meteo, often rate-limited from shared servers): ${String(err?.message || err).slice(0, 160)}. ${valley ? "Kept the last one, from " + valley.at : "The preview has none; the app loads it on the user's computer"}`);
  }
}

// Swap in the new preview only when the essentials came through.
const essentialsOk = results.filter((m) => m.runsSource).length >= RESORTS.length / 2 && (PICTURES || listFails < regions.length / 2);
let publish = null;
if (essentialsOk) {
  fs.writeFileSync(path.join(fresh, "data.json"), JSON.stringify({ capturedAt: now.toISOString(), listsAt: LISTS && listFails < regions.length ? now.toISOString() : old?.listsAt || null, results, wx, alerts, lists, maps, news, valley }));
  if (PICTURES) {
    // Only data.json and the webcam pictures change; drop pictures the new data no longer uses.
    const sent = fs.readdirSync(fresh);
    const used = (d) => new Set((d.results || []).flatMap((m) => (m.cams || []).map((c) => c.image)).filter((u) => typeof u === "string" && u.startsWith("preview/")).map((u) => u.slice(8)));
    const now2 = used({ results }), before = used(old);
    const remove = [...before].filter((f) => !now2.has(f) && !sent.includes(f)).map((f) => `preview/${f}`);
    fs.mkdirSync(outDir, { recursive: true });
    for (const f of sent) fs.copyFileSync(path.join(fresh, f), path.join(outDir, f));
    for (const f of remove) fs.rmSync(path.join(APP, f), { force: true });
    publish = { files: sent.sort().map((f) => ({ as: `preview/${f}`, path: path.join(outDir, f) })), remove };
    report.ok.push(`preview/ updated: data.json${LISTS ? " (with fresh state lists)" : ""} and ${sent.length - 1} webcam pictures${remove.length ? `; ${remove.length} old pictures to remove` : ""}`);
  } else {
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.cpSync(fresh, outDir, { recursive: true });
    const files = fs.readdirSync(outDir);
    report.ok.push(`preview/ rewritten: ${files.length} files, ${(files.reduce((a, f) => a + fs.statSync(path.join(outDir, f)).size, 0) / 1048576).toFixed(1)} MB`);
  }
} else report.fail.push("kept the old preview: too few sources answered");
fs.rmSync(work, { recursive: true, force: true });

console.log("\nHEALTH REPORT");
for (const k of ["fail", "warn", "ok"]) for (const line of report[k]) console.log(`${k.toUpperCase().padEnd(5)} ${line}`);
if (publish) console.log(`\nPUBLISH (publish_files patch: no mode, these files, and remove if not empty)\n${JSON.stringify(publish)}`);
if (report.fail.length) process.exitCode = 1;
