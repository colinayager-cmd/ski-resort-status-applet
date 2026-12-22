// Add a resort that OnTheSnow lists but SnowStoke doesn't, from its OnTheSnow page.
//   node tools/add-resort.js <region>/<slug>      e.g. pennsylvania/new-mountain
// Then run: node tools/maps.js <slug>   (its trail map)
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const P = require("../parsers.js");
const D = require("./dir.js");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const arg = process.argv[2] || "";
if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(arg)) { console.log("usage: node tools/add-resort.js <region>/<slug>"); process.exit(1); }
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "snowstoke-add-")), "page.html");
const r = spawnSync("curl", ["-sSfL", "--max-time", "30", "-A", UA, "-o", file, `https://www.onthesnow.com/${arg}/skireport`], { encoding: "utf8" });
if (r.status !== 0) { console.error("couldn't fetch the page:", r.stderr.trim()); process.exit(1); }
const x = P.otsInfo(fs.readFileSync(file, "utf8"));
const dir = D.load();
if (dir.resorts.some((y) => y.id === x.slug)) { console.log(`${x.slug} is already listed`); process.exit(0); }
if (x.country !== "USA" || !dir.states[x.state]) { console.error(`not a US state resort: ${x.country} ${x.state}`); process.exit(1); }
if (x.lat === null || x.lon === null) { console.error("the page has no coordinates"); process.exit(1); }
const rec = { id: x.slug, n: x.title, s: x.state, la: Math.round(x.lat * 1e4) / 1e4, lo: Math.round(x.lon * 1e4) / 1e4, o: [x.uuid, x.region] };
if (x.city) rec.c = x.city;
if (x.acres) rec.ac = x.acres;
if (x.runs) rec.r = x.runs;
if (x.lifts) rec.l = x.lifts;
if (x.website) rec.web = x.website;
dir.resorts.push(rec);
D.save(dir);
console.log(JSON.stringify(rec, null, 1));
