// Collect each resort's trail map from OnTheSnow into directory.js (field tm).
//   node tools/maps.js               every resort OnTheSnow covers
//   node tools/maps.js --missing     only resorts that have no map yet
//   node tools/maps.js id id ...     only these resorts
// Keeps maps from other sources (tm.src other than "ots") unless OnTheSnow now has one.
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const P = require("../parsers.js");
const D = require("./dir.js");

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "snowstoke-maps-"));

function curl(url, file) {
  return new Promise((resolve, reject) => {
    const cp = spawn("curl", ["-sSfL", "--max-time", "30", "-A", UA, "-H", "Accept-Language: en-US,en;q=0.9", "-o", file, url]);
    let err = "";
    cp.stderr.on("data", (d) => (err += d));
    cp.on("close", (code) => (code === 0 ? resolve(file) : reject(new Error(err.trim() || `curl ${code}`))));
  });
}

(async () => {
  const dir = D.load();
  const args = process.argv.slice(2);
  const missing = args.includes("--missing");
  const only = new Set(args.filter((a) => !a.startsWith("--")));
  const todo = dir.resorts.filter((r) => r.o && (!only.size || only.has(r.id)) && (!missing || !r.tm));
  const workers = missing || only.size ? 2 : 3;
  const stats = { checked: 0, found: 0, added: 0, changed: 0, none: 0, failed: [] };
  const queue = todo.slice();
  const worker = async () => {
    while (queue.length) {
      const r = queue.shift();
      const file = path.join(tmp, r.id + ".html");
      try {
        // OnTheSnow answers 503 when asked too fast: wait and try again.
        for (let i = 0; ; i++) {
          try { await curl(`https://www.onthesnow.com/${r.o[1]}/${r.id}/trailmap`, file); break; }
          catch (e) { if (i >= 3 || !/503|429/.test(e.message)) throw e; await new Promise((ok) => setTimeout(ok, 4000 * (i + 1))); }
        }
        const m = P.otsTrailMap(fs.readFileSync(file, "utf8"));
        stats.checked++;
        if (m) {
          stats.found++;
          const tm = { u: m.image, src: "ots" };
          if (m.page) tm.p = m.page;
          if (m.date) tm.d = m.date;
          if (m.bytes) tm.kb = Math.round(m.bytes / 1024);
          if (!r.tm) stats.added++;
          else if (r.tm.u !== tm.u) stats.changed++;
          r.tm = tm;
        } else {
          stats.none++;
          if (r.tm?.src === "ots") delete r.tm;
        }
      } catch (e) {
        stats.failed.push(`${r.id}: ${String(e.message).slice(0, 100)}`);
      } finally {
        fs.rmSync(file, { force: true });
      }
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  D.save(dir);
  fs.rmSync(tmp, { recursive: true, force: true });
  const withMap = dir.resorts.filter((r) => r.tm).length;
  console.log(JSON.stringify({ ...stats, failed: stats.failed.length, withMap, of: dir.resorts.length }));
  for (const f of stats.failed) console.log("failed", f);
  if (stats.failed.length > todo.length / 4) process.exitCode = 1;
})();
