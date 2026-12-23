// The Chamonix trip's morning pick of where to ride (see "Chamonix morning pick" in RUNBOOK.md).
//   node tools/trip.js                 ranks the valley's four ski areas for the day to plan for (today until
//                                      3 PM in Chamonix, then tomorrow) from Météo-France's forecast through
//                                      Open-Meteo, then prints the Chamonix tourist office's live page, the
//                                      day's avalanche bulletin and the evening's events (all PRIVATE).
//   node tools/trip.js --from-preview  the same, from the valley forecast saved in preview/data.json, when
//                                      Open-Meteo refuses this server (download preview/data.json first).
//   node tools/trip.js pick <area> "One or two sentences in your own words"
//                                      saves Claude's pick for that day in trip.js (areas: grands-montets,
//                                      brevent-flegere, balme, les-houches). Add --date YYYY-MM-DD for another day.
//   node tools/trip.js dates 2027-01-04 2027-01-12    changes the trip's dates.
// The tourist office's page is for your message to the user only: its terms allow private use, so never
// copy what it says into the artifact (trip.js, data.json or the "What's new" log).
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const APP = path.resolve(__dirname, "..");
const P = require(path.join(APP, "parsers.js"));
const FILE = path.join(APP, "trip.js");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
// The tourist office's calendar answers SnowStoke under its own name.
const EV_UA = "SnowStoke/1.0 (desktop ski conditions app)";
const OM_UA = "SnowStoke/1.0 (desktop ski conditions app)";

function load() {
  const m = /const T = (\{[\s\S]*\});\n  if \(typeof module/.exec(fs.readFileSync(FILE, "utf8"));
  if (!m) throw new Error("trip.js is not in the expected format");
  return JSON.parse(m[1]);
}
function save(t) {
  fs.writeFileSync(FILE, `/* The user's Chamonix trip: its dates, and Claude's morning pick of where to ride each day. Edit with tools/trip.js. */
(function (root) {
  "use strict";
  const T = ${JSON.stringify(t, null, 1)};
  if (typeof module === "object" && module.exports) module.exports = T;
  else root.SnowTrip = T;
})(typeof self !== "undefined" ? self : this);
`);
}
function curl(url, file, ua, tries = 3) {
  for (let i = 0; ; i++) {
    const r = spawnSync("curl", ["-sSfL", "--max-time", "30", "-A", ua, "-H", "Accept-Language: en-US,en;q=0.9", "-o", file, url], { encoding: "utf8" });
    if (r.status === 0) return fs.readFileSync(file, "utf8");
    if (i >= tries - 1 || !/50[234]|429|timed out|reset/i.test(r.stderr)) throw new Error(r.stderr.trim() || `curl ${r.status}`);
    spawnSync("sleep", [String(20 * (i + 1))]);
  }
}
const r1 = (v) => (typeof v === "number" ? Math.round(v * 10) / 10 : "–");
const clock = (m) => `${Math.floor(m / 60) % 12 || 12}${m % 60 ? ":" + String(m % 60).padStart(2, "0") : ""} ${Math.floor(m / 60) % 24 < 12 ? "AM" : "PM"}`;
// The day's avalanche bulletin: the tourist office's page (which can lag a day behind), then the PDF itself.
function avalanche(work) {
  try {
    const a = P.chamonixAvalanche(curl("https://en.chamonix.com/bulletin-avalanche", path.join(work, "bra.html"), UA, 2));
    const current = a.until && Date.parse(a.until) > Date.now();
    console.log(`  Avalanche page: written ${a.written || "?"}, good until ${a.until || "?"}${current ? "" : " — OUT OF DATE, go by the PDF below"}`);
    if (current) {
      if (a.en) console.log(`  Danger: ${a.en.text}`);
      if (a.problems.length) console.log(`  Problems: ${a.problems.map((k) => P.AV_PROBLEMS.find((x) => x.k === k)?.n || k).join(", ")}`);
      if (a.natural) console.log(`  Natural avalanches: ${a.natural}`);
      if (a.skier) console.log(`  Set off by skiers: ${a.skier}`);
      for (const l of a.stability) console.log(`    ${l}`);
    }
  } catch (e) { console.log(`  avalanche page didn't read: ${String(e.message).slice(0, 160)}`); }
  try {
    const pdf = path.join(work, "bra.pdf");
    curl("https://en.chamonix.com/bulletin-avalanche/BRA_MONT-BLANC.pdf", pdf, UA, 2);
    const t = spawnSync("pdftotext", ["-layout", "-enc", "UTF-8", pdf, "-"], { encoding: "utf8" });
    if (t.status !== 0) throw new Error(t.error ? "pdftotext isn't installed" : (t.stderr || "pdftotext failed").trim());
    const lines = t.stdout.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    console.log("  Bulletin PDF (French; its first lines say when it was written and which day it covers):");
    const end = lines.findIndex((l) => /^(É|E)paisseur de neige|^Pour consulter la vigilance/i.test(l)); // the charts' leftovers start there
    for (const l of lines.slice(0, Math.min(end > 0 ? end : 60, 60))) console.log(`    ${l}`);
  } catch (e) { console.log(`  bulletin PDF didn't read: ${String(e.message).slice(0, 160)}`); }
}
// The evening's events in the valley, from the tourist office's calendar and each event's own page.
function evening(work, day) {
  try {
    const cards = [];
    for (let p = 0; p < 5; p++) {
      let got;
      try { got = P.chamonixEventList(curl(P.calendarUrl(day, p), path.join(work, `cal-${p}.html`), EV_UA, 2)); }
      catch (e) { if (p === 0) throw e; break; }
      const fresh = got.filter((c) => !cards.some((x) => x.url === c.url));
      cards.push(...fresh);
      if (got.length < 20 || !fresh.length) break;
    }
    const items = [];
    for (const [i, c] of cards.filter((c) => P.eventLabelDays(c.label) <= 31).entries()) {
      let ev = null;
      try { ev = P.chamonixEvent(curl(c.url, path.join(work, `ev-${i}.html`), EV_UA, 2)); } catch (e) { ev = null; }
      const it = P.eventItem(c, ev, day);
      if (it) items.push(it);
      spawnSync("sleep", ["0.5"]);
    }
    const timed = items.filter((it) => it.when === "evening" || it.when === "late").sort((a, b) => a.start - b.start);
    console.log(`  Events for ${day}: ${timed.length} in the evening or open after the lifts close, ${items.filter((it) => it.when === "unknown").length} with no time listed, ${items.filter((it) => it.when === "day").length} daytime only.`);
    for (const it of timed) console.log(`  - ${clock(it.start)}${it.end != null ? "–" + clock(it.end) : ""} ${it.t} (${[it.kind, it.town, it.place, it.price, it.family ? "family" : null].filter(Boolean).join(", ")}) ${it.url}`);
  } catch (e) { console.log(`  events calendar didn't read: ${String(e.message).slice(0, 160)}`); }
}
function show(valley, day) {
  const rk = P.rankValley(valley, day);
  if (!rk) { console.log(`No forecast for ${day}.`); return; }
  console.log(`\nRANKING for ${day} (forecast ${valley.at})`);
  rk.areas.forEach((a, i) => {
    const m = a.m;
    console.log(`${i + 1}. ${a.n} [${a.id}]  ${a.score}/100 ${a.label}`);
    console.log(`   overnight ${r1(m.fresh)} cm, day ${r1(m.during)} cm, 2 days before ${r1(m.recent)} cm; mid high ${r1(m.tMid)}°C, top ${r1(m.tTop)}°C; gusts ${r1(m.gust)} km/h (night ${r1(m.gustNight)}); rain ${r1(m.rain)} mm; sun ${r1(m.sun)} h; snowing ${m.snowing} h; cloud ${r1(m.cloud)}%; freezing level ${m.fz ?? "–"} m`);
    for (const w of a.why) console.log(`   - ${w}`);
  });
}

const args = process.argv.slice(2);
if (args[0] === "pick") {
  const [, area, text] = args;
  const di = args.indexOf("--date");
  const date = di >= 0 ? args[di + 1] : P.rideDay();
  if (!P.CHAM_AREAS.some((a) => a.id === area)) { console.error(`area must be one of: ${P.CHAM_AREAS.map((a) => a.id).join(", ")}`); process.exit(1); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) { console.error("--date must be YYYY-MM-DD"); process.exit(1); }
  if (!text || text.length < 20 || text.length > 420) { console.error("give one or two sentences (20 to 420 characters)"); process.exit(1); }
  const t = load();
  t.picks = (t.picks || []).filter((p) => p.date !== date && p.date >= t.from);
  t.picks.push({ date, area, text: text.trim(), at: new Date().toISOString() });
  t.picks.sort((a, b) => a.date.localeCompare(b.date));
  save(t);
  console.log(`Saved Claude's pick for ${date}: ${P.CHAM_AREAS.find((a) => a.id === area).n}. Send trip.js in a publish_files patch.`);
} else if (args[0] === "dates") {
  const [, from, to] = args;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || "") || !/^\d{4}-\d{2}-\d{2}$/.test(to || "") || to < from) { console.error("usage: node tools/trip.js dates YYYY-MM-DD YYYY-MM-DD"); process.exit(1); }
  const t = load();
  Object.assign(t, { from, to });
  save(t);
  console.log(`Trip dates now ${from} to ${to}.`);
} else {
  const t = load();
  const day = P.rideDay();
  const now = P.parisNow();
  console.log(`Chamonix time: ${now.date} ${String(now.hour).padStart(2, "0")}:${String(now.minute).padStart(2, "0")}. Day to plan for: ${day}. Trip: ${t.from} to ${t.to}${day >= t.from && day <= t.to ? "" : " (not a trip day)"}.`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "snowstoke-trip-"));
  let valley = null;
  if (args.includes("--from-preview")) {
    try { valley = JSON.parse(fs.readFileSync(path.join(APP, "preview", "data.json"), "utf8")).valley || null; } catch (e) { valley = null; }
    console.log(valley ? `Using the preview's valley forecast from ${valley.at}.` : "FORECAST UNAVAILABLE: preview/data.json has no valley forecast.");
  } else {
    for (const model of ["meteofrance_seamless", ""]) {
      try {
        valley = P.valleySummary(P.valleyParse(curl(P.valleyQuery(model), path.join(work, "valley.json"), OM_UA)));
        if (Object.keys(valley.days).length) { console.log(`Forecast: ${model ? "Météo-France" : "Open-Meteo best match"}, days ${Object.keys(valley.days).join(", ")}.`); break; }
        valley = null;
      } catch (e) {
        console.log(`FORECAST UNAVAILABLE (${model || "best match"}): ${String(e.message).slice(0, 200)}`);
        if (/429/.test(e.message)) break;
      }
    }
  }
  if (valley) { show(valley, day); const next = Object.keys(valley.days).sort().find((d) => d > day); if (next) show(valley, next); }
  else console.log("No forecast: try again in a few minutes, or use --from-preview (see the runbook).");

  console.log("\nPRIVATE (for your message to the user only; never in the artifact): the Chamonix tourist office's live page");
  try {
    const live = P.chamonixLive(curl("https://en.chamonix.com/infos-live", path.join(work, "live.html"), UA, 2));
    if (live.season) console.log(`  Season: ${live.season}`);
    if (live.avalanche) console.log(`  Avalanche risk${live.avalanche.day ? " (" + live.avalanche.day + ")" : ""}: ${live.avalanche.fr}${live.avalanche.en ? "  = " + live.avalanche.en.text : ""}`);
    for (const s of live.stations) console.log(`  Station ${s.n} ${s.m} m: ${s.t ?? "–"}°C, gusts ${s.g ?? "–"} km/h${s.sd != null ? `, snow depth ${s.sd} cm` : ""} (${s.upd || "?"})`);
  } catch (e) { console.log(`  live page didn't read: ${String(e.message).slice(0, 160)}`); }
  try {
    const lifts = P.chamonixLifts(curl("https://en.chamonix.com/informations-remontees-mecaniques-en-temps-reel", path.join(work, "lifts.html"), UA, 2));
    console.log(`  Pedestrian lifts: ${lifts.map((l) => `${l.n} ${l.open ? "open" : "CLOSED"}`).join("; ")}`);
  } catch (e) { console.log(`  lift list didn't read: ${String(e.message).slice(0, 160)}`); }
  console.log("\nPRIVATE: the avalanche bulletin (Météo-France, through the tourist office)");
  avalanche(work);
  console.log("\nPRIVATE: after skiing, from the tourist office's calendar");
  evening(work, day);
  const picks = (t.picks || []).filter((p) => p.date >= t.from).map((p) => `${p.date} ${p.area}`);
  console.log(`\nPicks saved so far: ${picks.length ? picks.join(", ") : "none"}`);
  fs.rmSync(work, { recursive: true, force: true });
  if (!valley) process.exitCode = 2;
}
